// v2.24: negrita y subrayado en los textos libres.
// Se escriben con marcas dobles: **negrita** y __subrayado__ (se pueden anidar: **__las dos__**).
// Una marca solo cuenta si abre al principio o tras un espacio/signo y cierra antes de un espacio/signo o del final,
// sin espacios por dentro en los extremos y en la misma línea: así un nº de serie como AB__12__CD no se toca.
// La misma regla está en Code.gs (traducción): si se cambia aquí, cambiarla allí.

const OPEN_BEFORE = /[\s([{"'«¡¿*_—–\-/]/;
const CLOSE_AFTER = /[\s)\]}"'».,;:!?*_—–\-/]/;

function closerAt(s, from, m) {
  for (let k = from + 1; k < s.length - 1; k++) {
    if (s[k] === '\n') return -1;
    if (s[k] === m[0] && s[k + 1] === m[1] && !/\s/.test(s[k - 1])) {
      const after = s[k + 2];
      if (after === undefined || CLOSE_AFTER.test(after)) return k;
    }
  }
  return -1;
}

/** Recorre el texto: llama a onText(trozo, estilo) con { b, u } para cada trozo, sin las marcas. */
function walk(s, st, onText) {
  let buf = '';
  const flush = () => { if (buf) { onText(buf, st); buf = ''; } };
  for (let i = 0; i < s.length;) {
    const m = s.slice(i, i + 2);
    if ((m === '**' || m === '__') && s[i + 2] !== undefined && !/\s/.test(s[i + 2]) && (i === 0 || OPEN_BEFORE.test(s[i - 1]))) {
      const j = closerAt(s, i + 2, m);
      if (j > i + 2) {
        flush();
        walk(s.slice(i + 2, j), { ...st, [m === '**' ? 'b' : 'u']: true }, onText);
        i = j + 2;
        continue;
      }
    }
    buf += s[i]; i++;
  }
  flush();
}

/** ¿Tiene alguna marca válida? */
export function hasMarks(s) {
  if (!s || (s.indexOf('**') < 0 && s.indexOf('__') < 0)) return false;
  let found = false;
  walk(String(s), {}, (t, st) => { if (st.b || st.u) found = true; });
  return found;
}

/** Trozos con su estilo: [{ text, b, u }]. Sin marcas, un solo trozo igual al texto. */
export function parseMarks(s) {
  const out = [];
  walk(String(s ?? ''), {}, (text, st) => out.push({ text, b: !!st.b, u: !!st.u }));
  return out;
}

/** Reescribe las marcas (para el texto plano). Mantiene el anidamiento y no toca lo demás. */
function rewrite(s, b, u) {
  let out = '';
  // cada trozo lleva su estilo: se abren y cierran las marcas al cambiar de estilo
  const parts = parseMarks(s);
  let prev = { b: false, u: false };
  for (const p of parts) {
    if (prev.u && !p.u) out += u;
    if (prev.b && !p.b) out += b;
    if (!prev.b && p.b) out += b;
    if (!prev.u && p.u) out += u;
    out += p.text; prev = p;
  }
  if (prev.u) out += u;
  if (prev.b) out += b;
  return out;
}

/** Correo y WhatsApp (texto plano): **x** → *x* y __x__ → _x_ (WhatsApp no tiene subrayado: sale en cursiva). */
export function plainMarks(s) { return hasMarks(s) ? rewrite(String(s), '*', '_') : s; }
/** Sin marcas (asunto, nombres de archivo…). */
export function stripMarks(s) { return hasMarks(s) ? rewrite(String(s), '', '') : s; }

/** Nodos para la pantalla (vista previa): <strong> y <u>. */
export function marksNodes(s) {
  return parseMarks(s).map((p) => {
    let n = document.createTextNode(p.text);
    if (p.u) { const e = document.createElement('u'); e.appendChild(n); n = e; }
    if (p.b) { const e = document.createElement('strong'); e.appendChild(n); n = e; }
    return n;
  });
}
