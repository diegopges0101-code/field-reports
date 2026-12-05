// v2.26 (F4): lo que se ve del trabajo en grupo en directo: caras de quién tiene abierto el informe, la marca
// «Ana está escribiendo aquí» en su campo y el diálogo del choque (las dos versiones y un botón para elegir).
import { h, modal } from './ui.js';

export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
const COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#db2777', '#0891b2', '#65a30d', '#dc2626'];
export const colorOf = (u) => COLORS[[...String(u || '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

/** El campo de primer nivel (dentro de root) con esa clave: el contenedor con data-key que no está dentro de otro. */
export function outerField(root, key) {
  for (const el of root.querySelectorAll('[data-key]')) {
    if (el.dataset.key !== key) continue;
    let p = el.parentElement, nested = false;
    for (; p && p !== root; p = p.parentElement) if (p.dataset && p.dataset.key) { nested = true; break; }
    if (!nested) return el;
  }
  return null;
}
/** Clave del campo de primer nivel que contiene el elemento (o null). */
export function fieldOf(root, el) {
  let k = null;
  for (let n = el; n && n !== root; n = n.parentElement) if (n.dataset && n.dataset.key) k = n.dataset.key;
  return k;
}

/** Caras en la cabecera del informe (una por persona, aunque tenga dos móviles). */
export function drawPeople(box, peers) {
  const byUser = new Map();
  for (const p of peers) if (!byUser.has(p.u)) byUser.set(p.u, p);
  box.replaceChildren(...[...byUser.values()].map((p) => h('span', { class: 'live-face', style: { background: colorOf(p.u) }, title: p.name, 'data-nt': '' }, initials(p.name))));
  box.hidden = !byUser.size;
}

/** «✎ Ana está escribiendo aquí» en el campo de cada uno. */
export function drawMarks(root, peers) {
  root.querySelectorAll('.live-mark').forEach((m) => m.remove());
  const byField = new Map();
  for (const p of peers) if (p.f) byField.set(p.f, [...(byField.get(p.f) || []), p.name]);
  for (const [key, names] of byField) {
    const el = outerField(root, key);
    if (!el) continue;
    const who = [...new Set(names)].join(', ');
    el.classList.add('live-busy');
    el.appendChild(h('div', { class: 'live-mark' }, `✎ ${who} está escribiendo aquí`));
  }
  root.querySelectorAll('.live-busy').forEach((el) => { if (!el.querySelector(':scope > .live-mark')) el.classList.remove('live-busy'); });
}

/** Un valor del informe en texto, para enseñar las dos versiones de un choque. */
export function valueText(v) {
  if (v == null || v === '') return '(vacío)';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v !== 'object') return String(v);
  if (!Array.isArray(v) && typeof v.en === 'string') return v.en || '(vacío)'; // «Revisar inglés»
  const out = [];
  const walk = (x) => {
    if (out.length > 30 || x == null || x === '') return;
    if (Array.isArray(x)) x.forEach(walk);
    else if (typeof x === 'object') Object.entries(x).forEach(([k, y]) => { if (k !== 'id' && k[0] !== '_') walk(y); });
    else out.push(String(x));
  };
  walk(v);
  const s = out.join(' · ');
  return s ? (s.length > 400 ? s.slice(0, 400) + '…' : s) : '(vacío)';
}

/** Diálogo del choque. Devuelve { promise: 'mine' | 'theirs' | null, close }. */
export function clashDialog({ label, name, mine, theirs }) {
  let done;
  const promise = new Promise((r) => { done = r; });
  const other = name || 'Otra persona';
  const box = (title, v, cls) => h('div', { class: `clash-box ${cls}` }, h('div', { class: 'sublabel' }, title), h('div', { class: 'pre', 'data-nt': '' }, valueText(v)));
  const m = modal(`${other} ha cambiado «${label}» a la vez que tú`, h('div', { class: 'stack' },
    h('p', { class: 'muted' }, 'Habéis escrito en el mismo sitio a la vez. Elige qué se queda; lo elegido lo verán todos.'),
    box('Lo tuyo', mine, 'mine'),
    box(`Lo de ${other}`, theirs, 'theirs')), [
    h('button', { class: 'btn', onclick: () => { done('theirs'); m.close(); } }, `Dejar lo de ${other}`),
    h('button', { class: 'btn primary', onclick: () => { done('mine'); m.close(); } }, 'Dejar lo mío'),
  ], { onClose: () => done(null) });
  return { promise, close: () => m.close() };
}
