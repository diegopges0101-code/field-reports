// v2.26 (F4): cambios por «hoja» para el trabajo en grupo en directo.
// Un cambio es { path, v, p }: la ruta dentro de { data, english }, el valor nuevo (undefined = se quitó) y la huella
// del valor anterior (para saber si quien lo recibe partía de lo mismo). En las listas de tarjetas (todas con id) la
// ruta usa '@' + id, así un cambio en una tarjeta no pisa las demás aunque se hayan movido.
//  - Tarjeta nueva: { path: […, '@id'], v: tarjeta, p, after: id de la tarjeta de delante (null = la primera) }.
//  - Orden cambiado: { path, order: [ids], p }.
//  - Lista simple (personas, opciones): { path, v, p, b: lista de antes }, que se junta como conjunto.
// Sin dependencias: se prueba en Node.

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isPrim = (x) => x === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof x);
const withIds = (a) => Array.isArray(a) && a.every((x) => isObj(x) && x.id != null);
const allPrim = (a) => Array.isArray(a) && a.every(isPrim);
const cardId = (x) => String(x.id);

function stable(v) {
  if (v === undefined) return 'u';
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (isObj(v)) return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
function cyrb53(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
/** Huella de un valor (igual aunque cambie el orden de las claves). */
export function hashVal(v) {
  if (v === undefined) return 'u';
  const s = stable(v);
  return s.length.toString(36) + '.' + cyrb53(s).toString(36);
}
export const pathKey = (path) => JSON.stringify(path);
const equal = (a, b) => a === b || (!isPrim(a) && !isPrim(b) && stable(a) === stable(b));

export function getAt(root, path) {
  let node = root;
  for (const seg of path) {
    if (node == null) return undefined;
    if (Array.isArray(node)) {
      if (seg[0] !== '@') return undefined;
      node = node.find((x) => isObj(x) && cardId(x) === seg.slice(1));
    } else if (isObj(node)) node = node[seg];
    else return undefined;
  }
  return node;
}

const NOCHANGE = Symbol('nochange');
/** Copia de root con el valor puesto en la ruta (undefined = quitarlo). Si la ruta no existe, root tal cual. */
export function setAt(root, path, v, after) {
  const put = (node, i) => {
    const seg = path[i];
    const last = i === path.length - 1;
    if (seg[0] === '@' && (Array.isArray(node) || node == null)) {
      const arr = node || [];
      const idx = arr.findIndex((x) => isObj(x) && cardId(x) === seg.slice(1));
      if (last) {
        if (v === undefined) return idx < 0 ? (node == null ? NOCHANGE : node) : arr.filter((_, k) => k !== idx);
        if (idx >= 0) return arr.map((x, k) => (k === idx ? v : x));
        const at = after === null ? 0 : after === undefined ? arr.length : arr.findIndex((x) => isObj(x) && cardId(x) === String(after)) + 1 || arr.length;
        return [...arr.slice(0, at), v, ...arr.slice(at)];
      }
      if (idx < 0) return NOCHANGE;
      const child = put(arr[idx], i + 1);
      return child === NOCHANGE ? NOCHANGE : arr.map((x, k) => (k === idx ? child : x));
    }
    if (node != null && !isObj(node)) return NOCHANGE;
    const base = node || {};
    if (last) {
      if (v === undefined) {
        if (!(seg in base)) return node == null ? NOCHANGE : node;
        const { [seg]: _gone, ...rest } = base;
        return rest;
      }
      return { ...base, [seg]: v };
    }
    const child = put(base[seg], i + 1);
    return child === NOCHANGE ? NOCHANGE : { ...base, [seg]: child };
  };
  const out = put(root, 0);
  return out === NOCHANGE ? root : out;
}

function diffValue(prev, next, path, out) {
  if (equal(prev, next)) return;
  if (isObj(prev) && isObj(next)) {
    for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) diffValue(prev[k], next[k], [...path, k], out);
    return;
  }
  if (withIds(prev) && withIds(next)) return diffCards(prev, next, path, out);
  if (allPrim(prev) && allPrim(next)) { out.push({ path, v: next, p: hashVal(prev), b: prev }); return; }
  out.push({ path, v: next, p: hashVal(prev) });
}

function diffCards(prev, next, path, out) {
  const P = new Map(prev.map((x) => [cardId(x), x]));
  const N = new Set(next.map(cardId));
  for (const x of prev) if (!N.has(cardId(x))) out.push({ path: [...path, '@' + cardId(x)], v: undefined, p: hashVal(x) });
  next.forEach((x, i) => {
    const id = cardId(x);
    if (P.has(id)) diffValue(P.get(id), x, [...path, '@' + id], out);
    else out.push({ path: [...path, '@' + id], v: x, p: 'u', after: i > 0 ? cardId(next[i - 1]) : null });
  });
  const common = (list, other) => list.map(cardId).filter((id) => other.has(id));
  const before = common(prev, N), now = common(next, P);
  if (before.join('\u0001') !== now.join('\u0001')) out.push({ path, order: next.map(cardId), p: hashVal(prev.map(cardId)) });
}

/** Cambios de prev a next (raíz { data, english }; path: dónde empieza). */
export function diffOps(prev, next, path = []) {
  const out = [];
  diffValue(prev, next, path, out);
  return out;
}

/** Aplica un cambio. Lo que no encaja (la tarjeta ya no está…) se deja como estaba. */
export function applyOp(root, op) {
  if (Array.isArray(op.order)) {
    const arr = getAt(root, op.path);
    if (!withIds(arr)) return root;
    const pos = new Map(op.order.map((id, i) => [String(id), i]));
    const sorted = arr.map((x, i) => [x, pos.has(cardId(x)) ? pos.get(cardId(x)) : op.order.length + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
    return setAt(root, op.path, sorted);
  }
  if (Array.isArray(op.b)) {
    const cur = getAt(root, op.path);
    if (!Array.isArray(cur) || equal(cur, op.b)) return setAt(root, op.path, op.v);
    const v = op.v || [];
    const merged = [...cur.filter((x) => !(op.b.includes(x) && !v.includes(x))), ...v.filter((x) => !op.b.includes(x) && !cur.includes(x))];
    return setAt(root, op.path, merged);
  }
  return setAt(root, op.path, op.v, op.after);
}
