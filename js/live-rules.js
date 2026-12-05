// v2.26 (F4): reglas para juntar en directo los cambios de los demás con los míos.
//  - classify: qué hacer con un cambio que llega por el canal.
//  - prepareMerge: antes de la fusión a tres bandas de siempre (mergeReport), quita los falsos choques del directo:
//    valores que me llegaron de otros (no son míos), ecos de lo mío que otro guardó, y lo que ya decidí en un choque.
//  - savedMerge: con el aviso «guardado» de otro, calcula la versión del servidor sin descargarla y la junta con la mía.
// Sin dependencias del navegador: se prueba en Node.
import { hashVal, pathKey, getAt, setAt, applyOp } from './live-ops.js';
import { mergeReport } from './merge.js';

/** ¿Una ruta está dentro de la otra (o es la misma)? */
export function overlaps(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * 'same': ya lo tengo igual. 'apply': se aplica (partía de lo que tengo, o yo no lo he tocado e iba atrasado).
 * 'clash': yo lo he cambiado y él partía de otro valor: los dos a la vez en lo mismo.
 */
export function classify(op, local, touched) {
  if (Array.isArray(op.b) || Array.isArray(op.order)) return 'apply';
  const cur = getAt(local, op.path);
  if (hashVal(cur) === hashVal(op.v)) return 'same';
  if (hashVal(cur) === op.p) return 'apply';
  return touched(op.path) ? 'clash' : 'apply';
}

const keyPath = (k) => JSON.parse(k);

/** hints = { remote: [path], echo: Map(pathKey → Set(hash)), decided: Map(pathKey → hash) } */
export function prepareMerge(mine, theirs, hints = {}) {
  let m = mine, t = theirs;
  for (const path of hints.remote || []) m = setAt(m, path, getAt(t, path));
  for (const [k, hashes] of hints.echo || []) {
    const path = keyPath(k);
    const tv = getAt(t, path), mv = getAt(m, path);
    if (hashVal(tv) !== hashVal(mv) && hashes.has(hashVal(tv))) t = setAt(t, path, mv);
  }
  for (const [k, h] of hints.decided || []) {
    const path = keyPath(k);
    if (hashVal(getAt(t, path)) === h) t = setAt(t, path, getAt(m, path));
  }
  return { mine: m, theirs: t };
}

/**
 * Aviso «guardado» de otro: msg = { by, from, to, ops | big, status, seq }.
 * Si mi versión es la de antes de su guardado, el servidor tiene ahora mi base con sus cambios: se junta como la
 * fusión de hoy y no hace falta descargar. hints.keep = [{ path, v }]: lo suyo más nuevo que ese guardado, que se sigue viendo.
 */
export function savedMerge(cur, msg, hints = {}) {
  if (!cur || !cur.base || msg.big || !Array.isArray(msg.ops) || Number(cur.version) !== Number(msg.from)) return { kind: 'refresh' };
  const base = { data: cur.base.data ?? {}, english: cur.base.english ?? {} };
  const theirs = msg.ops.reduce(applyOp, base);
  const p = prepareMerge({ data: cur.data ?? {}, english: cur.english ?? {} }, theirs, hints);
  const res = mergeReport(base, p.mine, p.theirs);
  const status = msg.status || cur.status;
  if (res.clashes.length) {
    return { kind: 'clash', conflict: { version: msg.to, updated_by: msg.by, data: theirs.data, english: theirs.english, status, clashes: res.clashes } };
  }
  let shown = { data: res.data, english: res.english };
  for (const k of hints.keep || []) shown = setAt(shown, k.path, k.v);
  return { kind: 'ok', data: shown.data, english: shown.english, base: theirs, version: msg.to, status };
}

export { pathKey };
