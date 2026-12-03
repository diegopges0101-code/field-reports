// v2.17 (fase 5): fusión de cambios cuando dos personas editan el mismo informe.
// Fusión a tres bandas: base (lo último que este dispositivo sabe que está en el servidor), mío y suyo.
//  - Si solo cambió uno de los dos, gana ese cambio.
//  - Los objetos se fusionan clave a clave; las listas de tarjetas (con id), tarjeta a tarjeta;
//    las listas simples (ids de personas, opciones marcadas), como conjuntos.
//  - Si los dos cambiaron lo mismo de forma distinta, es un choque: se queda «prefer» ('mine' o 'theirs')
//    y se anota la ruta para preguntar.
// Sin dependencias: se prueba en Node.

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const prim = (x) => x === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof x);
export const same = (a, b) => {
  if (a === b) return true;
  if (prim(a) || prim(b)) return (a ?? '') === (b ?? '') && typeof (a ?? '') === typeof (b ?? '');
  return JSON.stringify(a) === JSON.stringify(b);
};
const withIds = (a) => Array.isArray(a) && a.every((x) => isObj(x) && x.id != null);

function mergeValue(b, m, t, path, out) {
  if (same(m, t)) return m;
  if (same(b, m)) return t; // solo cambió el otro
  if (same(b, t)) return m; // solo cambié yo
  if (isObj(m) && isObj(t)) {
    const base = isObj(b) ? b : {};
    const res = {};
    for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) {
      const v = mergeValue(base[k], m[k], t[k], [...path, k], out);
      if (v !== undefined) res[k] = v;
    }
    return res;
  }
  if (withIds(m) && withIds(t) && (b == null || withIds(b))) return mergeCards(b || [], m, t, path, out);
  if (Array.isArray(m) && Array.isArray(t) && m.every(prim) && t.every(prim) && (b == null || (Array.isArray(b) && b.every(prim)))) {
    const base = b || [];
    const added = m.filter((x) => !base.includes(x));
    const removed = base.filter((x) => !m.includes(x));
    return [...t.filter((x) => !removed.includes(x)), ...added.filter((x) => !t.includes(x))];
  }
  out.clashes.push(path);
  return out.prefer === 'theirs' ? t : m;
}

function mergeCards(b, m, t, path, out) {
  const byId = (a) => new Map(a.map((x) => [String(x.id), x]));
  const B = byId(b), M = byId(m), T = byId(t);
  const res = [];
  const take = (id) => {
    const bi = B.get(id), mi = M.get(id), ti = T.get(id);
    if (mi && ti) return mergeValue(bi, mi, ti, [...path, id], out);
    if (!bi) return mi || ti; // tarjeta nueva de uno de los dos
    // la quitó uno: se quita si el otro no la había cambiado; si la cambió, se conserva
    const kept = mi || ti;
    return same(bi, kept) ? undefined : kept;
  };
  // el orden del otro, con mis tarjetas nuevas detrás de la que tenían delante
  t.forEach((x) => { const v = take(String(x.id)); if (v !== undefined) res.push(v); });
  m.forEach((x, i) => {
    const id = String(x.id);
    if (T.has(id)) return;
    const v = take(id);
    if (v === undefined) return;
    const prev = i > 0 ? String(m[i - 1].id) : null;
    const at = prev ? res.findIndex((y) => String(y.id) === prev) : -1;
    res.splice(at + 1, 0, v);
  });
  return res;
}

/**
 * Fusiona un informe. base/mine/theirs = { data, english }.
 * Devuelve { data, english, clashes: [['data','final_notes'], …] }.
 */
export function mergeReport(base, mine, theirs, prefer = 'mine') {
  const out = { clashes: [], prefer };
  const data = mergeValue(base?.data ?? {}, mine.data ?? {}, theirs.data ?? {}, ['data'], out);
  const english = mergeValue(base?.english ?? {}, mine.english ?? {}, theirs.english ?? {}, ['english'], out);
  return { data, english, clashes: out.clashes };
}
