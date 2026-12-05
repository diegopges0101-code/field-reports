// v2.27: chat interno de trabajo (servidor 2.15.0). Sin directo: los mensajes se cargan al abrir el chat o una conversación,
// con «Actualizar», y al enviar llegan también los de los demás. Al abrir la app, un punto si hay algo sin leer.
//  · Conversaciones: General, una por equipo, «Supervisión y jefes» y privadas entre dos.
//  · Fotos a Google Drive por el puente con vale (como las de los informes); se bajan al verlas y se guardan en el móvil.
//  · Sin cobertura: lo enviado espera en el móvil (kv 'chat:outbox') y sale solo; el servidor no lo duplica.
//  · Aviso una vez por persona la primera vez que se entra.
import { icon } from '../svg.js';
import { h, toast, modal, uid, compressImage, fmtDateTime } from '../ui.js';
import { api, ApiError } from '../api.js';
import { kv } from '../db.js';
import { state } from '../store.js';
import { photoNet, makePost } from '../photo-net.js';
import { convTitle, mergeMessages, privateConv } from '../chat-model.js';
import { createOutbox } from '../chat-outbox.js';
import { initials, colorOf } from '../live-ui.js';
import { STATUS_LABEL } from './list.js';

/** Como replaceChildren, sin pintar «null» por las partes que no tocan (replaceChildren lo escribe como texto). */
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));

const OUTBOX = 'chat:outbox', IMG = 'chatimg:';
const MAX_TEXT = 2000, MAX_PHOTOS = 4;
const net = photoNet({ api, post: makePost(ApiError), ApiError, action: 'chatPhotoTicket' });
const nameOf = (id) => (state.people || []).find((p) => p.id === id)?.name || 'Persona';
const lastAt = {}; // conversación → hora del último mensaje que se ve (para traer los nuevos al enviar)

// ---------------------------------------------------------------------
// «Sin leer»: el punto del menú
// ---------------------------------------------------------------------
export function setUnread(n) {
  state.chatUnread = Math.max(0, Number(n) || 0);
  document.querySelectorAll('.chat-dot').forEach((d) => { d.hidden = !state.chatUnread; });
}

// ---------------------------------------------------------------------
// Envíos pendientes
// ---------------------------------------------------------------------
async function sendItem(it) {
  const photos = [];
  for (const p of it.photos || []) {
    const r = await net.upload({ id: p.pid, dataUrl: p.dataUrl }, { op: 'put', conv: it.conv, id: p.pid });
    if (!r) throw new ApiError('El servidor no admite fotos en el chat', 'old');
    photos.push({ pid: p.pid, fileId: r.fileId, receipt: r.receipt });
  }
  const d = await api('chatSend', { conv: it.conv, id: it.id, text: it.text, photos, report: it.report || '', since: lastAt[it.conv] || '' });
  window.dispatchEvent(new CustomEvent('chat-sent', { detail: { conv: it.conv, data: d } }));
  return d;
}
const outbox = createOutbox({
  load: async () => (await kv.get(OUTBOX)) || [],
  save: (list) => kv.set(OUTBOX, list),
  send: sendItem,
  isOffline: (e) => e && e.code === 'offline',
});
/** Envía lo que esperaba sin cobertura (al volver la red, al abrir el chat). */
export async function flushOutbox() {
  const r = await outbox.flush();
  for (const f of r.failed) toast(['No se pudo enviar un mensaje:', f.error?.message || '']);
  window.dispatchEvent(new CustomEvent('chat-outbox'));
  return r;
}
window.addEventListener('online', () => { flushOutbox().catch(() => {}); });

// ---------------------------------------------------------------------
// Aviso (una vez por persona)
// ---------------------------------------------------------------------
function askNotice() {
  return new Promise((resolve) => {
    let accepted = false;
    const m = modal('Chat de trabajo', h('p', {}, 'Este chat es una herramienta de trabajo de la empresa. La empresa puede revisar las conversaciones.'), [
      h('button', { class: 'btn primary', onclick: async () => {
        try { await api('chatNotice', {}); accepted = true; m.close(); } catch (e) { toast(e.message); }
      } }, 'Entendido'),
    ], { onClose: () => resolve(accepted) });
  });
}

// ---------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------
const face = (id) => h('span', { class: 'chat-face', style: { background: colorOf(id) }, 'data-nt': '' }, initials(nameOf(id)));
const timeOf = (iso) => fmtDateTime(iso);

/** Casillas de fotos: se bajan cuando se ven (y quedan guardadas en el móvil). */
const seen = new IntersectionObserver((entries) => {
  const want = entries.filter((e) => e.isIntersecting).map((e) => e.target);
  want.forEach((el) => seen.unobserve(el));
  if (want.length) loadImgs(want);
}, { rootMargin: '200px' });
async function loadImgs(els) {
  const missing = [];
  for (const el of els) {
    const url = await kv.get(IMG + el.dataset.pid);
    if (url) el.src = url; else missing.push(el);
  }
  if (!missing.length) return;
  try {
    await net.download(missing.map((el) => ({ id: el.dataset.pid })), {
      onGot: (id, url) => { kv.set(IMG + id, url); missing.filter((el) => el.dataset.pid === id).forEach((el) => { el.src = url; }); },
    });
  } catch (e) { missing.forEach((el) => { el.alt = 'Foto no disponible'; el.classList.add('chat-img-off'); }); }
}
function photoTile(pid, dataUrl) {
  const img = h('img', { class: 'chat-img', 'data-pid': pid, alt: 'Foto', src: dataUrl || null, onclick: () => { if (img.src) viewPhoto(img.src); } });
  if (!dataUrl) seen.observe(img);
  return img;
}
function viewPhoto(src) {
  const back = h('div', { class: 'chat-photo-view', onclick: () => back.remove() }, h('img', { src, alt: 'Foto' }));
  document.body.appendChild(back);
}
function reportCard(id, reports) {
  if (!id) return null;
  const r = reports && reports[id];
  if (!r) return h('div', { class: 'chat-report off' }, icon('file', { size: 16 }), 'Trabajo sin permiso');
  return h('a', { class: 'chat-report', href: `#/r/${encodeURIComponent(id)}` }, icon('file', { size: 16 }),
    h('span', { 'data-nt': '' }, [r.number || 'nº pendiente', r.site].filter(Boolean).join(' · ')), ' · ', STATUS_LABEL[r.status] || r.status);
}
function bubble(m, reports, pending) {
  const mine = m.author === state.user.id;
  return h('div', { class: `chat-msg${mine ? ' mine' : ''}${pending ? ' pending' : ''}`, 'data-id': m.id },
    mine ? null : face(m.author),
    h('div', { class: 'chat-bubble' },
      h('div', { class: 'chat-meta' }, mine ? null : h('strong', { 'data-nt': '' }, nameOf(m.author)), ' ', h('span', { class: 'muted tiny' }, pending ? 'pendiente' : timeOf(m.at))),
      m.text ? h('div', { class: 'chat-text', 'data-nt': '' }, m.text) : null,
      (m.photos || []).length ? h('div', { class: 'chat-imgs' }, m.photos.map((p) => (typeof p === 'string' ? photoTile(p) : photoTile(p.pid, p.dataUrl)))) : null,
      reportCard(m.report_id || m.report, reports)));
}

// ---------------------------------------------------------------------
// #/chat: lista de conversaciones
// ---------------------------------------------------------------------
export async function chatView(page) {
  flushOutbox().catch(() => {});
  let d;
  try { d = await api('chatList', {}); } catch (e) { fill(page, h('div', { class: 'error' }, e.code === 'offline' ? 'El chat necesita conexión.' : e.message)); return; }
  if (!d.notice && !(await askNotice())) { location.hash = '#/'; return; }
  setUnread(d.convs.reduce((a, c) => a + (c.unread || 0), 0));
  fill(page, 
    h('div', { class: 'row between chat-head' }, h('h2', {}, 'Chat'),
      h('a', { class: 'btn primary', href: '#/chat-new' }, icon('plus', { size: 17 }), 'Nuevo mensaje')),
    h('div', { class: 'list chat-list' }, d.convs.map((c) => convRow(c))),
    state.user.role === 'admin' ? h('a', { class: 'chat-all-link muted small', href: '#/chat-all' }, 'Todas las conversaciones') : null);
}
function convRow(c) {
  const preview = c.last ? [c.last.author === state.user.id ? 'Tú: ' : '', c.last.text || (c.last.photos ? '📷 Foto' : '')] : ['Sin mensajes'];
  return h('a', { class: `list-row chat-row${c.unread ? ' unread' : ''}`, href: `#/chat/${encodeURIComponent(c.conv)}` },
    c.kind === 'private' && c.other ? face(c.other) : h('span', { class: 'chat-face group' }, icon('chat', { size: 16 })),
    h('div', { class: 'grow' },
      h('div', { class: 'row between' }, h('strong', { 'data-nt': c.kind === 'general' || c.kind === 'sup' ? null : '' }, convTitle(c, state.people, state.teams)),
        c.last ? h('span', { class: 'muted tiny' }, timeOf(c.last.at)) : null),
      h('div', { class: 'muted small chat-preview', 'data-nt': c.last && c.last.text ? '' : null }, preview)),
    c.unread ? h('span', { class: 'chat-badge' }, String(c.unread)) : null);
}

// ---------------------------------------------------------------------
// #/chat/<conv>: una conversación
// ---------------------------------------------------------------------
export async function convView(page, conv, reportId = '') {
  let msgs = [], reports = {}, more = false, write = false, olderLoaded = false;
  const listEl = h('div', { class: 'chat-msgs' });
  const moreBtn = h('button', { class: 'btn small', hidden: true, onclick: () => loadOlder() }, 'Cargar anteriores');
  const title = h('h2', { 'data-nt': conv.startsWith('p:') || conv.startsWith('t:') ? '' : null }, '');
  const composer = h('div', { class: 'chat-compose' });
  fill(page, 
    h('div', { class: 'row between chat-head' },
      h('a', { href: '#/chat', class: 'btn icon back', 'aria-label': 'Volver al chat' }, icon('back', { size: 20 })), title,
      h('button', { class: 'btn small', onclick: () => refresh() }, icon('sync', { size: 16 }), 'Actualizar')),
    moreBtn, listEl, composer);

  const draw = async () => {
    const pend = (await outbox.pending(conv)).map((it) => bubble({ id: it.id, author: state.user.id, text: it.text, photos: it.photos, report: it.report }, reports, true));
    const atBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 80;
    fill(listEl, ...(msgs.length || pend.length ? [...msgs.map((m) => bubble(m, reports)), ...pend] : [h('p', { class: 'muted' }, 'Todavía no hay mensajes.')]));
    moreBtn.hidden = !more;
    if (atBottom || !listEl.dataset.ready) { listEl.scrollTop = listEl.scrollHeight; window.scrollTo(0, document.body.scrollHeight); listEl.dataset.ready = '1'; }
  };
  const remember = () => { if (msgs.length) lastAt[conv] = msgs[msgs.length - 1].at; };
  async function refresh() {
    try {
      const d = await api('chatOpen', { conv });
      msgs = mergeMessages(msgs, d.messages); reports = { ...reports, ...d.reports }; write = d.write;
      if (!olderLoaded) more = d.more;
      remember();
      title.textContent = titleOf();
      drawComposer();
      await draw();
      chatListUnreadRefresh();
    } catch (e) { toast(e.code === 'offline' ? 'Sin conexión: se ve lo último que se cargó' : e.message); if (!msgs.length) fill(listEl, h('div', { class: 'error' }, e.message)); }
  }
  async function loadOlder() {
    if (!msgs.length) return;
    try {
      const d = await api('chatOpen', { conv, before: msgs[0].at });
      const keep = listEl.scrollHeight - listEl.scrollTop;
      msgs = mergeMessages(msgs, d.messages); reports = { ...reports, ...d.reports }; more = d.more; olderLoaded = true;
      await draw();
      listEl.scrollTop = listEl.scrollHeight - keep;
    } catch (e) { toast(e.message); }
  }
  function titleOf() {
    const c = conv === 'general' ? { kind: 'general' } : conv === 'sup' ? { kind: 'sup' } : conv.startsWith('t:') ? { kind: 'team', team: conv.slice(2) } : (() => {
      const [, a, b] = conv.split(':');
      return a === state.user.id ? { kind: 'private', other: b } : b === state.user.id ? { kind: 'private', other: a } : { kind: 'private', a, b };
    })();
    return convTitle(c, state.people, state.teams);
  }

  // ---- escribir ----
  let photos = [], attached = reportId || '';
  const text = h('textarea', { class: 'chat-text-in', rows: 2, maxlength: MAX_TEXT, placeholder: 'Escribe un mensaje…' });
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async (e) => {
    for (const f of [...e.target.files]) {
      if (photos.length >= MAX_PHOTOS) { toast(`Máximo ${MAX_PHOTOS} fotos por mensaje`); break; }
      photos.push({ pid: uid().replace(/[^A-Za-z0-9_-]/g, ''), dataUrl: await compressImage(f) });
    }
    e.target.value = ''; drawExtras();
  } });
  const extras = h('div', { class: 'chat-extras' });
  function drawExtras() {
    fill(extras, 
      ...photos.map((p, i) => h('span', { class: 'chat-thumb' }, h('img', { src: p.dataUrl, alt: 'Foto' }),
        h('button', { class: 'btn small ghost-dark', 'aria-label': 'Quitar foto', onclick: () => { photos.splice(i, 1); drawExtras(); } }, icon('x', { size: 14 })))),
      attached ? h('span', { class: 'chat-chip' }, icon('file', { size: 14 }), h('span', { 'data-nt': '' }, attachedLabel()),
        h('button', { class: 'btn small ghost-dark', 'aria-label': 'Quitar trabajo', onclick: () => { attached = ''; drawExtras(); } }, icon('x', { size: 14 }))) : null);
  }
  let attachedInfo = null;
  const attachedLabel = () => (attachedInfo ? [attachedInfo.number || 'nº pendiente', attachedInfo.site_name || attachedInfo.site_code].filter(Boolean).join(' · ') : 'Trabajo adjunto');
  function drawComposer() {
    if (!write) { fill(composer, conv.startsWith('p:') && !conv.split(':').includes(state.user.id) ? h('p', { class: 'muted small' }, 'Solo lectura.') : h('p', { class: 'muted small' }, 'No puedes escribir en esta conversación.')); return; }
    if (composer.firstChild) return;
    fill(composer, extras, h('div', { class: 'row chat-compose-row' },
      h('button', { class: 'btn icon', title: 'Añadir fotos', 'aria-label': 'Añadir fotos', onclick: () => file.click() }, icon('camera', { size: 20 })),
      h('button', { class: 'btn icon', title: 'Adjuntar trabajo', 'aria-label': 'Adjuntar trabajo', onclick: pickReport }, icon('file', { size: 20 })),
      text, file,
      h('button', { class: 'btn primary', onclick: sendNow }, 'Enviar')));
    drawExtras();
  }
  async function sendNow() {
    const t = text.value;
    if (!t.trim() && !photos.length) return;
    if (t.length > MAX_TEXT) return toast('Mensaje demasiado largo');
    const it = { id: uid().replace(/[^A-Za-z0-9_-]/g, ''), conv, text: t, photos: photos.slice(), report: attached };
    for (const p of it.photos) kv.set(IMG + p.pid, p.dataUrl); // quien la manda la ve sin bajarla
    await outbox.add(it);
    text.value = ''; photos = []; attached = ''; attachedInfo = null; drawExtras();
    await draw();
    const r = await flushOutbox();
    if (r.left) toast('Sin conexión: el mensaje se enviará solo');
  }
  async function pickReport() {
    const q = h('input', { type: 'search', placeholder: 'Buscar Case, nº, cliente, sitio…' });
    const box = h('div', { class: 'list' });
    const m = modal('Adjuntar trabajo', h('div', { class: 'stack' }, q, box));
    const load = async () => {
      try {
        const rows = await api('listReports', { q: q.value, limit: 20 });
        fill(box, ...rows.map((r) => h('button', { class: 'list-row chat-pick', onclick: () => { attached = r.id; attachedInfo = r; m.close(); drawExtras(); } },
          h('span', { 'data-nt': '' }, [r.number || 'nº pendiente', r.site_name || r.site_code, r.client].filter(Boolean).join(' · ')))));
      } catch (e) { fill(box, h('p', { class: 'muted' }, e.message)); }
    };
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
    load();
  }
  if (attached) { try { const rows = await api('listReports', { q: '', limit: 80 }); attachedInfo = rows.find((r) => r.id === attached) || null; } catch { /* se ve como «Trabajo adjunto» */ } }

  // lo enviado (por mí, también desde la cola) y lo que llegó con ello
  const onSent = (e) => {
    if (e.detail.conv !== conv || !listEl.isConnected) return;
    const d = e.detail.data;
    msgs = mergeMessages(msgs, [d.message, ...(d.newer || [])]); reports = { ...reports, ...d.reports };
    remember(); draw();
  };
  const onOutbox = () => { if (listEl.isConnected) draw(); };
  window.addEventListener('chat-sent', onSent);
  window.addEventListener('chat-outbox', onOutbox);
  window.addEventListener('hashchange', function off() {
    window.removeEventListener('chat-sent', onSent); window.removeEventListener('chat-outbox', onOutbox); window.removeEventListener('hashchange', off);
  });
  title.textContent = titleOf();
  await refresh();
}
/** Tras abrir una conversación (queda leída), el punto del menú se pone al día con lo que diga el servidor. */
async function chatListUnreadRefresh() {
  try { const d = await api('chatList', {}); setUnread(d.convs.reduce((a, c) => a + (c.unread || 0), 0)); } catch { /* sin red */ }
}

// ---------------------------------------------------------------------
// #/chat-new: a quién escribir (con ?report=<id>, el trabajo ya adjunto)
// ---------------------------------------------------------------------
export async function newView(page, reportId = '') {
  const go = (conv) => { location.hash = `#/chat/${encodeURIComponent(conv)}${reportId ? '?report=' + encodeURIComponent(reportId) : ''}`; };
  let convs = [];
  try { convs = (await api('chatList', {})).convs.filter((c) => c.kind !== 'private'); } catch (e) { toast(e.message); }
  const people = (state.people || []).filter((p) => p.active && p.id !== state.user.id).sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
  const q = h('input', { type: 'search', placeholder: 'Buscar persona…', oninput: () => drawPeople() });
  const peopleBox = h('div', { class: 'list' });
  const drawPeople = () => fill(peopleBox, ...people.filter((p) => !q.value || String(p.name).toLowerCase().includes(q.value.toLowerCase()))
    .map((p) => h('button', { class: 'list-row chat-row', onclick: () => go(privateConv(state.user.id, p.id)) }, face(p.id), h('strong', { 'data-nt': '' }, p.name))));
  drawPeople();
  fill(page, 
    h('div', { class: 'row chat-head' }, h('a', { href: '#/chat', class: 'btn icon back', 'aria-label': 'Volver al chat' }, icon('back', { size: 20 })), h('h2', {}, 'Nuevo mensaje')),
    reportId ? h('p', { class: 'muted small' }, 'Elige dónde enviar el mensaje sobre este trabajo.') : null,
    convs.length ? h('div', { class: 'card' }, h('h4', {}, 'Grupos'), h('div', { class: 'list' }, convs.map((c) => h('button', { class: 'list-row chat-row', onclick: () => go(c.conv) },
      h('span', { class: 'chat-face group' }, icon('chat', { size: 16 })), h('strong', { 'data-nt': c.kind === 'team' ? '' : null }, convTitle(c, state.people, state.teams)))))) : null,
    h('div', { class: 'card' }, h('h4', {}, 'Persona'), q, peopleBox));
}

// ---------------------------------------------------------------------
// #/chat-all: todas las conversaciones (solo administradores)
// ---------------------------------------------------------------------
export async function allView(page) {
  if (state.user.role !== 'admin') { location.hash = '#/chat'; return; }
  let d;
  try { d = await api('chatList', { all: true }); } catch (e) { fill(page, h('div', { class: 'error' }, e.message)); return; }
  const notices = d.notices || {};
  const people = (state.people || []).filter((p) => p.active).sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
  fill(page, 
    h('div', { class: 'row chat-head' }, h('a', { href: '#/chat', class: 'btn icon back', 'aria-label': 'Volver al chat' }, icon('back', { size: 20 })), h('h2', {}, 'Todas las conversaciones')),
    h('div', { class: 'list chat-list' }, d.convs.map((c) => convRow({ ...c, unread: c.member ? c.unread : 0 }))),
    h('div', { class: 'card mt' }, h('h4', {}, 'Aviso del chat aceptado'),
      h('div', { class: 'list' }, people.map((p) => h('div', { class: 'list-row' }, h('strong', { class: 'grow', 'data-nt': '' }, p.name),
        h('span', { class: 'muted small' }, notices[p.id] ? fmtDateTime(notices[p.id]) : 'Todavía no'))))));
}
