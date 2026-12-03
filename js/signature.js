// =====================================================================
//  v2.21: firmas con el dedo (cliente y técnico o encargado).
//  · Se guardan como trazos (vector), no como imagen: unos pocos kB, nítidas a cualquier tamaño.
//  · Panel a pantalla completa pensado para el móvil: sin desplazamientos ni zoom mientras se firma,
//    trazo suave (curvas entre puntos medios) y grosor según la velocidad (o la presión, con lápiz).
//  · La misma función pinta la firma en pantalla y en el PDF, así salen iguales.
// =====================================================================
import { h, toast } from './ui.js';
import { icon } from './svg.js';
import { tr } from './i18n.js';
import { state } from './store.js';
import { encode, decode, simplify, hasInk, bbox } from './sig-codec.js';

export { encode, decode, hasInk };

export const INK = '#0b1f44';
const MIN_W = 1.1, MAX_W = 3.4; // grosor en unidades del panel (≈ px CSS al firmar)

// ---------------------------------------------------------------------
// Dibujo: curvas cuadráticas entre los puntos medios, con el grosor medio de cada tramo
// ---------------------------------------------------------------------
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
function dot(ctx, p, s) { ctx.beginPath(); ctx.arc(p.x, p.y, (p.w * s) / 2, 0, Math.PI * 2); ctx.fill(); }
/** Dibuja el tramo que termina en el punto i (para pintar mientras se firma o la firma entera). */
function segment(ctx, pts, i, s) {
  if (i === 0) return dot(ctx, pts[0], s);
  const a = pts[i - 1], b = pts[i];
  ctx.lineWidth = ((a.w + b.w) / 2) * s;
  ctx.beginPath();
  if (i === 1) { ctx.moveTo(a.x, a.y); ctx.lineTo(mid(a, b).x, mid(a, b).y); }
  else { const m0 = mid(pts[i - 2], a), m1 = mid(a, b); ctx.moveTo(m0.x, m0.y); ctx.quadraticCurveTo(a.x, a.y, m1.x, m1.y); }
  ctx.stroke();
}
function tail(ctx, pts, s) {
  if (pts.length < 2) return;
  const a = pts[pts.length - 2], b = pts[pts.length - 1], m = mid(a, b);
  ctx.lineWidth = b.w * s; ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(b.x, b.y); ctx.stroke();
}
function prepare(ctx, color) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color; ctx.fillStyle = color;
}
function drawAll(ctx, strokes, s, color) {
  prepare(ctx, color);
  for (const pts of strokes) { for (let i = 0; i < pts.length; i++) segment(ctx, pts, i, s); tail(ctx, pts, s); }
}

/**
 * La firma recortada a su contenido y centrada en un lienzo de width×height (px reales). Devuelve el canvas.
 * Se usa para la vista previa y para el PDF.
 */
export function renderSignature(sig, width, height, { color = INK, pad = 0.06 } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width)); c.height = Math.max(1, Math.round(height));
  const strokes = decode(sig?.d);
  if (!strokes.length) return c;
  const b = bbox(strokes);
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  // a escala para llenar el hueco (sin estirar una firma muy corta: mínimo 40×20 unidades)
  const s = Math.min((c.width * (1 - 2 * pad)) / Math.max(bw, 40), (c.height * (1 - 2 * pad)) / Math.max(bh, 20));
  const ctx = c.getContext('2d');
  ctx.translate((c.width - bw * s) / 2 - b.x0 * s, (c.height - bh * s) / 2 - b.y0 * s);
  ctx.scale(s, s);
  // una firma larga se reduce mucho: el trazo no adelgaza por debajo de lo legible
  drawAll(ctx, strokes, Math.max(1, (c.height / 110) / s), color);
  return c;
}
/** PNG (data URL) de la firma, para el PDF. */
export const signaturePng = (sig, width = 1200, height = 450) => renderSignature(sig, width, height).toDataURL('image/png');

// ---------------------------------------------------------------------
// Panel para firmar (pantalla completa)
// ---------------------------------------------------------------------
/**
 * Abre el panel. who: { title, name } para la cabecera. Devuelve { v, w, h, d } o null si se cancela.
 * El panel captura todos los puntos (getCoalescedEvents) y pinta solo el último tramo en cada evento.
 */
export function signPad({ title, name }) {
  return new Promise((resolve) => {
    const canvas = h('canvas', { class: 'sig-canvas', 'aria-label': tr('Zona para firmar') });
    const hint = h('div', { class: 'sig-hint' }, 'Firma aquí con el dedo');
    const area = h('div', { class: 'sig-area' }, h('div', { class: 'sig-line' }), h('span', { class: 'sig-x', 'aria-hidden': 'true' }, '✕'), hint, canvas);
    const clearBtn = h('button', { type: 'button', class: 'btn', onclick: () => { strokes = []; redraw(); sync(); } }, icon('trash', { size: 17 }), 'Borrar');
    const okBtn = h('button', { type: 'button', class: 'btn primary', disabled: true, onclick: () => done(true) }, icon('check', { size: 17 }), 'Aceptar');
    const overlay = h('div', { class: 'sig-overlay', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'sig-head' },
        h('div', { class: 'sig-title' }, h('strong', {}, title), name ? h('span', { class: 'muted', 'data-nt': '' }, name) : null),
        h('button', { type: 'button', class: 'icon-btn sig-close', 'aria-label': tr('Cancelar'), onclick: () => done(false) }, icon('x', { size: 20 }))),
      area,
      h('div', { class: 'sig-foot' },
        h('span', { class: 'muted small sig-rotate' }, 'Si el móvil está en vertical, puedes girarlo para tener más espacio.'),
        h('div', { class: 'row' }, clearBtn, h('button', { type: 'button', class: 'btn', onclick: () => done(false) }, 'Cancelar'), okBtn)));

    // Coordenadas: «unidades del panel» fijadas al abrir (VW×VH). Si el panel cambia de tamaño (al girar el móvil),
    // se dibuja escalado y centrado, y lo nuevo se sigue guardando en las mismas unidades.
    let VW = 0, VH = 0, s = 1, ox = 0, oy = 0, dpr = 1, ctx = null;
    let strokes = [], cur = null, last = null;
    const docLock = [document.documentElement.style.overflow, document.body.style.overflow];
    function layout() {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
      if (!VW) { VW = r.width; VH = r.height; }
      s = Math.min(r.width / VW, r.height / VH); ox = (r.width - VW * s) / 2; oy = (r.height - VH * s) / 2;
      ctx = canvas.getContext('2d', { desynchronized: true }) || canvas.getContext('2d');
      redraw();
    }
    function toScreen() { ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy); prepare(ctx, INK); }
    function redraw() {
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      toScreen(); drawAll(ctx, strokes, 1, INK);
    }
    const sync = () => { const ink = strokes.some((st) => st.length > 1) || strokes.length > 0; okBtn.disabled = !ink; hint.hidden = ink; };
    function point(e) {
      const r = canvas.getBoundingClientRect();
      const x = (e.clientX - r.left - ox) / s, y = (e.clientY - r.top - oy) / s;
      let w;
      if (e.pointerType === 'pen' && e.pressure > 0) w = MIN_W + (MAX_W - MIN_W) * Math.min(1, e.pressure * 1.2);
      else if (last) {
        const dt = Math.max(1, e.timeStamp - last.t), v = Math.hypot(x - last.x, y - last.y) / dt; // unidades/ms
        const target = Math.max(MIN_W, Math.min(MAX_W, MAX_W - v * 1.3));
        w = last.w * 0.65 + target * 0.35; // suavizado: el grosor no salta
      } else w = (MIN_W + MAX_W) / 2 + 0.4;
      return { x, y, w, t: e.timeStamp };
    }
    function add(e) {
      const p = point(e);
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.35) return; // puntos casi iguales: fuera
      cur.push(p); last = p;
      segment(ctx, cur, cur.length - 1, 1);
    }
    function down(e) {
      if (e.button > 0 || cur) return;
      e.preventDefault();
      canvas.setPointerCapture?.(e.pointerId);
      cur = []; last = null; strokes.push(cur);
      toScreen(); add(e); sync();
    }
    function move(e) {
      if (!cur) return;
      e.preventDefault();
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      (list.length ? list : [e]).forEach(add);
    }
    function up(e) {
      if (!cur) return;
      if (e.type === 'pointerup') { const p = point(e); if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 0.35) { cur.push(p); segment(ctx, cur, cur.length - 1, 1); } }
      tail(ctx, cur, 1);
      const i = strokes.indexOf(cur);
      strokes[i] = simplify(cur.map(({ x, y, w }) => ({ x, y, w })));
      cur = null; last = null; sync();
    }
    const stopTouch = (e) => e.preventDefault(); // iOS: ni desplazamiento, ni lupa, ni zoom mientras se firma
    function done(ok) {
      if (cur) up({ type: 'pointercancel' });
      const out = ok ? { v: 1, w: Math.round(VW), h: Math.round(VH), d: encode(strokes) } : null;
      if (ok && !hasInk(out)) return toast('Falta la firma');
      ro.disconnect(); window.removeEventListener('keydown', key);
      document.documentElement.style.overflow = docLock[0]; document.body.style.overflow = docLock[1];
      overlay.remove();
      resolve(out);
    }
    const key = (e) => { if (e.key === 'Escape') done(false); };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', (e) => { if (cur) up(e); });
    canvas.addEventListener('touchstart', stopTouch, { passive: false });
    canvas.addEventListener('touchmove', stopTouch, { passive: false });
    canvas.addEventListener('contextmenu', stopTouch);
    window.addEventListener('keydown', key);
    const ro = new ResizeObserver(() => layout());
    document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden';
    document.body.appendChild(overlay);
    ro.observe(canvas);
    layout();
  });
}

// ---------------------------------------------------------------------
// Campo del formulario: nombre, cargo y firma
// ---------------------------------------------------------------------
const ROLES = ['Captain', 'Chief Engineer', 'Chief Officer', 'Second Engineer', 'ETO', 'IT Officer', 'Site Manager', 'Owner', 'Technician', 'Team Lead', 'Supervisor'];
const fmtAt = (iso, loc) => { const t = new Date(iso); return Number.isNaN(+t) ? '' : t.toLocaleString(loc, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

/**
 * f.signer: 'client' (nombre libre) o 'staff' (elige entre las personas del informe, o escribe otro nombre).
 * v: { name, role, person, v, w, h, d, at, by }. set(valor, repintar).
 */
export function signatureField(f, ctx, v, ro, set, { people = [], locale = 'es-ES' } = {}) {
  const val = { ...(v || {}) };
  const signed = hasInk(val);
  const save = (patch, re = false) => { Object.assign(val, patch); set({ ...val }, re); };
  const box = h('div', { class: `sig-card${signed ? ' signed' : ''}` });

  // nombre (y cargo)
  let nameEl;
  if (f.signer === 'staff') {
    // personas del informe primero (técnicos y supervisor), luego el resto
    const ids = [...(ctx.data.technicians?.ids || []), ...(ctx.data.supervisor?.ids || [])];
    const inReport = people.filter((p) => ids.includes(p.id));
    const others = people.filter((p) => !ids.includes(p.id) && p.active !== false);
    const sel = h('select', { disabled: ro || signed, onchange: (e) => {
      const p = people.find((x) => x.id === e.target.value);
      save(p ? { person: p.id, name: p.name, other: false } : { person: '', name: '', other: e.target.value === '__other' }, true);
    } },
    h('option', { value: '' }, '— Elige —'),
    inReport.length ? h('optgroup', { label: tr('En este informe') }, inReport.map((p) => h('option', { value: p.id, selected: val.person === p.id }, p.name))) : null,
    others.length ? h('optgroup', { label: tr('Otras personas') }, others.map((p) => h('option', { value: p.id, selected: val.person === p.id }, p.name))) : null,
    h('option', { value: '__other', selected: !val.person && (val.other || !!val.name) }, 'Otra persona…'));
    const otherIn = (!val.person && (val.other || val.name))
      ? h('input', { type: 'text', value: val.name || '', placeholder: 'Nombre y apellidos', disabled: ro || signed, oninput: (e) => save({ name: e.target.value }) }) : null;
    nameEl = h('div', { class: 'stack-s' }, sel, otherIn);
  } else {
    if (!val.name && !signed && ctx.data.client_contact && !ro) val.name = ctx.data.client_contact; // sugerido: el contacto en sitio
    nameEl = h('input', { type: 'text', value: val.name || '', placeholder: 'Nombre y apellidos', autocomplete: 'off', disabled: ro || signed, oninput: (e) => save({ name: e.target.value }) });
  }
  const listId = `sig-roles-${f.key}`;
  const roleEl = h('input', { type: 'text', value: val.role || '', list: listId, placeholder: f.signer === 'staff' ? 'Technician' : 'Captain', autocomplete: 'off', disabled: ro || signed, oninput: (e) => save({ role: e.target.value }) });

  async function sign() {
    const name = (val.name || '').trim();
    if (!name) return toast('Escribe primero el nombre de quien firma');
    const out = await signPad({ title: f.label, name });
    if (!out) return;
    save({ ...out, name, at: new Date().toISOString(), by: state.user?.id || '' }, true);
  }
  const clear = () => save({ v: undefined, w: undefined, h: undefined, d: '', at: '', by: '' }, true);

  let pad;
  if (signed) {
    const cw = 520, ch = 170;
    const c = renderSignature(val, cw * 2, ch * 2);
    c.className = 'sig-img'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${tr('Firma de')} ${val.name || ''}`);
    pad = h('div', { class: 'sig-preview' }, c,
      h('div', { class: 'sig-meta small' }, icon('check', { size: 15 }), h('span', { 'data-nt': '' }, `${val.name || ''}${val.role ? ` · ${val.role}` : ''}`), val.at ? h('span', { class: 'muted', 'data-nt': '' }, ` · ${fmtAt(val.at, locale)}`) : null),
      ro ? null : h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn small', onclick: sign }, icon('pen', { size: 15 }), 'Firmar de nuevo'),
        h('button', { type: 'button', class: 'btn small danger', onclick: clear }, icon('trash', { size: 15 }), 'Quitar la firma')));
  } else {
    pad = ro ? h('div', { class: 'sig-empty muted' }, 'Sin firmar')
      : h('button', { type: 'button', class: 'sig-empty sig-tap', onclick: sign }, icon('pen', { size: 22 }), h('span', {}, 'Toca para firmar'));
  }
  box.append(
    h('div', { class: 'form-grid' },
      h('div', { class: 'field half' }, h('label', { class: 'label' }, f.signer === 'staff' ? 'Quién firma' : 'Nombre del cliente'), nameEl),
      h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Cargo (opcional)'), roleEl, h('datalist', { id: listId }, ROLES.map((r) => h('option', { value: r }))))),
    pad);
  if (signed && !ro) box.append(h('div', { class: 'help' }, 'Para cambiar el nombre o el cargo, quita la firma y vuelve a firmar.'));
  return box;
}
