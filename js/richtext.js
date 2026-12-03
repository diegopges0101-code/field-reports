// v2.24: botones de negrita y subrayado para los textos libres (y Ctrl/⌘+B, Ctrl/⌘+U).
// El texto sigue siendo texto: se marca con **negrita** y __subrayado__ (ver marks.js), y debajo se ve cómo quedará.
import { h } from './ui.js';
import { hasMarks, marksNodes } from './marks.js';

/** Pone o quita la marca "m" alrededor de lo seleccionado (línea a línea). Devuelve el texto y la selección nuevos. */
export function toggleMark(value, a, b, m) {
  // sin selección: la palabra donde está el cursor
  if (a === b) {
    const left = value.slice(0, a).match(/[^\s*_]*$/)[0].length, right = value.slice(a).match(/^[^\s*_]*/)[0].length;
    if (left + right) {
      a -= left; b += right;
      // sin los signos de los extremos: «(cable).» → cable
      while (a < b && /[(\[{"'«¡¿]/.test(value[a])) a++;
      while (b > a && /[.,;:!?)\]}"'»]/.test(value[b - 1])) b--;
    }
    if (a === b) return { value: value.slice(0, a) + m + m + value.slice(a), a: a + 2, b: a + 2 };
  }
  // fuera los espacios de los extremos (una marca no puede tenerlos por dentro)
  while (a < b && /\s/.test(value[a])) a++;
  while (b > a && /\s/.test(value[b - 1])) b--;
  if (a === b) return { value, a, b };
  // ya marcada justo por fuera, o la selección incluye las marcas: se quita
  if (value.slice(a - 2, a) === m && value.slice(b, b + 2) === m) return { value: value.slice(0, a - 2) + value.slice(a, b) + value.slice(b + 2), a: a - 2, b: b - 2 };
  const sel = value.slice(a, b);
  if (sel.length > 4 && sel.startsWith(m) && sel.endsWith(m) && !sel.includes('\n')) return { value: value.slice(0, a) + sel.slice(2, -2) + value.slice(b), a, b: b - 4 };
  // se marca cada línea por separado (una marca no pasa de una línea a otra)
  const lines = sel.split('\n').map((ln) => { const t = ln.trim(); return t ? ln.replace(t, m + t + m) : ln; });
  const out = lines.join('\n');
  return { value: value.slice(0, a) + out + value.slice(b), a: lines.length > 1 ? a : a + 2, b: lines.length > 1 ? a + out.length : a + out.length - 2 };
}

/**
 * Envuelve un textarea: barra con «B» y «U» (se ve al escribir en él) y vista previa cuando hay marcas.
 * "content" es lo que contiene al textarea (p. ej. el bloque con el micrófono); por defecto, el propio textarea.
 */
export function richText(ta, content = ta) {
  const prev = h('div', { class: 'rt-prev', hidden: true });
  const refresh = () => {
    const show = hasMarks(ta.value);
    prev.hidden = !show;
    if (show) prev.replaceChildren(h('span', { class: 'rt-prev-label' }, 'Así se verá:'), ' ', h('span', { 'data-nt': '' }, marksNodes(ta.value))); // data-nt: el texto del técnico no se traduce en pantalla
  };
  const apply = (m) => {
    if (ta.disabled) return;
    const r = toggleMark(ta.value, ta.selectionStart, ta.selectionEnd, m);
    if (r.value === ta.value && r.a === ta.selectionStart) return;
    ta.value = r.value;
    ta.focus();
    ta.setSelectionRange(r.a, r.b);
    ta.dispatchEvent(new Event('input', { bubbles: true })); // guarda como si se hubiera escrito
  };
  // pointerdown sin foco: el textarea no pierde la selección al pulsar el botón
  const btn = (m, label, title, cls) => h('button', { type: 'button', class: `rt-btn ${cls}`, title, 'aria-label': title, tabindex: -1,
    onpointerdown: (e) => e.preventDefault(), onmousedown: (e) => e.preventDefault(), onclick: () => apply(m) }, label);
  const bar = ta.disabled ? null : h('div', { class: 'rt-bar' }, btn('**', 'B', 'Negrita', 'rt-b'), btn('__', 'U', 'Subrayado', 'rt-u'));
  ta.addEventListener('input', refresh);
  ta.addEventListener('change', refresh);
  ta.addEventListener('blur', refresh); // por si el texto cambió sin «input» (dictado, asistente)
  ta.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const k = e.key.toLowerCase();
    if (k === 'b' || k === 'u') { e.preventDefault(); apply(k === 'b' ? '**' : '__'); }
  });
  refresh();
  return h('div', { class: 'rt' }, bar, content, prev);
}
