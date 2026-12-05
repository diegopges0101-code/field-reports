// v2.26 (F4): estado de la sesión en directo de un informe abierto. Puro (sin navegador): se prueba en Node.
//  - Lo mío: rutas que he cambiado (touched) y huellas de los valores que he mandado (eco: si otro los guarda, no es
//    un choque). Lo que escribo se junta por campo hasta que se manda (take).
//  - Lo de los demás: rutas cuyo valor me llegó de otro (remote), con quién y su número de orden, y lo que espera
//    porque estoy escribiendo en ese campo (pending).
//  - Quién está: lo que cada uno manda con «here» (sesión, persona, nombre y campo).
import { hashVal, pathKey, getAt } from './live-ops.js';
import { classify, overlaps } from './live-rules.js';

const MAX_MSG = 32 * 1024;
const ECHO_PER_PATH = 20;
const PEER_TTL = 75000;
const BARRIER_TTL = 60000;
const later = (a, b) => a.ts > b.ts || (a.ts === b.ts && String(a.sid) > String(b.sid));

/** Campo (contenedor .field con data-key) al que pertenece una ruta. */
export const fieldKey = (path) => (path[0] === 'english' ? 'english:' + path[1] : String(path[1]).replace(/_other$/, ''));
const inside = (p, outer) => p.length >= outer.length && overlaps(p, outer);

export function createSession({ sid }) {
  const echo = new Map(), touched = new Map(), remote = new Map(), decided = new Map();
  const pending = new Map(), outbox = new Map(), peers = new Map();
  const resolved = new Map(), barrier = new Map(); // choques resueltos: lo elegido y hasta cuándo esperar a que el otro lo tenga
  let seq = 0;
  const settle = (res) => {
    const k = pathKey(res.path);
    resolved.set(k, res);
    barrier.set(k, { path: res.path, h: hashVal(res.v), until: res.ts + BARRIER_TTL });
    for (const [tk, p] of touched) if (overlaps(p, res.path)) touched.delete(tk);
  };

  return {
    sid,
    /** Mis cambios (de saveLocal). Devuelve los campos con algo por mandar. */
    ownOps(ops) {
      const keys = new Set();
      for (const op of ops) {
        const k = pathKey(op.path);
        const set = echo.get(k) || new Set();
        set.add(hashVal(op.v));
        if (set.size > ECHO_PER_PATH) set.delete(set.values().next().value);
        echo.set(k, set);
        touched.set(k, op.path);
        for (const [rk, e] of remote) if (overlaps(e.path, op.path)) remote.delete(rk);
        const f = fieldKey(op.path);
        const box = outbox.get(f) || [];
        const last = box[box.length - 1];
        // varios cambios seguidos en la misma ruta (escribiendo): uno, desde el valor de partida hasta el último
        if (last && pathKey(last.path) === k && !Array.isArray(op.order) === !Array.isArray(last.order) && !op.after) {
          box[box.length - 1] = { ...last, v: op.v, ...(op.order ? { order: op.order } : {}) };
          if (last.after !== undefined && op.v !== undefined) box[box.length - 1].after = last.after;
        } else box.push(op);
        outbox.set(f, box);
        keys.add(f);
      }
      return [...keys];
    },
    /** Lo pendiente de un campo, listo para mandar: { ops, seq } o { big, key, seq }. */
    take(key) {
      const box = outbox.get(key);
      if (!box || !box.length) return null;
      outbox.delete(key);
      seq++;
      if (JSON.stringify(box).length > MAX_MSG) return { big: true, key, seq };
      return { ops: box, seq };
    },
    pendingKeys: () => [...outbox.keys()],
    lastSeq: () => seq,
    touchedAt: (path) => [...touched.values()].some((p) => overlaps(p, path)),
    /** Un cambio de otro: 'defer' (estoy en ese campo), 'same', 'apply' o 'clash'. */
    incoming(op, local, focusKey, by, s) {
      if (focusKey && fieldKey(op.path) === focusKey) {
        const list = pending.get(focusKey) || [];
        list.push({ op, by, seq: s });
        pending.set(focusKey, list);
        return 'defer';
      }
      // tras un choque resuelto: lo que el otro mandó antes de saberlo no pisa lo elegido
      for (const [k, b] of barrier) {
        if (!overlaps(b.path, op.path)) continue;
        const cur = hashVal(getAt(local, op.path));
        if (cur === op.p) { barrier.delete(k); break; }
        if (cur === hashVal(op.v)) return 'same';
        return 'stale';
      }
      return classify(op, local, (p) => this.touchedAt(p));
    },
    /** Lo que esperaba por un campo (al salir de él). */
    flush(key) { const l = pending.get(key) || []; pending.delete(key); return l; },
    deferredKeys: () => [...pending.keys()],
    /** Se aplicó un cambio de otro: ese valor ya no es mío. */
    applied(op, by, s) {
      if (Array.isArray(op.order)) return;
      for (const [k, p] of touched) if (inside(p, op.path)) touched.delete(k);
      if (Array.isArray(op.b) && this.touchedAt(op.path)) return; // lista juntada con lo mío: sigue siendo en parte mía
      for (const [k, e] of remote) if (inside(e.path, op.path)) remote.delete(k);
      remote.set(pathKey(op.path), { path: op.path, by, seq: s, v: op.v });
    },
    /** Tras el guardado de «by» (hasta su número s): lo suyo hasta ahí ya está en el servidor. */
    savedBy(by, s) { for (const [k, e] of remote) if (e.by === by && e.seq <= s) remote.delete(k); },
    /** Lo de «by» más nuevo que su guardado: se sigue viendo después de juntar. */
    keepAfter: (by, s) => [...remote.values()].filter((e) => e.by === by && e.seq > s).map((e) => ({ path: e.path, v: e.v })),
    decide(path, theirHash) { decided.set(pathKey(path), theirHash); },
    /** Elijo en un choque: lo que se manda a los demás. */
    resolve(path, v, ts) { const res = { path, v, ts, sid }; settle(res); return res; },
    /** Lo que eligió otro: 'apply' o 'ignore' (si yo elegí después; la misma regla en los dos móviles). */
    theirResolution(res) {
      const mine = resolved.get(pathKey(res.path));
      if (mine && later(mine, res)) return 'ignore';
      settle(res);
      return 'apply';
    },
    expire(now) { for (const [k, b] of barrier) if (now > b.until) barrier.delete(k); },
    hints: () => ({ remote: [...remote.values()].map((e) => e.path), echo, decided }),
    // quién está
    here(msg, now) { if (msg && msg.sid && msg.sid !== sid) peers.set(msg.sid, { sid: msg.sid, u: msg.u, name: msg.name || '', f: msg.f || null, seen: now }); },
    bye(s) { peers.delete(s); },
    peers(now) {
      for (const [k, p] of peers) if (now - p.seen > PEER_TTL) peers.delete(k);
      return [...peers.values()].sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}
