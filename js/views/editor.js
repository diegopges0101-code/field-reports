import { richText } from '../richtext.js';
import { marksNodes } from '../marks.js';
import { icon } from '../svg.js';
import { versionGte } from '../elements.js';
import { h, toast, modal, fmtDateTime } from '../ui.js';
import { api } from '../api.js';
import { idb } from '../db.js';
import { state, loadReport, saveLocal, resolveConflict, autoMerge, sync, listPhotos, ensurePhotoData } from '../store.js';
import { TEMPLATES, missingRequired, jobLabel, allFields } from '../templates.js';
import { canEditReport, manages, teamsOnServer, personName, myOpenTasks, assignable, dotParts, uiDate as formatDate } from '../teams.js';
import { showTasksStep } from '../tasks.js';
import { renderField } from '../fields.js';
import { getTranslatables, trState } from '../english.js';
import { outputsStep, reportLabel } from './outputs.js';
import { openAssistant, aiEnabled } from '../ai.js';
import { lang, needsTranslation } from '../i18n.js';
import { STATUS_LABEL, TYPE_LABEL } from './list.js';
import { filesBox, filesPayload, filesList, notifyBox, notifyAssignees, fileBlob, assignFilesOn } from '../assignment.js';
import { live, openLiveReport } from '../live-report.js';
import { drawPeople, drawMarks, clashDialog, fieldOf, outerField } from '../live-ui.js';
import { applyOp } from '../live-ops.js';

/** v2.17: las mismas reglas que el servidor (equipos y jefe incluidos). */
export const canEdit = (r) => canEditReport(r);

/** Nombre legible de lo que chocó al fusionar: «Observaciones finales», «Equipos»… */
function clashLabels(r, clashes) {
  const byKey = Object.fromEntries(allFields(TEMPLATES[r.type]).map((f) => [f.key, f.label]));
  const names = clashes.map((p) => (p[0] === '*' ? '*' : p[0] === 'english' ? 'Revisar inglés' : byKey[p[1]] || p[1]));
  return [...new Set(names)];
}

export async function editorView(page, id, stepIdx) {
  let r = await loadReport(id);
  if (!r) { page.appendChild(h('div', { class: 'error' }, 'Informe no disponible sin conexión.')); return; }
  const tpl0 = TEMPLATES[r.type];
  // El paso "Revisar inglés" solo existe si el informe se escribe en otro idioma.
  // v2.13: los pasos con condición (tipo de trabajo, modalidad) solo aparecen cuando aplican.
  const tpl = { ...tpl0, get steps() { return tpl0.steps.filter((s) => (s.id !== 'english' || needsTranslation(r)) && (s.id !== 'tasks' || showTasksStep(r)) && (!s.showIf || s.showIf(r.data))); } };
  stepIdx = Math.min(stepIdx, tpl.steps.length - 1);
  const readOnly = !canEdit(r);

  const saveTxt = h('span', {});
  const saveEl = h('div', { class: 'save', title: '' }, saveTxt);
  const headTitle = h('div', { class: 't1' });
  const headSub = h('div', { class: 't2' });
  const drawTitles = () => {
    const site = [r.data.site_code, r.data.site_name].filter(Boolean).join(' – ');
    headTitle.textContent = site || jobLabel(r.type, r.data);
    headSub.innerHTML = '';
    headSub.append(...[h('span', { class: `badge st-${r.status}` }, STATUS_LABEL[r.status]), h('span', {}, jobLabel(r.type, r.data), ' · ', h('span', { class: 'nowrap' }, r.number || 'nº pendiente')),
      r.isNew ? null : h('a', { href: '#', onclick: (e) => { e.preventDefault(); showHistory(r); } }, 'Historial')].filter(Boolean));
  };
  const banner = h('div', {});
  const stepsNav = h('nav', { class: 'steps' });
  // Rueda del ratón sobre la barra de pasos = desplazamiento horizontal (si no caben)
  stepsNav.addEventListener('wheel', (e) => {
    if (stepsNav.scrollWidth <= stepsNav.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault(); stepsNav.scrollLeft += e.deltaY;
  }, { passive: false });
  const body = h('section', { class: 'card' });
  // v2.26: trabajo en grupo en directo (caras de quién está, dónde escribe cada uno, cambios de los demás)
  const peopleEl = h('div', { class: 'live-people', hidden: true });
  let ctl = null, lastPeers = [], focusKey = null, needsRedraw = false, pointerDown = false, gone = false;
  // en directo en cuanto se puede: al abrir o, si aún no, cuando se sube por primera vez o vuelve la conexión
  const startLive = () => { if (!ctl && !gone && !r.isNew && live.available()) ctl = openLiveReport(r.id, liveUi); };
  const focusNow = () => { const a = document.activeElement; return a && body.contains(a) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) ? fieldOf(body, a) : null; };
  const idle = () => !typing() && !pointerDown;
  const onFocus = () => setTimeout(() => {
    const k = focusNow();
    if (k !== focusKey) { const prev = focusKey; focusKey = k; if (ctl) ctl.focusChanged(prev, k); }
    if (needsRedraw && idle()) redrawKeep();
  }, 0);
  body.addEventListener('focusin', onFocus);
  body.addEventListener('focusout', onFocus);
  body.addEventListener('pointerdown', () => { pointerDown = true; });
  const onUp = () => { if (!pointerDown) return; pointerDown = false; if (needsRedraw) setTimeout(() => { if (needsRedraw && idle()) redrawKeep(); }, 0); };
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  // redibujar el paso sin cerrar las tarjetas que la persona tenía abiertas
  function redrawKeep() {
    needsRedraw = false;
    const open = [...body.querySelectorAll('details')].map((d) => d.open);
    drawStep();
    const now = [...body.querySelectorAll('details')];
    if (now.length === open.length) now.forEach((d, i) => { d.open = open[i]; });
  }
  // cambios de los demás ya en el móvil: lo que se ve se pone al día (el campo donde escribo no se toca)
  function redrawFields(keys) {
    drawTitles(); markSteps();
    if (idle()) { redrawKeep(); return; }
    const step = tpl.steps[stepIdx];
    for (const k of keys) {
      if (k === focusKey) continue;
      const el = outerField(body, k);
      const f = (step.fields || []).find((x) => x.key === k);
      if (!el || !f || step.id === 'english' || step.id === 'outputs') continue;
      const fresh = renderField(f, ctx);
      if (fresh) el.replaceWith(fresh); else el.remove();
    }
    needsRedraw = true; // lo que depende de esos campos (opciones que aparecen…), al dejar de escribir
    drawMarks(body, lastPeers);
  }
  const liveUi = {
    getFocusKey: () => focusKey,
    patch: (ops) => { const next = ops.reduce(applyOp, { data: r.data, english: r.english || {} }); r.data = next.data; r.english = next.english; },
    applied: (keys) => { if (keys.length) redrawFields(keys); },
    peers: (list) => { lastPeers = list; drawPeople(peopleEl, list); drawMarks(body, list); },
    clash: ({ path, name, mine, theirs }) => clashDialog({ label: clashLabels(r, [path])[0] || path[1], name, mine, theirs }),
    notice: ({ name, path }) => toast(`${name || 'Otra persona'} ha elegido qué se queda en «${clashLabels(r, [path])[0] || path[1]}»`, 6000),
  };

  async function refreshSaveState() {
    const cur = (await idb.get('reports', r.id)) || r;
    r.version = cur.version; r.number = cur.number || r.number; r.status = cur.status || r.status; r.dirty = cur.dirty; r.conflict = cur.conflict; r.isNew = cur.isNew;
    drawTitles();
    const set = (cls, txt, title) => { saveEl.className = `save ${cls}`; saveTxt.textContent = txt; saveEl.title = title; };
    if (r.conflict) set('save-bad', 'Conflicto', 'Otra persona guardó cambios');
    else if (!r.dirty) set('save-ok', 'Guardado', 'Guardado en la nube');
    else if (!navigator.onLine) set('save-bad', 'Sin red · en el móvil', 'Sin conexión: guardado en este dispositivo, se subirá solo');
    else set('save-warn', state.syncing ? 'Guardando…' : 'Por subir', 'Cambios pendientes de subir');
    drawBanner();
    startLive();
  }
  function drawBanner() {
    banner.innerHTML = '';
    // v2.17: lo que no se pudo juntar solo (los dos cambiasteis lo mismo)
    const who = r.conflict?.updated_by ? personName(r.conflict.updated_by) : '';
    const resolve = async (prefer) => {
      const res = await autoMerge(r.id, prefer);
      if (!res.done) return toast('No se pudo juntar: vuelve a intentarlo con conexión');
    };
    if (r.conflict?.data && r.conflict.clashes?.length) {
      const names = clashLabels(r, r.conflict.clashes);
      banner.appendChild(h('div', { class: 'warn' },
        names.includes('*')
          ? `${who || 'Otra persona'} guardó cambios en este informe mientras tú lo editabas, y este dispositivo no sabe qué cambió cada uno.`
          : [`${who || 'Otra persona'} y tú habéis cambiado lo mismo: `, h('strong', {}, names.flatMap((n, i) => (i ? [', ', h('span', {}, n)] : [h('span', {}, n)]))), '.', ' Lo demás ya se ha juntado.'],
        h('div', { class: 'row wrap mt' },
          h('button', { class: 'btn', onclick: () => resolve('mine') }, names.includes('*') ? 'Dejar lo mío donde no coincida' : 'Dejar lo mío en esos campos'),
          h('button', { class: 'btn', onclick: () => resolve('theirs') }, names.includes('*') ? 'Dejar lo suyo donde no coincida' : 'Dejar lo suyo en esos campos'))));
    } else if (r.conflict && !r.conflict.data) banner.appendChild(h('div', { class: 'warn' },
      'Otra persona guardó cambios en este informe mientras tú lo editabas.',
      h('div', { class: 'row wrap mt' },
        h('button', { class: 'btn', onclick: async () => { r = await resolveConflict(r, false); location.reload(); } }, 'Cargar su versión (pierdo mis cambios)'),
        h('button', { class: 'btn danger', onclick: async () => { await resolveConflict(r, true); refreshSaveState(); } }, 'Guardar la mía encima'))));
    // v2.17: trabajo asignado
    const a = r.data.assignment;
    if (a) {
      const to = (r.assigned_to?.length ? r.assigned_to : r.data.technicians?.ids || []).map(personName).filter(Boolean);
      banner.appendChild(h('div', { class: 'info-box assign-box' },
        h('div', {}, h('strong', {}, dotParts([`Asignado por ${personName(a.by) || '—'}`, to.length ? `para ${to.join(', ')}` : '', a.due ? `fecha límite ${formatDate(a.due)}` : '']))),
        a.instructions ? h('div', { class: 'mt pre' }, a.instructions) : null,
        filesList(r),
        r.status === 'assigned' && (r.assigned_to || []).includes(state.user.id) ? h('div', { class: 'muted small mt' }, 'Cuando empieces a escribir, el trabajo pasa a «Borrador».') : null,
        !readOnly && teamsOnServer() && manages(r) ? h('div', { class: 'row wrap mt' }, h('button', { class: 'btn small', onclick: () => editAssignment() }, 'Cambiar asignación')) : null));
    }
    const mineTasks = myOpenTasks(r.data);
    const tasksIdx = tpl.steps.findIndex((x) => x.id === 'tasks');
    if (mineTasks.length && tasksIdx >= 0 && tpl.steps[stepIdx]?.id !== 'tasks') banner.appendChild(h('div', { class: 'warn' },
      `Tienes ${mineTasks.length} tarea(s) pendiente(s) en este trabajo. `, h('a', { href: '#', onclick: (e) => { e.preventDefault(); goStep(tasksIdx); } }, 'Ver tareas')));
    if (r.status === 'supervisor_review' && r.review_comment) banner.appendChild(h('div', { class: 'info-box' }, 'Pasado al supervisor: ', r.review_comment));
    if (r.status === 'changes_requested' && r.review_comment) banner.appendChild(h('div', { class: 'warn' }, 'Correcciones pedidas: ', r.review_comment));
    if (readOnly) banner.appendChild(h('div', { class: 'info-box' }, `Estado "${STATUS_LABEL[r.status]}": solo lectura.`));
  }
  const onSync = () => refreshSaveState();
  const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.querySelector('.pe, .modal-back');
  // La versión del servidor llegó en segundo plano y es más nueva: se actualiza la pantalla
  const onRefreshed = async (e) => {
    if (e.detail?.id !== r.id) return;
    const cur = await idb.get('reports', r.id);
    if (!cur || cur.dirty) return;
    r = cur;
    if (!typing()) { drawStep(); toast('Informe actualizado con la última versión'); }
    refreshSaveState();
  };
  // v2.17: los cambios de otra persona se han juntado con los míos
  const onMerged = async (e) => {
    if (e.detail?.id !== r.id) return;
    r = (await idb.get('reports', r.id)) || r;
    drawStep();
    refreshSaveState();
    const who = personName(e.detail.by) || 'otra persona';
    toast(e.detail.prefer ? 'Cambios juntados' : `Se han juntado tus cambios con los de ${who}`, 5000);
  };
  // v2.17: cambiar a quién está asignado (jefe, supervisor, admin)
  async function editAssignment() {
    const a = r.data.assignment || {};
    const cur = new Set(r.assigned_to || []);
    const people = assignable(state.user, [...cur]);
    const instr = h('textarea', { rows: 3 }, a.instructions || '');
    const due = h('input', { type: 'date', value: a.due || '' });
    const on = assignFilesOn();
    const att = on ? filesBox(a.files || []) : null;
    const notify = on ? notifyBox(false) : null;
    const m = modal('Cambiar asignación', h('div', { class: 'stack' },
      h('div', {}, h('div', { class: 'sublabel' }, 'Para'), h('div', { class: 'as-people' }, people.map((p) => h('label', { class: 'checkbox' },
        h('input', { type: 'checkbox', checked: cur.has(p.id), onchange: (e) => (e.target.checked ? cur.add(p.id) : cur.delete(p.id)) }), p.name)))),
      h('div', {}, h('div', { class: 'sublabel' }, 'Fecha límite'), due),
      h('div', {}, h('div', { class: 'sublabel' }, 'Instrucciones'), instr),
      att ? h('div', {}, h('div', { class: 'sublabel' }, 'Archivos'), att.el) : null,
      notify?.el),
    [h('button', { class: 'btn', onclick: () => m.close() }, 'Cancelar'),
      h('button', { class: 'btn primary', onclick: async (e) => {
        if (!cur.size) return toast('Elige al menos una persona');
        e.target.disabled = true;
        try {
          await sync();
          const now = await idb.get('reports', r.id);
          if (now?.dirty || now?.conflict) throw new Error('Hay cambios sin subir. Necesitas conexión para cambiar la asignación.');
          const added = att ? att.added() : [];
          const res = await api('updateAssignment', { id: r.id, version: now.version, to: [...cur], instructions: instr.value.trim(), due: due.value,
            ...(on ? { addFiles: await filesPayload(added), removeFiles: att.removed() } : {}) }, { timeout: 180000 });
          const { assignees, ...saved } = res;
          await idb.put('reports', { ...saved, dirty: false, base: { data: saved.data, english: saved.english } });
          let note = ['Asignación guardada'];
          m.close();
          if (notify?.on) {
            try {
              // todos los archivos que tiene ahora el trabajo (los ya guardados se bajan del servidor)
              const files = await Promise.all((saved.data.assignment?.files || []).map(async (f) => ({ name: f.name, mime: f.mime, blob: await fileBlob(saved.id, f) })));
              note = ['Asignación guardada.', await notifyAssignees({ report: saved, assignees: assignees || [], files })];
            } catch (ex) { note = ['Asignación guardada, pero no se ha enviado el aviso:', ex.message]; }
          }
          r = (await idb.get('reports', r.id)) || r; drawBanner(); drawStep(); refreshSaveState(); toast(note, 7000);
        } catch (ex) { toast(ex.message); e.target.disabled = false; }
      } }, 'Guardar')]);
  }
  const onPhotos = (e) => { if (e.detail?.reportId === r.id && !typing() && tpl.steps[stepIdx].fields.some((f) => f.type === 'photos')) drawStep(); };
  window.addEventListener('report-state', onSync);
  window.addEventListener('sync', onSync);
  window.addEventListener('online', onSync); window.addEventListener('offline', onSync);
  window.addEventListener('report-refreshed', onRefreshed);
  window.addEventListener('report-merged', onMerged);
  window.addEventListener('photos-refreshed', onPhotos);
  window.addEventListener('hashchange', function off() {
    window.removeEventListener('report-state', onSync); window.removeEventListener('sync', onSync);
    window.removeEventListener('online', onSync); window.removeEventListener('offline', onSync);
    window.removeEventListener('report-refreshed', onRefreshed); window.removeEventListener('photos-refreshed', onPhotos);
    window.removeEventListener('report-merged', onMerged);
    window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    gone = true;
    if (ctl) { ctl.close(); ctl = null; }
    window.removeEventListener('hashchange', off);
  });

  const ctx = {
    get data() { return r.data; },
    set: (key, value, rerender) => {
      // Si se escribe con la app en español o portugués, el informe pasa a necesitar traducción
      const flip = lang() !== 'en' && (r.data.input_lang ?? 'es') === 'en';
      r.data = { ...r.data, [key]: value, ...(flip ? { input_lang: lang() } : {}) };
      if (flip) rerender = true;
      saveLocal(r);
      if (rerender) drawStep();
      else markSteps();
    },
    people: state.people, catalog: state.catalog, readOnly, get report() { return r; },
    // contexto de los avisos de eliminación (v2.11)
    get reportLabel() { return reportLabel(r); }, get section() { return tpl.steps[stepIdx]?.title || ''; },
  };

  function markSteps() {
    const missing = missingRequired(tpl, r.data);
    [...stepsNav.children].forEach((b, i) => b.classList.toggle('missing', missing.some((m) => m.step === tpl.steps[i].title)));
  }

  function goStep(i) {
    stepIdx = i;
    history.replaceState(null, '', `#/r/${encodeURIComponent(r.id)}?step=${i}`);
    drawStep(); window.scrollTo(0, 0);
  }

  function drawStep() {
    if (stepIdx > tpl.steps.length - 1) stepIdx = tpl.steps.length - 1;
    const step = tpl.steps[stepIdx];
    stepsNav.innerHTML = '';
    tpl.steps.forEach((s, i) => stepsNav.appendChild(h('button', { class: `step ${i === stepIdx ? 'on' : ''}`, onclick: () => goStep(i) }, h('span', { class: 'n' }, i + 1), ' ', s.title)));
    markSteps();
    count.textContent = `${stepIdx + 1}/${tpl.steps.length}`;
    prevBtn.disabled = stepIdx === 0;
    nextBtn.replaceChildren(...(stepIdx >= tpl.steps.length - 1 ? ['Fin'] : ['Siguiente', icon('next', { size: 17 })]));
    nextBtn.disabled = stepIdx >= tpl.steps.length - 1;
    const on = stepsNav.children[stepIdx];
    requestAnimationFrame(() => { stepsNav.scrollLeft = on.offsetLeft - (stepsNav.clientWidth - on.offsetWidth) / 2; });
    const y = window.scrollY;
    body.innerHTML = '';
    body.appendChild(h('h3', {}, step.title));
    if (step.id === 'english') body.appendChild(englishStep(r, readOnly));
    else if (step.id === 'outputs') body.appendChild(outputsStep(r, { onChanged: async () => { r = await loadReport(r.id); refreshSaveState(); } }));
    else body.appendChild(h('div', { class: 'form-grid' }, step.fields.map((f) => renderField(f, ctx))));
    window.scrollTo(0, y);
    drawMarks(body, lastPeers);
  }

  const count = h('span', { class: 'count' });
  const prevBtn = h('button', { class: 'btn', onclick: () => stepIdx > 0 && goStep(stepIdx - 1) }, icon('prev', { size: 17 }), 'Anterior');
  const nextBtn = h('button', { class: 'btn primary', onclick: () => stepIdx < tpl.steps.length - 1 && goStep(stepIdx + 1) }, 'Siguiente', icon('next', { size: 17 }));
  page.append(
    h('div', { class: 'editor-head' },
      h('a', { href: '#/', class: 'btn icon back', 'aria-label': 'Volver a informes' }, icon('back', { size: 20 })),
      h('div', { class: 'titles' }, headTitle, headSub),
      !readOnly && aiEnabled() ? h('button', { class: 'btn icon ai-head', title: 'Asistente IA (ChatGPT / Gemini)', 'aria-label': 'Asistente IA', onclick: () => openAssistant({ ctx, mode: 'conclusion' }) }, '✦') : null,
      // v2.27: hablar de este trabajo en el chat (con el trabajo ya adjunto)
      !r.isNew && versionGte(state.serverVersion, '2.15.0') ? h('a', { class: 'btn icon chat-head', href: `#/chat-new?report=${encodeURIComponent(r.id)}`, title: 'Mensaje sobre este trabajo', 'aria-label': 'Mensaje sobre este trabajo' }, icon('chat', { size: 20 })) : null,
      peopleEl, saveEl),
    banner, stepsNav, body,
    h('div', { class: 'bottom-bar' }, prevBtn, count, nextBtn));
  drawStep();
  refreshSaveState();
  // v2.26: en directo con los demás (informe ya en el servidor, con conexión y servidor 2.14.0 o posterior)
  startLive();
  // Descarga las fotos en segundo plano para que el paso "Fotos" y el PDF salgan al instante
  if (navigator.onLine && !r.isNew) setTimeout(() => listPhotos(r.id, { cachedFirst: true }).then((ph) => ensurePhotoData(ph)).catch(() => {}), 800);
}

// ---------------------------------------------------------------------
// Paso "Revisar inglés"
// ---------------------------------------------------------------------
const TR_LABEL = { ok: ['Traducido', 'ok'], edited: ['Revisado a mano', 'ok'], outdated: ['El original cambió: volver a traducir', 'warn'], missing: ['Sin traducir', 'warn'], failed: ['Falló la traducción', 'bad'] };

function englishStep(r, readOnly) {
  const box = h('div', { class: 'stack' }, h('div', { class: 'muted' }, 'Cargando…'));
  let items = [];
  const draw = () => {
    box.innerHTML = '';
    const pending = items.filter((i) => ['missing', 'outdated', 'failed'].includes(trState(r.english, i)));
    box.appendChild(h('p', { class: 'muted' }, 'Las opciones de las listas ya salen en inglés. Aquí aparecen solo los textos que has escrito. Revisa la traducción: es automática y no es una certificación técnica. Los números de serie, IP y medidas se protegen y no se traducen.'));
    if (!items.length) { box.appendChild(h('p', {}, 'No hay textos libres que traducir.')); return; }
    if (!readOnly) box.appendChild(h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', disabled: !pending.length, onclick: (e) => translate(pending, e.target) }, `Traducir al inglés (${pending.length} pendientes)`),
      h('button', { class: 'btn', onclick: (e) => translate(items, e.target) }, 'Volver a traducir todo')));
    items.forEach((it) => {
      const s = trState(r.english, it);
      const cur = r.english[it.path];
      box.appendChild(h('div', { class: 'card tr', 'data-key': 'english:' + it.path },
        h('div', { class: 'row between' }, h('strong', {}, it.label), h('span', { class: `badge ${TR_LABEL[s][1]}` }, TR_LABEL[s][0])),
        h('div', { class: 'orig' }, marksNodes(it.text)),
        richText(h('textarea', { rows: 3, disabled: readOnly, placeholder: 'English text', oninput: (e) => { r.english = { ...r.english, [it.path]: { src: it.text, en: e.target.value, status: 'edited' } }; saveLocal(r); } },
          cur && cur.src === it.text ? cur.en : ''))));
    });
  };
  const translate = async (list, btn) => {
    if (!navigator.onLine) return toast('La traducción necesita conexión. Puedes escribir el inglés a mano.');
    btn.disabled = true; btn.textContent = 'Traduciendo…';
    try {
      const res = await api('translate', { texts: list.map((i) => i.text) }, { timeout: 120000 });
      const en = { ...r.english };
      list.forEach((it, k) => { en[it.path] = { src: it.text, en: res[k]?.ok ? res[k].text : '', status: res[k]?.ok ? 'auto' : 'failed' }; });
      r.english = en; await saveLocal(r);
      const bad = res.filter((x) => !x.ok).length;
      toast(bad ? `${bad} texto(s) no se pudieron traducir: escríbelos a mano` : 'Traducción lista. Revísala.');
    } catch (e) { toast('Error al traducir: ' + e.message); }
    draw();
  };
  listPhotos(r.id, { cachedFirst: true }).then((ph) => { items = getTranslatables(r, ph, state.people); draw(); });
  return box;
}

async function showHistory(r) {
  const box = h('div', {}, 'Cargando…');
  modal('Historial del informe', box);
  try {
    const rows = await api('history', { id: r.id });
    box.innerHTML = '';
    box.appendChild(h('table', { class: 'tbl' }, rows.map((a) => h('tr', {}, h('td', {}, fmtDateTime(a.at)), h('td', {}, a.user), h('td', {}, a.action), h('td', {}, a.detail)))));
  } catch (e) { box.textContent = e.message; }
}

export { sync };
