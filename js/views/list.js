import { icon } from '../svg.js';
import { h, toast, confirmBox, confirmDelete, modal } from '../ui.js';
import { api } from '../api.js';
import { idb, kv } from '../db.js';
import { state, createReport, scheduleSync, removeReport, prefetchReports } from '../store.js';
import { TEMPLATES, initialData, JOB_TYPES, MODALITIES, jobLabel, OPT } from '../templates.js';
import { teamsOnServer, canAssign, assignable, awaitsMe, isTodo, personName, dotParts, uiDate as formatDate } from '../teams.js';

import { can } from '../perms.js';
import { live } from '../live-report.js';
import { personOptions } from '../person-filter.js';
import { versionGte } from '../elements.js';
import { withClientPick } from '../photo-client.js';

export const STATUS_LABEL = { assigned: 'Asignado', draft: 'Borrador', ready_for_review: 'Para revisar', supervisor_review: 'En el supervisor', changes_requested: 'Correcciones pedidas', approved: 'Aprobado', issued: 'Emitido', archived: 'Archivado' };
export const TYPE_LABEL = { survey: 'Survey', installation: 'Installation Report' };

// Campos que NO se copian al duplicar (propios de cada sitio / intervención)
const NOT_COPIED = ['client_photos', 'photo_titles', 'site_code', 'site_name', 'contract', 'gps', 'address', 'postcode', 'city', 'region', 'region_code', 'country', 'country_code', 'client_contact', 'recipient_email', 'start_time', 'end_time',
  'ip', 'mask', 'gateway', 'dns', 'sl_status', 'sl_obstructions', 'sl_down', 'sl_up', 'sl_latency', 'sl_notes',
  'pp_tests', 'pp_notes', 'final_status', 'pending', 'issues', 'final_notes', 'feasibility', 'conditions', 'conclusion',
  'sky_view', 'sl_tests', 'antenna_notes', 'route_notes', 'access_notes', 'destination_notes', 'onsite_notes', 'onsite_equipment',
  'existing', 'existing_notes', 'cutover', 'left_on_site', 'left_items', 'left_storage', 'left_received_by', 'left_checks', 'left_notes', 'left_eq',
  // v2.13: diario, notas internas y textos propios de cada intervención
  'log', 'internal_notes', 'mt_reason', 'mt_diagnosis', 'mt_actions', 'commissioning_notes', 'dm_reason', 'dm_dest', 'dm_dest_other', 'dm_site',
  // v2.15: propios de cada sitio o intervención (contactos y datos de red incluidos)
  'contacts', 'incidents', 'mt_cause_status', 'mt_cause', 'mt_replaced', 'mt_fw_from', 'mt_fw_to', 'cm_sats', 'cm_provider', 'cm_tx',
  'ns_case', 'ns_email', 'ns_sent', 'tasks', 'assignment', 'dm_scope', 'dm_scope_other', 'dm_service_end', 'dm_received_by', 'dm_site_checks', 'vs_location', 'vs_bde_location', 'vs_ip', 'vs_mask', 'vs_gateway', 'vs_blockage'];

const filters = { q: '', type: '', status: '', mine: false, view: '', person: '' }; // v2.27: person (2.15.0)

/** Parámetros de la lista inicial (los mismos que pide el login, para aprovechar su respuesta). */
export function defaultList(user) {
  const params = { q: '', type: '', status: '', mine: user.role === 'technician' ? true : false, limit: 80 };
  return { params, key: 'list:' + JSON.stringify(params) };
}

export async function listView(page) {
  const manager = state.user.role !== 'technician';
  const approver = ['admin', 'supervisor', 'lead'].includes(state.user.role);
  // v2.18: «Esperando tu aprobación» en Estadísticas abre la pestaña «Por aprobar»
  try { const v = sessionStorage.getItem('fr_list_view'); if (v) { filters.view = v; sessionStorage.removeItem('fr_list_view'); } } catch { /* */ }
  if (!teamsOnServer()) filters.view = '';
  const listBox = h('div', { class: 'list' }, [1, 2, 3, 4].map(() => h('div', { class: 'skel skel-row' })));
  const bar = h('div', { class: 'refreshing', hidden: true });
  const newReport = async (type, extra) => {
    const r = await createReport(type, extra ? { ...initialData(TEMPLATES[type], state.user.id), ...extra } : undefined);
    location.hash = `#/r/${r.id}`;
  };
  // v2.13: «Installation» abre la elección del tipo de trabajo y la modalidad (se pueden cambiar después en «Servicio»)
  const chooseJob = () => {
    const pick = { job_type: 'installation', modality: 'starlink' };
    const seg = (key, opts) => {
      const box = h('div', { class: 'seg seg-wrap' });
      const draw = () => box.replaceChildren(...Object.entries(opts).map(([v, l]) => h('button', { type: 'button', class: pick[key] === v ? 'on' : '', onclick: () => { pick[key] = v; draw(); } }, l)));
      draw();
      return box;
    };
    const m = modal('Nuevo trabajo', h('div', { class: 'stack' },
      h('div', {}, h('div', { class: 'sublabel' }, 'Tipo de trabajo'), seg('job_type', Object.fromEntries(Object.entries(JOB_TYPES).map(([k, j]) => [k, j.es])))),
      h('div', {}, h('div', { class: 'sublabel' }, 'Modalidad'), seg('modality', MODALITIES)),
      h('div', { class: 'muted small' }, 'Podrás cambiar los dos en el paso «Servicio» sin perder lo escrito.')),
    [h('button', { class: 'btn', onclick: () => m.close() }, 'Cancelar'),
      h('button', { class: 'btn primary', onclick: () => { m.close(); newReport('installation', { ...pick }); } }, 'Crear')]);
  };

  // v2.17 (fase 5): asignar un trabajo (jefe de equipo, supervisor y admin)
  const assignJob = async () => {
    // v2.21: adjuntos y aviso por correo se cargan al abrir la ventana (no al arrancar la app)
    const { filesBox, filesPayload, notifyBox, notifyAssignees, assignFilesOn } = await import('../assignment.js');
    const pick = { type: 'installation', job_type: 'installation', modality: 'starlink' };
    const seg = (key, opts, after) => {
      const box = h('div', { class: 'seg seg-wrap' });
      const draw = () => box.replaceChildren(...Object.entries(opts).map(([v, l]) => h('button', { type: 'button', class: pick[key] === v ? 'on' : '', onclick: () => { pick[key] = v; draw(); after?.(); } }, l)));
      draw();
      return box;
    };
    const jobBox = h('div', { class: 'stack' },
      h('div', {}, h('div', { class: 'sublabel' }, 'Tipo de trabajo'), seg('job_type', Object.fromEntries(Object.entries(JOB_TYPES).map(([k, j]) => [k, j.es])))),
      h('div', {}, h('div', { class: 'sublabel' }, 'Modalidad'), seg('modality', MODALITIES)));
    const clients = OPT.clients.map((c) => c.v);
    const f = {
      client: h('input', { list: 'as-clients', autocomplete: 'off', placeholder: clients[0] || '' }),
      site: h('input', { autocomplete: 'off', placeholder: 'ej. Norwegian Jewel' }),
      date: h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) }),
      due: h('input', { type: 'date' }),
      ns: h('input', { autocomplete: 'off', placeholder: '3465' }),
      instructions: h('textarea', { rows: 3, placeholder: 'Qué hay que hacer, qué llevar, a quién llamar…' }),
    };
    const people = assignable();
    const chosen = new Set();
    const ppl = h('div', { class: 'as-people' }, people.map((p) => h('label', { class: 'checkbox' },
      h('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? chosen.add(p.id) : chosen.delete(p.id)) }), p.name)));
    const field = (label, el) => h('div', { class: 'field half' }, h('label', { class: 'label' }, label), el);
    const on = assignFilesOn(); // v2.19: PDF o fotos con las instrucciones y aviso por correo (servidor 2.9.0)
    const att = on ? filesBox() : null;
    const notify = on ? notifyBox(true) : null;
    const m = modal('Asignar trabajo', h('div', { class: 'stack' },
      h('div', {}, h('div', { class: 'sublabel' }, 'Informe'), seg('type', { survey: 'Survey', installation: 'Installation' }, () => { jobBox.hidden = pick.type !== 'installation'; })),
      jobBox,
      h('datalist', { id: 'as-clients' }, clients.map((c) => h('option', { value: c }))),
      h('div', { class: 'form-grid' }, field('Cliente', f.client), field('Nombre del sitio', f.site), field('Fecha prevista', f.date), field('Fecha límite', f.due), field('Nº de Case (NetSuite)', f.ns)),
      h('div', {}, h('div', { class: 'sublabel' }, 'Para'), ppl),
      h('div', {}, h('div', { class: 'sublabel' }, 'Instrucciones'), f.instructions),
      att ? h('div', {}, h('div', { class: 'sublabel' }, 'Archivos'), att.el) : null,
      notify?.el,
      h('div', { class: 'muted small' }, 'Aparecerá en «Mis trabajos» de cada persona. Cuando uno empiece a escribir, pasa a «Borrador».')),
    [h('button', { class: 'btn', onclick: () => m.close() }, 'Cancelar'),
      h('button', { class: 'btn primary', onclick: async (e) => {
        if (!chosen.size) return toast('Elige al menos una persona');
        if (!navigator.onLine) return toast('Asignar un trabajo necesita conexión');
        const client = f.client.value.trim();
        // v2.33: un trabajo asignado es un informe nuevo: elige sus fotos para el cliente (client_pick), como los demás
        const data = withClientPick(pick.type, { ...initialData(TEMPLATES[pick.type], null), input_lang: 'es', technicians: { ids: [...chosen], other: '' },
          ...(client ? (clients.includes(client) ? { client } : { client: '__other', client_other: client }) : {}),
          site_name: f.site.value.trim(), date: f.date.value || new Date().toISOString().slice(0, 10), ns_case: f.ns.value.trim(),
          ...(pick.type === 'installation' ? { job_type: pick.job_type, modality: pick.modality } : {}) });
        e.target.disabled = true;
        try {
          const files = att ? att.added() : [];
          const res = await api('assignJob', { report: { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), type: pick.type, data }, to: [...chosen], instructions: f.instructions.value.trim(), due: f.due.value, ...(on ? { files: await filesPayload(files) } : {}) }, { timeout: 180000 });
          const { assignees, ...saved } = res;
          await idb.put('reports', { ...saved, dirty: false, base: { data: saved.data, english: saved.english } });
          m.close();
          toast(`Trabajo asignado a ${[...chosen].map(personName).join(', ')}`);
          filters.view = ''; load(true);
          // si el aviso falla, el trabajo ya está asignado: se puede mandar luego desde «Cambiar asignación»
          if (notify?.on) notifyAssignees({ report: saved, assignees: assignees || [], files }).then((t) => toast(t, 7000), (ex) => toast(['Trabajo asignado, pero no se ha enviado el aviso:', ex.message, 'Puedes mandarlo desde «Cambiar asignación».'], 9000));
        } catch (ex) { toast(ex.message); e.target.disabled = false; }
      } }, 'Asignar')]);
  };

  const tabs = h('div', { class: 'seg list-tabs' });
  const counts = { todo: 0, approve: 0 };
  const drawTabs = () => {
    if (!teamsOnServer()) { tabs.hidden = true; return; }
    const tab = (v, label, n) => h('button', { type: 'button', class: filters.view === v ? 'on' : '', onclick: () => { filters.view = v; drawTabs(); load(); } },
      label, n ? h('span', { class: 'n' }, String(n)) : null);
    // replaceChildren escribe «null» si recibe null: se filtra
    tabs.replaceChildren(...[tab('', 'Todos'), tab('todo', 'Mis trabajos', counts.todo), approver ? tab('approve', 'Por aprobar', counts.approve) : null].filter(Boolean));
  };
  drawTabs();

  const q = h('input', { type: 'search', placeholder: 'Buscar Case, nº, cliente, sitio, nº de serie…', value: filters.q, oninput: (e) => { filters.q = e.target.value; debounce(); } });
  const sel = (key, opts) => h('select', { onchange: (e) => { filters[key] = e.target.value; load(); } }, opts.map(([v, l]) => h('option', { value: v, selected: filters[key] === v }, l)));
  // v2.27: los trabajos de una persona (admin y supervisor: cualquiera; jefe: su gente). Excluye «Solo los míos».
  const persons = versionGte(state.serverVersion, '2.15.0') ? personOptions(state.user, state.people, state.teams) : [];
  if (!persons.some((p) => p.id === filters.person)) filters.person = '';
  const mineBox = manager ? h('input', { type: 'checkbox', checked: filters.mine, onchange: (e) => { filters.mine = e.target.checked; if (filters.mine && personSel) { filters.person = ''; personSel.value = ''; } load(); } }) : null;
  const personSel = persons.length ? h('select', { class: 'person-filter', 'aria-label': 'Persona', onchange: (e) => { filters.person = e.target.value; if (filters.person && mineBox) { filters.mine = false; mineBox.checked = false; } load(); } },
    h('option', { value: '' }, 'Todas las personas'), persons.map((p) => h('option', { value: p.id, selected: filters.person === p.id, 'data-nt': '' }, p.name))) : null;

  // append() escribe «null» si recibe null (técnicos: sin «Asignar trabajo»): se filtra
  page.append(...[
    h('div', { class: 'new-buttons' },
      h('button', { class: 'big-btn survey', onclick: () => newReport('survey') }, h('span', { class: 'bb-ico' }, icon('survey', { size: 22 })), h('span', { class: 'bb-txt' }, 'Survey', h('small', {}, 'Visita previa')), icon('plus', { size: 18, cls: 'bb-plus' })),
      h('button', { class: 'big-btn install', onclick: chooseJob }, h('span', { class: 'bb-ico' }, icon('install', { size: 22 })), h('span', { class: 'bb-txt' }, 'Installation', h('small', {}, 'Informe de instalación')), icon('plus', { size: 18, cls: 'bb-plus' }))),
    canAssign() ? h('div', { class: 'row wrap assign-row' }, h('button', { class: 'btn', onclick: assignJob }, icon('plus', { size: 17 }), 'Asignar trabajo')) : null,
    tabs,
    h('div', { class: 'filters' }, q,
      sel('type', [['', 'Todos los tipos'], ['survey', 'Survey'], ['installation', 'Installation']]),
      sel('status', [['', 'Activos'], ...Object.entries(STATUS_LABEL)]),
      personSel,
      manager ? h('label', { class: 'checkbox' }, mineBox, 'Solo los míos') : null),
    bar, listBox].filter(Boolean));

  let t;
  function debounce() { clearTimeout(t); t = setTimeout(load, 300); }

  let seq = 0;
  // la vista «Todos» conserva los parámetros de siempre (así sirve la lista que llega con el login)
  const listParams = () => { const p = { ...filters, mine: manager ? filters.mine : true, limit: 80 }; if (!p.view) delete p.view; if (!p.person) delete p.person; return p; };
  async function load(force) {
    const my = ++seq;
    const params = listParams();
    const key = 'list:' + JSON.stringify(params);
    // 1) Al instante: la última lista conocida
    const c = await kv.get(key);
    const cached = Array.isArray(c) ? c : c?.rows;
    if (cached) await paint(cached, false);
    if (!force && c?.at && Date.now() - c.at < 30000) { setTimeout(() => prefetchReports(cached), 2500); return; } // recién descargada (p. ej. con el login)
    // 2) En segundo plano: la lista del servidor
    bar.hidden = false;
    try {
      const rows = await api('listReports', params);
      if (my !== seq) return;
      await kv.set(key, { rows, at: Date.now() });
      await paint(rows, false);
      setTimeout(() => prefetchReports(rows), 2500); // v2.21: mis trabajos abiertos, ya en el móvil
    } catch (e) {
      if (my !== seq) return;
      if (!cached) {
        const local = await idb.all('reports');
        await paint(local.map((r) => ({ id: r.id, number: r.number, type: r.type, status: r.status, client: r.data.client, ns_case: r.data.ns_case, site_code: r.data.site_code, site_name: r.data.site_name, report_date: r.data.date })), true);
      } else if (e.code === 'offline') listBox.prepend(h('div', { class: 'warn' }, 'Sin conexión: lista guardada en este dispositivo.'));
    } finally { if (my === seq) bar.hidden = true; }
  }

  async function paint(rows0, offline) {
    const local = await idb.all('reports');
    const pendingIds = new Set(local.filter((r) => r.dirty).map((r) => r.id));
    const localData = new Map(local.map((r) => [r.id, r.data]));
    // v2.17: el servidor 2.6.0 ya manda el tipo de trabajo y la modalidad de cada informe
    const typeOf = (r) => (r.type !== 'installation' ? TYPE_LABEL[r.type] : localData.get(r.id) ? jobLabel(r.type, localData.get(r.id)) : r.job_type ? jobLabel(r.type, { job_type: r.job_type, modality: r.modality }) : TYPE_LABEL[r.type]);
    // contadores de las pestañas, con la lista general
    if (!filters.view && teamsOnServer()) {
      counts.todo = rows0.filter((r) => isTodo(r)).length;
      counts.approve = rows0.filter((r) => awaitsMe({ ...r, participants: r.participants, data: localData.get(r.id) || {} })).length;
      drawTabs();
    }
    const rows = [...rows0];
    // borradores nuevos aún no subidos
    if (!filters.view && !filters.person) local.filter((r) => r.isNew && !rows.some((x) => x.id === r.id)).forEach((r) =>
      rows.unshift({ id: r.id, number: '', type: r.type, status: 'draft', client: r.data.client, ns_case: r.data.ns_case, site_code: r.data.site_code, site_name: r.data.site_name, report_date: r.data.date, isNew: true }));
    // v2.16: borrar desde la lista (mismas reglas que el servidor: borradores propios, o cualquiera si eres administrador)
    const canDelete = (r) => (r.status === 'draft' && (r.isNew || can('reports.deleteAny') || r.created_by === state.user?.id))
      || (r.status === 'assigned' && (can('reports.deleteAny') || r.created_by === state.user?.id)); // v2.17: quien lo asignó
    // v2.17: a quién está asignado y hasta cuándo; tareas abiertas mías
    const assignLine = (r) => {
      const to = (r.assigned_to || []).map(personName).filter(Boolean);
      const mine = (r.open_tasks || []).filter((x) => x === state.user?.id).length;
      const bits = [to.length ? `Para: ${to.join(', ')}` : '', r.due_date ? `Fecha límite: ${formatDate(r.due_date)}` : '', mine ? 'Tienes tareas pendientes' : ''].filter(Boolean);
      return bits.length ? h('div', { class: 'small assign-line' }, dotParts(bits)) : null;
    };
    // v2.23: el nº de Case va delante (el de este dispositivo si hay cambios sin subir; si no, el del servidor 2.11.0)
    const caseOf = (r) => String((localData.get(r.id)?.ns_case ?? r.ns_case) || '').trim();
    listBox.innerHTML = '';
    if (offline) listBox.appendChild(h('div', { class: 'warn' }, 'Sin conexión: se muestran los informes guardados en este dispositivo.'));
    if (!rows.length) listBox.appendChild(h('p', { class: 'muted' }, filters.view === 'todo' ? 'No tienes trabajos pendientes.' : filters.view === 'approve' ? 'No hay nada esperando tu aprobación.' : 'No hay informes.'));
    rows.forEach((r) => listBox.appendChild(h('div', { class: 'list-row rep-row' },
      h('a', { href: `#/r/${r.id}`, class: 'grow' },
        h('div', { class: 'row between' },
          h('strong', { class: 'grow' }, caseOf(r) ? h('span', { class: 'case-tag' }, `Case ${caseOf(r)}`) : null,
            [r.site_code, r.site_name].filter(Boolean).join(' – ') || '(sin sitio)'),
          h('span', { class: `badge st-${r.status}` }, STATUS_LABEL[r.status] || r.status)),
        h('div', { class: 'muted small' }, [typeOf(r), r.number || 'nº pendiente', r.client, r.report_date].filter(Boolean).join(' · '),
          pendingIds.has(r.id) ? h('span', { class: 'badge warn tiny' }, 'por subir') : null),
        assignLine(r)),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn small', title: 'Duplicar para un trabajo parecido', 'aria-label': 'Duplicar', onclick: () => duplicate(r.id) }, icon('copy', { size: 17 })),
        canDelete(r) ? h('button', { class: 'btn small danger', title: 'Borrar borrador', 'aria-label': 'Borrar borrador', onclick: () => remove(r, typeOf(r)) }, icon('trash', { size: 17 })) : null))));
  }

  async function remove(r, typeLabel) {
    const nPh = (await idb.all('photos')).filter((p) => p.reportId === r.id && !p.deleted).length;
    const site = [r.site_code, r.site_name].filter(Boolean).join(' – ');
    if (!(await confirmDelete({ report: [typeLabel, r.number || 'nº pendiente'].join(' · '), section: 'Informes', field: 'Informe completo (borrador)',
      value: [site || '(sin sitio)', r.client, r.report_date].filter(Boolean).join(' · '),
      dependents: [nPh ? `${nPh} foto(s) guardadas en este dispositivo` : 'Sus fotos', 'Todos los datos, equipos y textos del informe', 'Las traducciones al inglés'],
      consequence: r.isNew ? 'el borrador se borrará de este dispositivo (aún no se había subido). No se puede deshacer.' : 'el borrador se borrará del servidor y de este dispositivo. No se puede deshacer.' }))) return;
    try {
      await removeReport(r);
      // quitarlo también de las listas guardadas, para que no reaparezca
      const key = 'list:' + JSON.stringify(listParams());
      const c = await kv.get(key);
      if (c?.rows) await kv.set(key, { ...c, rows: c.rows.filter((x) => x.id !== r.id) });
      toast('Borrado');
      load();
    } catch (e) { toast(e.message); }
  }

  async function duplicate(id) {
    let src = await idb.get('reports', id);
    if (!src) { try { src = await api('getReport', { id }); } catch (e) { return toast(e.message); } }
    if (!(await confirmBox('Se creará un informe nuevo con los mismos equipos y opciones, sin sitio, números de serie, IP, pruebas ni fotos. ¿Continuar?', 'Duplicar'))) return;
    const d = JSON.parse(JSON.stringify(src.data));
    d.input_lang = src.data.input_lang ?? 'es'; // el duplicado conserva el idioma en que se escribió
    NOT_COPIED.forEach((k) => delete d[k]);
    d.date = new Date().toISOString().slice(0, 10);
    d.technicians = { ids: [state.user.id], other: '' };
    const newId = {};
    if (Array.isArray(d.equipment)) d.equipment = d.equipment.map((e) => { const id = crypto.randomUUID ? crypto.randomUUID() : e.id + '-c'; newId[e.id] = id; return { ...e, id, serial: '', kit: '', notes: '' }; });
    // v2.22: las opciones de cada antena siguen a su antena (nuevo id) y pierden lo propio del sitio (IP, notas…)
    for (const f of TEMPLATES[src.type].steps.flatMap((st) => st.fields)) {
      if (f.type !== 'perAntenna' || !d[f.key] || typeof d[f.key] !== 'object') continue;
      d[f.key] = Object.fromEntries(Object.entries(d[f.key]).map(([k, v]) => {
        const u = { ...v }; NOT_COPIED.forEach((x) => delete u[x]);
        return [newId[k] || k, u];
      }));
    }
    const r = await createReport(src.type, d);
    scheduleSync(100);
    location.hash = `#/r/${r.id}`;
  }

  load();
  // v2.26: la lista se pone al día sola cuando otra persona cambia un estado, asigna, crea o borra un informe
  let lt;
  live.openList(() => { clearTimeout(lt); lt = setTimeout(() => { if (listBox.isConnected) load(true); }, 1500); }).then((hnd) => {
    if (!hnd) return;
    window.addEventListener('hashchange', function off() { clearTimeout(lt); hnd.leave(); window.removeEventListener('hashchange', off); });
  });
}
