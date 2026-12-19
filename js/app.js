import { icon } from './svg.js';
import { h, $, toast } from './ui.js';
import { api, setToken, getToken } from './api.js';
import { state, bootstrap, sync, pendingCount, applyBootData, logoKey } from './store.js';
import { kv } from './db.js';
import { applyCachedIcons, applyLogoIcons, cachedLogo } from './icons.js';
import { API_URL } from './config.js';
import { APP_VERSION } from './version.js';
import { initI18n, loadDict, lang, setLang, LANGS } from './i18n.js';
import { listView, defaultList } from './views/list.js';
import { ROLE_LABEL, teamsOnServer } from './teams.js';
import { can, canRoute } from './perms.js';
import { versionGte } from './elements.js';
import { tools, isDesktop } from './starlink-tools.js'; // v2.35: extensión de pruebas Starlink (solo ordenador)

const chatOn = () => versionGte(state.serverVersion, '2.15.0'); // v2.27: chat interno

const root = () => $('#app');

// v2.21: al arrancar solo se carga lo necesario para la lista. El resto de pantallas (y todo lo que arrastran:
// formularios, fotos, PDF, inglés…) se carga al abrirlas, y el editor se precarga en un rato libre.
const VIEWS = {
  editor: () => import('./views/editor.js'),
  admin: () => import('./views/admin.js'),
  teams: () => import('./views/teams.js'),
  stats: () => import('./views/stats.js'),
  chat: () => import('./views/chat.js'), // v2.27
  starlink: () => import('./views/starlink-tools.js'), // v2.35
};
const idle = (fn, ms = 1500) => setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 5000 }) : fn()), ms);

// ---------------------------------------------------------------------
// Barra superior + indicador de sincronización
// ---------------------------------------------------------------------
function navLinks() {
  const cur = location.hash.split('?')[0] || '#/';
  const link = (href, label) => h('a', { href, class: cur === href || (href === '#/' && (cur === '' || cur === '#/' || cur.startsWith('#/r/'))) || (href === '#/chat' && cur.startsWith('#/chat')) ? 'active' : '' }, label);
  // v2.18: «Equipos de trabajo» (organigrama) para todos
  // v2.19: cada enlace de administración según los permisos que manda el servidor (js/perms.js)
  // v2.27: «Chat» con un punto si hay mensajes sin leer (se sabe al abrir la app)
  return [link('#/', 'Informes'), chatOn() ? link('#/chat', ['Chat', h('span', { class: 'chat-dot', hidden: !state.chatUnread, 'aria-label': 'Mensajes sin leer' })]) : null,
    link('#/stats', 'Estadísticas'), teamsOnServer() ? link('#/teams', 'Equipos de trabajo') : null,
    can('users.edit') ? link('#/admin/users', 'Usuarios') : null, can('catalog.manage') ? link('#/admin/catalog', 'Catálogo') : null,
    can('company.manage') ? link('#/admin/company', 'Empresa') : null];
}

/** Selector de idioma (inglés por defecto). Los informes salen siempre en inglés. */
function langPicker(cls = '') {
  return h('div', { class: `lang-pick ${cls}`, 'data-nt': '' },
    Object.entries(LANGS).map(([k, l]) => h('button', { type: 'button', class: k === lang() ? 'on' : '', title: l.name, 'aria-label': l.name, onclick: () => setLang(k) }, l.short)));
}

/** v2.35: «Starlink tools». Con la extensión abre su panel; en un ordenador sin ella, la página para instalarla; en el móvil no sale. */
function starlinkMenuItem(close) {
  try {
    if (tools.available()) return h('button', { onclick: async () => { close(); (await VIEWS.starlink()).openStarlinkTools(); } }, icon('chart'), 'Starlink tools');
    if (isDesktop()) return h('button', { onclick: () => { close(); location.hash = '#/starlink-tools'; } }, icon('chart'), 'Starlink tools');
  } catch { /* sin entrada */ }
  return null;
}

function openMenu() {
  const close = () => { back.remove(); menu.remove(); };
  const back = h('div', { class: 'menu-back', onclick: close });
  const menu = h('div', { class: 'menu', onclick: (e) => { if (e.target.tagName === 'A') close(); } },
    h('div', { class: 'who' }, state.user?.name, h('br'), h('span', { class: 'tiny' }, ROLE_LABEL[state.user?.role] || '')),
    navLinks(),
    h('div', { class: 'menu-lang' }, h('span', {}, 'Idioma'), langPicker()),
    starlinkMenuItem(close),
    h('button', { onclick: () => { close(); sync(); toast('Sincronizando…'); } }, icon('sync'), 'Sincronizar ahora'),
    h('button', { onclick: () => { close(); logout(); } }, icon('logout'), 'Salir'),
    h('div', { class: 'who tiny', style: { borderBottom: 0, borderTop: '1px solid #eef0f3', marginTop: '4px' } }, `v${APP_VERSION}`));
  document.body.append(back, menu);
}

function topbar() {
  return h('header', { class: 'topbar' },
    h('a', { href: '#/', class: 'brand' }, state.logo ? h('img', { src: state.logo, alt: '' }) : null, h('span', {}, 'Field Reports')),
    h('nav', { class: 'topnav' }, navLinks()),
    h('span', { id: 'sync-pill', class: 'pill' }),
    h('button', { class: 'menu-btn', 'aria-label': 'Menú', onclick: openMenu }, icon('menu', { size: 20 })));
}

async function updatePill(detail) {
  const el = $('#sync-pill');
  if (!el) return;
  const pend = detail?.pending || await pendingCount();
  if (!navigator.onLine) { el.className = 'pill bad'; el.textContent = pend.total ? `Sin red · ${pend.total}` : 'Sin red'; el.title = 'Sin conexión: se guarda en este dispositivo'; }
  else if (state.syncing) { el.className = 'pill warn'; el.textContent = 'Subiendo…'; }
  else if (pend.total) { el.className = 'pill warn'; el.textContent = `${pend.total} por subir`; el.title = state.lastError || ''; }
  else { el.className = 'pill ok'; el.textContent = 'Al día'; }
}
window.addEventListener('sync', (e) => updatePill(e.detail));
window.addEventListener('online', () => updatePill());
window.addEventListener('report-state', () => updatePill());
window.addEventListener('offline', () => updatePill());

// ---------------------------------------------------------------------
// Acceso
// ---------------------------------------------------------------------
/** Tras entrar: los datos y la lista ya vienen en la respuesta del login → se muestra la app sin esperar más. */
async function afterLogin(r) {
  setToken(r.token);
  if (r.boot) {
    await applyBootData(r.boot);
    await kv.set(defaultList(r.boot.user).key, { rows: r.list || [], at: Date.now() });
    await start();
  } else await start({ fresh: true });
}

function loginView() {
  // Despierta el servidor de Google mientras se escribe la contraseña (evita el "arranque en frío")
  api('ping', {}, { timeout: 30000 }).catch(() => {});
  const user = h('input', { autocomplete: 'username', autocapitalize: 'none', required: true });
  const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const err = h('div', { class: 'error', hidden: true });
  const btn = h('button', { class: 'btn primary full-w mt' }, 'Entrar');
  const form = h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true; btn.disabled = true; btn.textContent = 'Entrando…';
    try {
      const r = await api('login', { username: user.value, password: pw.value, logoKey: await logoKey() }, { timeout: 120000 });
      if (r.mustChange) { setToken(r.token); return render(changePasswordView(pw.value)); }
      await afterLogin(r);
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    btn.disabled = false; btn.textContent = 'Entrar';
  } },
  cachedLogo() ? h('img', { class: 'login-logo', src: cachedLogo(), alt: '' }) : null,
  h('h2', { style: { textAlign: 'center' } }, 'Field Reports'), h('p', { class: 'muted', style: { textAlign: 'center' } }, 'Surveys e informes de instalación'),
  h('label', { class: 'label' }, 'Usuario o email'), user,
  h('label', { class: 'label mt' }, 'Contraseña'), pw, err, btn,
  h('p', { class: 'muted small mt' }, '¿Sin cuenta o contraseña olvidada? Pídesela al administrador.'),
  h('p', { class: 'muted tiny' }, `v${APP_VERSION}`));
  return h('div', { class: 'login' }, langPicker('on-login'), form);
}

function changePasswordView(oldPw = '') {
  const old = h('input', { type: 'password', value: oldPw, autocomplete: 'current-password' });
  const n1 = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8 });
  const n2 = h('input', { type: 'password', autocomplete: 'new-password' });
  const err = h('div', { class: 'error', hidden: true });
  return h('div', { class: 'login' }, h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true;
    if (n1.value !== n2.value) { err.textContent = 'Las contraseñas no coinciden'; err.hidden = false; return; }
    try {
      const r = await api('changePassword', { oldPassword: old.value, newPassword: n1.value, logoKey: await logoKey() }, { timeout: 120000 });
      toast('Contraseña cambiada'); await afterLogin(r);
    } catch (ex) {
      err.textContent = ex.code === 'offline'
        ? 'El servidor no respondió a tiempo. Puede que el cambio SÍ se haya guardado: pulsa "Salir" y entra con la contraseña NUEVA; si no funciona, con la antigua.'
        : ex.message;
      err.hidden = false;
    }
  } },
  h('h2', {}, 'Elige tu contraseña'), h('p', { class: 'muted' }, 'Es obligatorio cambiar la contraseña provisional (mínimo 8 caracteres).'),
  h('label', { class: 'label' }, 'Contraseña actual'), old,
  h('label', { class: 'label mt' }, 'Nueva contraseña'), n1,
  h('label', { class: 'label mt' }, 'Repite la nueva contraseña'), n2, err,
  h('button', { class: 'btn primary full-w mt' }, 'Guardar'),
  h('button', { type: 'button', class: 'btn full-w mt', onclick: () => { setToken(''); render(loginView()); } }, 'Salir y volver a entrar')));
}

async function logout() {
  const pend = await pendingCount();
  if (pend.total && !confirm(`Hay ${pend.total} cambio(s) sin subir. Si sales ahora se quedarán en este dispositivo y se subirán la próxima vez que entres. ¿Salir?`)) return;
  setToken(''); state.user = null; location.hash = '#/'; render(loginView());
}

// ---------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------
function render(view) {
  document.documentElement.classList.remove('boot-login');
  const r = root(); r.innerHTML = ''; r.appendChild(view);
}

/** Esqueleto mientras se carga una pantalla: desaparece en cuanto la pantalla pinta algo. */
function loading(page) {
  const sk = h('div', { class: 'loading-skel', 'aria-busy': 'true' }, h('div', { class: 'skel', style: { height: '44px' } }), h('div', { class: 'skel skel-row' }), h('div', { class: 'skel skel-row' }), h('div', { class: 'skel skel-row' }));
  page.replaceChildren(sk);
  const mo = new MutationObserver(() => { if ([...page.children].some((c) => c !== sk)) { sk.remove(); mo.disconnect(); } });
  mo.observe(page, { childList: true });
}

async function route() {
  if (!state.user) return;
  const hash = location.hash || '#/';
  const page = h('main', { class: 'page' });
  render(h('div', {}, topbar(), page));
  updatePill();
  try {
    let m;
    if (!canRoute(hash)) page.appendChild(h('div', { class: 'warn' }, 'No tienes permiso para ver esta pantalla.'));
    else if ((m = hash.match(/^#\/r\/([^?]+)(?:\?step=(\d+))?/))) { loading(page); await (await VIEWS.editor()).editorView(page, decodeURIComponent(m[1]), Number(m[2] || 0)); }
    else if (hash === '#/stats') { loading(page); await (await VIEWS.stats()).statsView(page); }
    else if (chatOn() && hash === '#/chat') { loading(page); await (await VIEWS.chat()).chatView(page); }
    else if (chatOn() && hash === '#/chat-all') { loading(page); await (await VIEWS.chat()).allView(page); }
    else if (chatOn() && (m = hash.match(/^#\/chat-new(?:\?report=([^&]+))?$/))) { loading(page); await (await VIEWS.chat()).newView(page, decodeURIComponent(m[1] || '')); }
    else if (chatOn() && (m = hash.match(/^#\/chat\/([^?]+)(?:\?report=([^&]+))?$/))) { loading(page); await (await VIEWS.chat()).convView(page, decodeURIComponent(m[1]), decodeURIComponent(m[2] || '')); }
    else if (hash === '#/admin/users') { loading(page); await (await VIEWS.admin()).usersView(page); }
    else if (hash === '#/teams' || hash === '#/admin/teams') { loading(page); await (await VIEWS.teams()).teamsView(page); }
    else if (hash === '#/admin/catalog') { loading(page); await (await VIEWS.admin()).catalogView(page); }
    else if (hash === '#/starlink-tools') { (await VIEWS.starlink()).starlinkToolsView(page); }
    else if (hash === '#/admin/company') { loading(page); await (await VIEWS.admin()).companyView(page); }
    else await listView(page);
  } catch (e) {
    page.appendChild(h('div', { class: 'error' }, e.message));
  }
}

async function start({ fresh = false } = {}) {
  try {
    await bootstrap({ cachedFirst: !fresh });
  } catch (e) {
    if (e.code === 'must_change') return render(changePasswordView());
    if (e.code === 'auth') return render(loginView());
    render(h('div', { class: 'page' }, h('div', { class: 'error' }, 'No se pudo arrancar: ', e.message)));
    return;
  }
  window.onhashchange = () => route();
  applyLogoIcons(state.logo);
  await route();
  sync();
  idle(() => { VIEWS.editor().catch(() => {}); }); // abrir un informe será inmediato
  // v2.27: mensajes del chat que esperaban sin cobertura (el módulo del chat también los envía al volver la red)
  kv.get('chat:outbox').then((l) => { if (chatOn() && l && l.length) VIEWS.chat().then((c) => c.flushOutbox()).catch(() => {}); }).catch(() => {});
  registerSW();
}

window.addEventListener('auth-expired', () => { state.user = null; render(loginView()); toast('Sesión caducada: vuelve a entrar'); });
window.addEventListener('must-change', () => render(changePasswordView()));
window.addEventListener('boot-refreshed', () => { const b = $('.topbar'); if (b && state.user) b.replaceWith(topbar()); updatePill(); applyLogoIcons(state.logo); });

// v2.21: el service worker se registra cuando la app ya se ve (en la primera visita no le quita red a la pantalla)
let swDone = false;
function registerSW() {
  if (swDone || !('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  swDone = true;
  const hadController = !!navigator.serviceWorker.controller;
  // Versión nueva publicada: se aplica sola si no estás escribiendo un informe
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (!location.hash.startsWith('#/r/')) location.reload();
    else toast('Hay una versión nueva de la app: se aplicará al volver a la lista', 6000);
  });
  idle(() => navigator.serviceWorker.register('sw.js').catch(() => {}), hadController ? 0 : 2500);
}

// Arranque
(async () => {
  await loadDict(); // el diccionario solo se carga si la app no está en español
  initI18n();
  applyCachedIcons();
  if (API_URL.includes('PEGA_AQUI')) {
    render(h('div', { class: 'page' }, h('div', { class: 'error' }, 'Falta configurar la URL de Apps Script en js/config.js (ver guía, paso 4).')));
  } else if (getToken()) start(); else { render(loginView()); registerSW(); }
})();
