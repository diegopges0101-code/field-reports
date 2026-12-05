import { h, toast, modal, confirmBox, confirmDelete, fmtDateTime, copyText, compressImage, downloadBlob } from '../ui.js';
import { api } from '../api.js';
import { state, bootstrap } from '../store.js';
import { iconsZip, iconPreview, iconMode, setIconMode, applyLogoIcons } from '../icons.js';
import { icon } from '../svg.js';
import { ROLE_LABEL, teamsOnServer } from '../teams.js';
import { can, grantable } from '../perms.js';
import { API_URL } from '../config.js';
import { connectMailer, forgetMailer, sendMail, mailAccount, userMailOn, isMailerUrl } from '../mailer.js';
import { versionGte } from '../elements.js';
import { usageRows, fmtBytes, fmtCount } from '../usage.js';

// v2.19: roles que el usuario actual puede dar (los manda el servidor); «Jefe de equipo» solo con servidor ≥ 2.6.0
const roles = (keep) => Object.fromEntries(Object.entries(ROLE_LABEL).filter(([k]) => (grantable().includes(k) || k === keep) && (k !== 'lead' || teamsOnServer())));
const teamSelect = (value, onchange, attrs = {}) => h('select', { ...attrs, onchange },
  h('option', { value: '', selected: !value }, 'Sin equipo de trabajo'),
  (state.teams || []).map((t) => h('option', { value: t.id, selected: t.id === value }, t.name + (t.active ? '' : ' (inactivo)'))));

// ---------------------------------------------------------------------
// Piezas comunes de las pantallas de administración
// ---------------------------------------------------------------------
const pageHead = (title, sub, action) => h('div', { class: 'ad-head' },
  h('div', { class: 'grow' }, h('h2', {}, title), sub ? h('p', { class: 'muted' }, sub) : null), action || null);

const fieldBox = (label, control, { full = false, help = '' } = {}) => h('div', { class: `field ${full ? 'full' : 'half'}` },
  h('label', { class: 'label' }, label), control, help ? h('div', { class: 'help' }, help) : null);

/** Interruptor (sí / no) */
function toggle(on, onChange, { label = '', disabled = false } = {}) {
  const inp = h('input', { type: 'checkbox', role: 'switch', checked: on, disabled, onchange: (e) => onChange(e.target.checked, e.target) });
  return h('label', { class: `switch ${disabled ? 'dis' : ''}` }, inp, h('span', { class: 'track' }, h('span', { class: 'thumb' })), label ? h('span', { class: 'sw-label' }, label) : null);
}

/** Bloque desplegable ("＋ Nuevo …") */
function collapsible(title, body, open = false) {
  const box = h('div', { class: `card ad-collapse ${open ? 'open' : ''}` });
  const head = h('button', { type: 'button', class: 'ad-collapse-head', onclick: () => box.classList.toggle('open') },
    h('span', { class: 'ad-plus' }, icon('plus', { size: 18 })), h('span', { class: 'grow' }, title), icon('back', { size: 16, cls: 'chev' }));
  box.append(head, h('div', { class: 'ad-collapse-body' }, body));
  return box;
}

const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export function showPassword(name, pw) {
  modal('Contraseña provisional', h('div', { class: 'stack' },
    h('p', {}, `Pásale a ${name} estos datos. Al entrar tendrá que cambiar la contraseña.`),
    h('div', { class: 'pw-box' }, pw),
    h('button', { class: 'btn primary', onclick: async () => { await copyText(pw); toast('Copiada'); } }, icon('copy'), 'Copiar contraseña'),
    h('p', { class: 'muted small' }, 'No se volverá a mostrar.')));
}

// =====================================================================
// USUARIOS
// =====================================================================
export async function usersView(page) {
  const list = h('div', { class: 'ad-list' }, [1, 2, 3].map(() => h('div', { class: 'skel', style: { height: '132px' } })));
  const count = h('span', { class: 'badge' }, '…');
  const f = {
    username: h('input', { required: true, autocapitalize: 'none', autocomplete: 'off', placeholder: 'ej. jose' }),
    name: h('input', { required: true, placeholder: 'ej. José García' }),
    email: h('input', { type: 'email', placeholder: 'opcional' }),
    job_title: h('input', { placeholder: 'ej. Field Technician' }),
    role: h('select', {}, Object.entries(roles()).map(([k, v]) => h('option', { value: k, selected: k === 'technician' }, v))),
    ...(teamsOnServer() ? { team_id: teamSelect('', null) } : {}),
  };
  const form = h('form', { class: 'form-grid', onsubmit: async (e) => {
    e.preventDefault();
    const btn = e.submitter || form.querySelector('button'); btn.disabled = true;
    try {
      const res = await api('createUser', { user: Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()])) });
      showPassword(f.name.value, res.password);
      Object.values(f).forEach((el) => { if (el.tagName === 'INPUT') el.value = ''; });
      add.classList.remove('open');
      load(); bootstrap();
    } catch (ex) { toast(ex.message); }
    btn.disabled = false;
  } },
  fieldBox('Usuario (para entrar)', f.username),
  fieldBox('Nombre completo', f.name, { help: 'Sale en los informes' }),
  fieldBox('Email', f.email, { help: 'También sirve para entrar' }),
  fieldBox('Cargo', f.job_title, { help: 'Firma del correo' }),
  fieldBox('Rol', f.role),
  f.team_id ? fieldBox('Equipo de trabajo', f.team_id, { help: 'Su jefe de equipo ve y aprueba sus trabajos' }) : null,
  h('div', { class: 'full' }, h('button', { class: 'btn primary' }, icon('plus'), 'Crear usuario y generar contraseña')));
  const add = can('users.create') ? collapsible('Nuevo usuario', form) : null;

  page.append(...[pageHead('Usuarios', state.user.role === 'supervisor'
    ? 'Quién puede entrar en la app. Como supervisor general gestionas técnicos y jefes de equipo; los supervisores y administradores los gestiona el administrador.'
    : 'Quién puede entrar en la app y qué puede hacer.', count), add, list].filter(Boolean));

  async function load() {
    let users;
    try { users = await api('listUsers'); } catch (e) { list.replaceChildren(h('div', { class: 'error' }, e.message)); return; }
    count.textContent = `${users.filter((u) => u.active).length} activos`;
    list.replaceChildren(...users.map(userCard));
  }

  function userCard(u) {
    const me = u.id === state.user.id;
    // el servidor dice a quién puede gestionar este usuario (servidor anterior: el admin, a todos)
    const editable = u.manageable !== undefined ? !!u.manageable : state.user.role === 'admin';
    if (!editable) return h('div', { class: `card ad-user ro ${u.active ? '' : 'off'}` },
      h('div', { class: 'ad-user-top' },
        h('div', { class: 'avatar' }, initials(u.name)),
        h('div', { class: 'grow ad-user-id' },
          h('div', { class: 'ad-name' }, h('strong', {}, u.name), me ? h('span', { class: 'badge' }, 'Tú') : null, !u.active ? h('span', { class: 'badge bad' }, 'Inactivo') : null),
          h('div', { class: 'muted small ellip' }, [u.username, u.email].filter(Boolean).join(' · ')),
          h('div', { class: 'muted small' }, [ROLE_LABEL[u.role] || u.role, (state.teams || []).find((t) => t.id === u.team_id)?.name].filter(Boolean).join(' · ')))));
    const upd = async (patch, msg = 'Guardado') => { try { await api('updateUser', { id: u.id, patch }); toast(msg); load(); bootstrap(); } catch (e) { toast(e.message); load(); } };
    return h('div', { class: `card ad-user ${u.active ? '' : 'off'}` },
      h('div', { class: 'ad-user-top' },
        h('div', { class: 'avatar' }, initials(u.name)),
        h('div', { class: 'grow ad-user-id' },
          h('div', { class: 'ad-name' }, h('strong', {}, u.name),
            me ? h('span', { class: 'badge' }, 'Tú') : null,
            !u.active ? h('span', { class: 'badge bad' }, 'Inactivo') : null,
            u.must_change ? h('span', { class: 'badge warn' }, 'Contraseña provisional') : null),
          h('div', { class: 'muted small ellip' }, [u.username, u.email].filter(Boolean).join(' · ')),
          h('div', { class: 'muted tiny' }, `Último acceso: ${fmtDateTime(u.last_login) || 'nunca'}`)),
        me ? null : toggle(u.active, (on) => upd({ active: on }, on ? 'Usuario activado' : 'Usuario desactivado'), { label: u.active ? 'Activo' : 'Inactivo' })),
      h('div', { class: 'ad-user-fields' },
        h('div', {}, h('div', { class: 'sublabel' }, 'Nombre completo (sale en los informes)'),
          h('input', { value: u.name || '', placeholder: 'ej. Diego Pérez', autocomplete: 'off', onchange: (e) => {
            const v = e.target.value.trim();
            if (!v) { e.target.value = u.name; return toast('El nombre no puede quedar vacío'); }
            upd({ name: v }, 'Nombre guardado');
          } })),
        h('div', {}, h('div', { class: 'sublabel' }, 'Email (también sirve para entrar)'),
          h('input', { type: 'email', value: u.email || '', placeholder: 'opcional', autocomplete: 'off', onchange: (e) => upd({ email: e.target.value.trim() }, 'Email guardado') })),
        h('div', {}, h('div', { class: 'sublabel' }, 'Rol'),
          h('select', { disabled: me, onchange: (e) => upd({ role: e.target.value }) }, Object.entries(roles(u.role)).map(([k, v]) => h('option', { value: k, selected: k === u.role }, v)))),
        teamsOnServer() ? h('div', {}, h('div', { class: 'sublabel' }, 'Equipo de trabajo'), teamSelect(u.team_id, (e) => upd({ team_id: e.target.value }, 'Equipo guardado'))) : null,
        h('div', {}, h('div', { class: 'sublabel' }, 'Cargo'),
          h('input', { placeholder: 'Cargo', value: u.job_title || '', onchange: (e) => upd({ job_title: e.target.value }) }))),
      h('div', { class: 'ad-actions' },
        me ? null : h('button', { class: 'btn small', onclick: async () => {
          if (!(await confirmBox(`¿Generar una contraseña nueva para ${u.name}? La actual dejará de valer.`, 'Generar'))) return;
          try { const r = await api('resetPassword', { id: u.id }); showPassword(u.name, r.password); load(); } catch (e) { toast(e.message); }
        } }, icon('sync', { size: 16 }), 'Nueva contraseña'),
        me || !can('users.delete') ? null : h('button', { class: 'btn small danger', onclick: async () => {
          if (!(await confirmDelete({ section: 'Usuarios', field: 'Usuario', value: [u.name, u.email].filter(Boolean).join(' · '),
            consequence: 'el usuario no podrá entrar y desaparecerá de la lista. Si solo quieres que no entre, mejor desactívalo.' }))) return;
          try { await api('deleteUser', { id: u.id }); toast('Eliminado'); load(); } catch (e) { toast(e.message); }
        } }, icon('trash', { size: 16 }), 'Eliminar')));
  }
  load();
}

// =====================================================================
// CATÁLOGO
// =====================================================================
const KINDS = [['antenna', 'Antenas'], ['mount', 'Monturas'], ['router', 'Routers'], ['cable', 'Cables'], ['accessory', 'Accesorios'], ['sim', 'SIM']];
const FAMILY_LABEL = { standard: 'Standard', standard_actuated: 'Standard Actuated', mini: 'Mini', performance_gen3: 'Performance Gen 3', flat_hp: 'Flat High Perf.', high_performance: 'High Performance', enterprise: 'Enterprise' };
const FAMILIES = Object.keys(FAMILY_LABEL);
const MANUFACTURERS = ['Starlink', 'Peplink', 'OneWeb', 'VSAT', 'TVRO', 'SIM', 'Third-party', 'Other'];
let kind = 'antenna';

export async function catalogView(page) {
  const tabs = h('div', { class: 'ad-tabs' });
  const addBox = h('div', {});
  const search = h('input', { type: 'search', placeholder: 'Buscar en el catálogo…', oninput: () => drawList() });
  const list = h('div', { class: 'ad-list' });
  page.append(pageHead('Catálogo de equipos', 'Lo que añadas aparece al momento en los desplegables. Desactivar no borra: los informes antiguos lo conservan.'),
    tabs, addBox, h('div', { class: 'ad-search' }, icon('search', { size: 17 }), search), list);

  const save = async (item, msg = 'Guardado') => {
    try { state.catalog = await api('saveCatalogItem', { item }); toast(msg); draw(); } catch (e) { toast(e.message); draw(); }
  };

  function draw() {
    tabs.replaceChildren(...KINDS.map(([k, l]) => {
      const n = state.catalog.filter((c) => c.kind === k).length;
      return h('button', { class: `ad-tab ${k === kind ? 'on' : ''}`, onclick: () => { kind = k; search.value = ''; draw(); } }, l, h('span', { class: 'n' }, n));
    }));
    addBox.replaceChildren(addForm());
    drawList();
  }

  function addForm() {
    const man = h('select', {}, MANUFACTURERS.map((m) => h('option', { selected: (kind === 'router' ? 'Peplink' : kind === 'sim' ? 'SIM' : 'Starlink') === m }, m)));
    const name = h('input', { required: true, placeholder: kind === 'antenna' ? 'ej. Starlink Standard Kit (V4)' : 'Nombre en inglés' });
    const fam = h('select', {}, FAMILIES.map((x) => h('option', { value: x }, FAMILY_LABEL[x])));
    const compat = new Set();
    const label = KINDS.find(([k]) => k === kind)[1].toLowerCase();
    const form = h('form', { class: 'form-grid', onsubmit: (e) => {
      e.preventDefault();
      save({ kind, manufacturer: man.value, name: name.value.trim(), family: kind === 'antenna' ? fam.value : '', compat: [...compat] }, 'Añadido');
    } },
    fieldBox('Fabricante', man),
    fieldBox('Nombre', name, { help: 'Tal como saldrá en el PDF' }),
    kind === 'antenna' ? fieldBox('Familia', fam, { help: 'Sirve para filtrar las monturas compatibles' }) : null,
    kind === 'mount' ? fieldBox('Compatible con', h('div', { class: 'chips' }, FAMILIES.map((x) => h('button', { type: 'button', class: 'chip', onclick: (e) => { compat.has(x) ? compat.delete(x) : compat.add(x); e.currentTarget.classList.toggle('on'); } }, FAMILY_LABEL[x]))), { full: true }) : null,
    h('div', { class: 'full' }, h('button', { class: 'btn primary' }, icon('plus'), 'Añadir al catálogo')));
    return collapsible(`Añadir a ${label}`, form);
  }

  function drawList() {
    const q = search.value.trim().toLowerCase();
    const items = state.catalog.filter((c) => c.kind === kind && (!q || `${c.name} ${c.manufacturer} ${c.family}`.toLowerCase().includes(q)));
    if (!items.length) { list.replaceChildren(h('p', { class: 'muted ad-empty' }, q ? 'Nada coincide con la búsqueda.' : 'Todavía no hay nada en esta categoría.')); return; }
    list.replaceChildren(...items.map((c) => h('div', { class: `card ad-item ${c.active ? '' : 'off'}` },
      h('div', { class: 'ad-item-top' },
        h('div', { class: 'grow' },
          h('div', { class: 'ad-item-name' }, c.name),
          h('div', { class: 'ad-meta' }, h('span', { class: 'tag' }, c.manufacturer), c.family ? h('span', { class: 'tag' }, FAMILY_LABEL[c.family] || c.family) : null)),
        toggle(c.active, (on) => save({ ...c, active: on }, on ? 'Activado' : 'Desactivado'), { label: c.active ? 'Activo' : 'Oculto' })),
      kind === 'mount' ? h('div', { class: 'ad-compat' }, h('div', { class: 'sublabel' }, 'Compatible con'),
        h('div', { class: 'chips' }, FAMILIES.map((x) => h('button', { class: `chip tiny ${c.compat.includes(x) ? 'on' : ''}`, onclick: () => save({ ...c, compat: c.compat.includes(x) ? c.compat.filter((y) => y !== x) : [...c.compat, x] }) }, FAMILY_LABEL[x])))) : null)));
  }
  draw();
}

// =====================================================================
// EMPRESA
// =====================================================================
export async function companyView(page) {
  const c = { ...state.config };
  let dirty = false;
  const saveBtn = h('button', { class: 'btn primary', disabled: true, onclick: () => save() }, icon('check'), 'Guardar cambios');
  const bar = h('div', { class: 'ad-savebar' }, h('span', { class: 'muted small grow' }, 'Se aplica a los informes nuevos y a los no emitidos.'), saveBtn);
  const mark = () => { dirty = true; saveBtn.disabled = false; bar.classList.add('dirty'); };
  const input = (k, ph = '') => h('input', { value: c[k] || '', placeholder: ph, oninput: (e) => { c[k] = e.target.value; mark(); } });

  const logoImg = h('img', { class: 'logo-prev', src: state.logo || '', alt: 'Logo', hidden: !state.logo });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg', hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    c.logo = await compressImage(f, 420, 0.85); logoImg.src = c.logo; logoImg.hidden = false; mark();
  } });

  async function save() {
    saveBtn.disabled = true;
    try { await api('saveConfig', { config: c }); await bootstrap(); dirty = false; bar.classList.remove('dirty'); toast('Guardado'); }
    catch (e) { toast(e.message); saveBtn.disabled = false; }
  }

  const section = (title, sub, ...body) => h('section', { class: 'card ad-section' },
    h('div', { class: 'ad-sec-head' }, h('h4', {}, title), sub ? h('p', { class: 'muted small' }, sub) : null), ...body);

  page.append(pageHead('Empresa', 'Datos que aparecen en los informes, el correo y la app.'),
    section('Identidad', 'Nombre y logo de la portada del PDF.',
      h('div', { class: 'form-grid' },
        fieldBox('Nombre de la empresa', input('company_name', 'ej. Orbius'), { full: true }),
        h('div', { class: 'field full' }, h('label', { class: 'label' }, 'Logo'),
          h('div', { class: 'ad-logo' }, h('div', { class: 'ad-logo-box' }, logoImg, state.logo ? null : h('span', { class: 'muted small' }, 'Sin logo')),
            h('div', { class: 'stack' },
              h('button', { type: 'button', class: 'btn small', onclick: () => file.click() }, icon('image', { size: 16 }), 'Cambiar logo'),
              h('span', { class: 'help' }, 'PNG o JPG. Si pegaste 08_Logo.gs en Apps Script, se usa ese.')), file)))),
    section('Documentos', 'Textos fijos del PDF y del correo.',
      h('div', { class: 'form-grid' },
        fieldBox('Línea de contacto de la portada', input('contact_line', 'Dirección | email | teléfono'), { full: true }),
        fieldBox('Pie de página del PDF', input('footer_text'), { full: true }),
        fieldBox('Firma del correo', input('signature', 'ej. Orbius Field Services'), { help: 'Va debajo del nombre del técnico' }),
        fieldBox('CC por defecto en los correos', input('default_cc', 'email@empresa.com')))),
    section('Flujo de trabajo', null,
      h('div', { class: 'ad-row-switch' },
        h('div', { class: 'grow' }, h('strong', {}, 'Exigir aprobación antes de emitir'), h('div', { class: 'muted small' }, 'Un supervisor o administrador debe aprobar el informe antes de emitirlo.')),
        toggle(String(c.require_approval) === 'true', (on) => { c.require_approval = String(on); mark(); })),
      h('div', { class: 'ad-row-switch' },
        h('div', { class: 'grow' }, h('strong', {}, 'Asistente IA (ChatGPT / Gemini)'), h('div', { class: 'muted small' }, 'Botones ✦ para redactar textos y conclusiones y generar imágenes de replanteo con la cuenta de ChatGPT o Gemini de cada técnico. Envía datos técnicos a un servicio externo (nunca emails, teléfonos, IP ni nº de serie).')),
        toggle(String(c.ai_enabled ?? 'true') !== 'false', (on) => { c.ai_enabled = String(on); mark(); }))),
    mailSection(),
    iconSection(),
    state.user?.role === 'admin' ? usageSection() : null,
    bar);

  // v2.20: correo desde la cuenta de Google de cada usuario con el «servicio de correo personal» (Mailer.gs): sin Google Cloud
  function mailSection() {
    const out = h('div', { class: 'muted small mt' });
    const showState = () => { out.textContent = mailAccount() ? `Tu Gmail está conectado: ${mailAccount()}.` : 'Tu Gmail aún no está conectado: se conecta solo la primera vez que envías.'; };
    const copyRow = (label, value) => h('div', { class: 'field full' }, h('label', { class: 'label' }, label),
      h('div', { class: 'row wrap' }, h('code', { class: 'origin', 'data-nt': '' }, value),
        h('button', { type: 'button', class: 'btn small', onclick: async () => { await copyText(value); toast('Copiado'); } }, icon('copy', { size: 15 }), 'Copiar')));
    const ready = () => {
      if (dirty) { toast('Guarda primero los cambios'); return false; }
      if (!versionGte(state.serverVersion, '2.10.0')) { toast('Hay que actualizar Code.gs a la versión 2.10.0'); return false; }
      if (!userMailOn()) { toast('Pega y guarda primero la dirección del servicio de correo'); return false; }
      return true;
    };
    const urlInput = input('mailer_url', 'https://script.google.com/macros/s/…/exec');
    urlInput.addEventListener('change', () => { if (urlInput.value.trim() && !isMailerUrl(urlInput.value)) toast('Esa dirección no es la de una aplicación web de Apps Script (termina en /exec)'); });
    if (userMailOn()) showState();
    return section('Correo de cada usuario', 'Para que los correos (al cliente, a NetSuite y los avisos de asignación) salgan desde la cuenta de Google de quien usa la app, y para crear borradores de Gmail con el PDF ya adjunto. No hace falta Google Cloud.',
      h('div', { class: 'form-grid' },
        fieldBox('Dirección del servicio de correo personal', urlInput, { full: true,
          help: 'La dirección /exec de Mailer.gs, un segundo Apps Script (pasos en el LEEME). Vacío: los correos salen de la cuenta de la empresa, como hasta ahora.' }),
        copyRow('Dirección del servidor (cópiala en Mailer.gs, en API_URL)', API_URL)),
      h('div', { class: 'row wrap mt' },
        h('button', { type: 'button', class: 'btn', onclick: () => {
          if (!ready()) return;
          connectMailer().then((ok) => { if (ok) showState(); else out.textContent = 'No se ha confirmado la conexión.'; }, (e) => { out.textContent = e.message; });
        } }, 'Conectar mi Gmail'),
        h('button', { type: 'button', class: 'btn', onclick: () => {
          if (!ready()) return;
          if (!state.user?.email) return toast('Tu usuario no tiene correo en la app');
          const files = [{ name: 'prueba.txt', mime: 'text/plain', blob: new Blob(['Field Reports: prueba de correo con adjunto.\n'], { type: 'text/plain' }) }];
          sendMail({ reportId: '', to: state.user.email, subject: 'Field Reports – test email', body: 'This is a test email from Field Reports, with a small attachment.\n', files, channel: 'test',
            confirm: [`Se enviará un correo de prueba con un adjunto a ${state.user.email}.`] })
            .then((res) => { if (res) { out.textContent = res.via === 'gmail' ? `Funciona: correo de prueba enviado desde ${res.from}. Míralo en tu bandeja de entrada.` : 'Enviado desde la cuenta de la empresa.'; } }, (e) => { out.textContent = e.message; });
        } }, 'Enviarme un correo de prueba'),
        h('button', { type: 'button', class: 'btn', onclick: () => {
          if (!mailAccount()) return toast('Tu Gmail no está conectado');
          forgetMailer().then(() => { out.textContent = 'Desconectado. Para quitar también el permiso en Google: myaccount.google.com → Seguridad → Aplicaciones de terceros.'; }, (e) => toast(e.message));
        } }, 'Desconectar mi Gmail')),
      out);
  }

}

// Icono de la app (pantalla de inicio del móvil, pestaña del navegador)
function iconSection() {
  const prev = h('div', {});
  let mode = iconMode();
  const draw = async () => {
    prev.replaceChildren();
    if (!state.logo) { prev.appendChild(h('p', { class: 'muted' }, 'No hay logo: pega tu 08_Logo.gs en Apps Script o sube uno arriba.')); return; }
    try { prev.appendChild(await iconPreview(state.logo, mode)); } catch { prev.appendChild(h('p', { class: 'error' }, 'El logo no es una imagen válida.')); }
  };
  const modeSel = h('div', { class: 'seg' },
    h('button', { type: 'button', class: mode === 'symbol' ? 'on' : '', onclick: (e) => pick('symbol', e) }, 'Solo el símbolo'),
    h('button', { type: 'button', class: mode === 'full' ? 'on' : '', onclick: (e) => pick('full', e) }, 'Logo completo'));
  function pick(m, e) {
    mode = m; setIconMode(m); [...modeSel.children].forEach((b) => b.classList.toggle('on', b === e.currentTarget));
    draw(); applyLogoIcons(state.logo);
  }
  draw();
  return h('section', { class: 'card ad-section' },
    h('div', { class: 'ad-sec-head' }, h('h4', {}, 'Icono de la app'),
      h('p', { class: 'muted small' }, 'Se crea a partir del logo. En la pestaña del navegador y en iPhone se aplica solo. Para que salga al instalar la app en Android o PC, descarga los iconos y súbelos a la carpeta icons de GitHub.')),
    modeSel, prev,
    h('button', { class: 'btn', onclick: async (e) => {
      if (!state.logo) return toast('No hay logo');
      const b = e.currentTarget; b.disabled = true;
      try { downloadBlob(await iconsZip(state.logo, mode), 'iconos-app.zip'); toast('Descomprime iconos-app.zip y sube los 5 archivos a la carpeta icons de GitHub'); }
      catch (err) { toast(err.message); }
      b.disabled = false;
    } }, icon('download'), 'Descargar iconos para GitHub'));
}

// v2.25: «Consumo y límites» (solo administradores): cuánto se lleva de cada plan gratuito y «Pasar ahora a Drive»
function usageSection() {
  const body = h('div', { class: 'usage' }, h('p', { class: 'muted small' }, 'Cargando…'));
  const num = (txt) => h('span', { 'data-nt': '' }, txt);
  const meter = (r) => h('div', { class: 'usage-row' },
    h('div', { class: 'usage-top' }, h('strong', {}, r.label),
      h('span', { class: 'usage-val ' + r.level }, r.used == null ? r.text : num(r.text + (r.pct != null ? ` · ${String(r.pct).replace('.', ',')} %` : '')))),
    h('div', { class: 'meter' }, h('i', { class: r.level, style: { width: Math.min(100, Math.max(r.pct || 0, r.pct ? 1 : 0)) + '%' } })),
    h('div', { class: 'help' }, r.help));
  const backupLine = (b) => h('p', { class: 'small mt' },
    b ? [h('span', {}, 'Última copia a la hoja de cálculo:'), ' ', num(fmtDateTime(b.at)), ' ',
      h('span', { class: 'pill ' + (b.ok ? 'ok' : 'bad') }, b.ok ? 'Bien' : 'Con error'), b.ok ? null : h('span', { class: 'muted small', 'data-nt': '' }, ' ' + (b.error || ''))]
      : h('span', { class: 'muted' }, 'Aún no hay copia automática a la hoja de cálculo.'));
  const monthsTable = (months) => (months || []).length ? h('details', { class: 'mt' },
    h('summary', {}, 'Informes y fotos nuevos por mes'),
    h('table', { class: 'usage-months' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Mes'), h('th', {}, 'Informes'), h('th', {}, 'Fotos'))),
      h('tbody', {}, months.slice().reverse().map((m) => h('tr', {}, h('td', {}, num(m.month.slice(5) + '/' + m.month.slice(0, 4))), h('td', {}, num(fmtCount(m.reports))), h('td', {}, num(fmtCount(m.photos)))))))) : null;

  async function load() {
    let u;
    try { u = await api('usage'); } catch (e) {
      body.replaceChildren(h('p', { class: 'muted small' }, /Acción desconocida/.test(e.message) ? 'Se verá cuando la app use el servidor nuevo (Supabase).' : e.message));
      return;
    }
    const rows = usageRows(u);
    const group = (g, title) => { const rs = rows.filter((r) => r.group === g); return rs.length ? h('div', { class: 'usage-group' }, h('h5', {}, title), rs.map(meter)) : null; };
    body.replaceChildren(
      group('Supabase', 'Supabase (plan gratuito)'),
      group('Google', 'Google') || h('p', { class: 'muted small' }, 'Google no ha contestado: su consumo no se puede ver ahora.'),
      backupLine(u.backup),
      monthsTable(u.months),
      h('div', { class: 'row wrap mt' },
        h('button', { type: 'button', class: 'btn', onclick: () => offload(load) }, icon('cloud'), 'Pasar ahora a Drive'),
        h('button', { type: 'button', class: 'btn', onclick: () => load() }, icon('sync'), 'Actualizar')),
      h('p', { class: 'muted small' }, h('span', {}, 'Medido:'), ' ', num(fmtDateTime(u.measuredAt))));
  }
  load();
  return h('section', { class: 'card ad-section' },
    h('div', { class: 'ad-sec-head' }, h('h4', {}, 'Consumo y límites'),
      h('p', { class: 'muted small' }, 'Lo que se lleva gastado de los planes gratuitos. Verde: bien; naranja: desde el 70 %; rojo: desde el 90 %.')),
    body);
}

// «Pasar ahora a Drive»: elige qué, mira cuánto es (vista previa) y confirma
function offload(after) {
  const sel = h('select', {},
    [['6', 'Emitidos o archivados hace más de 6 meses'], ['3', 'Emitidos o archivados hace más de 3 meses'], ['12', 'Emitidos o archivados hace más de 12 meses'], ['0', 'Todos los emitidos y archivados']]
      .map(([v, t]) => h('option', { value: v }, t)));
  const info = h('div', { class: 'offload-info' });
  const go = h('button', { class: 'btn primary', disabled: true, onclick: () => run() }, 'Pasar a Drive');
  const num = (txt) => h('b', { 'data-nt': '' }, txt);
  let token = 0;
  async function preview() {
    const mine = ++token;
    go.disabled = true;
    info.replaceChildren(h('p', { class: 'muted small' }, 'Calculando…'));
    let p;
    try { p = await api('offloadPreview', { months: Number(sel.value) }); } catch (e) { if (mine === token) info.replaceChildren(h('p', { class: 'error' }, e.message)); return; }
    if (mine !== token) return;
    const any = p.json.count > 0 || p.thumbs.count > 0;
    info.replaceChildren(
      h('p', {}, h('span', {}, 'Informes:'), ' ', num(`${fmtCount(p.json.count)} (${fmtBytes(p.json.bytes)})`)),
      h('p', {}, h('span', {}, 'Miniaturas de fotos:'), ' ', num(`${fmtCount(p.thumbs.count)} (${fmtBytes(p.thumbs.bytes)})`)),
      h('p', { class: 'muted small' }, any
        ? 'Antes se hace una copia a la hoja de cálculo. Los informes se siguen viendo igual; abrir uno antiguo tarda un poco más.'
        : 'Nada que pasar con esta opción.'));
    go.disabled = !any;
  }
  async function run() {
    go.disabled = true; sel.disabled = true;
    info.replaceChildren(h('p', { class: 'muted small' }, 'Pasando a Drive… puede tardar un par de minutos. No cierres esta ventana.'));
    try {
      const r = await api('offloadRun', { months: Number(sel.value) }, { timeout: 170000 });
      m.close();
      toast(r.more ? 'Hecho en parte: vuelve a pulsar «Pasar ahora a Drive» para seguir' : (r.failed ? 'Hecho, pero algunos informes no se pudieron pasar (se reintentará)' : 'Hecho: pasado a Drive'));
      after();
    } catch (e) { info.replaceChildren(h('p', { class: 'error' }, e.message)); sel.disabled = false; go.disabled = false; }
  }
  sel.addEventListener('change', preview);
  const m = modal('Pasar ahora a Drive', h('div', {},
    h('p', { class: 'small' }, 'Deja sitio en Supabase llevando a la carpeta de Google Drive lo de los informes ya cerrados.'),
    h('div', { class: 'field full' }, h('label', { class: 'label' }, 'Qué pasar'), sel),
    info), [h('button', { class: 'btn', onclick: () => m.close() }, 'Cancelar'), go]);
  preview();
}
