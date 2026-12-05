// v2.26 (F4): trabajo en grupo en directo en un informe abierto. Une el canal (live.js), la sesión (live-session.js)
// y el almacén (store.js); la pantalla (editor.js) dice dónde está el foco y dibuja lo que cambia.
//  - Lo que escribo sale por el canal agrupado por campo cada 400 ms; antes de subir el informe, todo lo pendiente.
//  - Lo que escriben los demás se aplica al momento, salvo en el campo donde estoy escribiendo (espera a que salga).
//  - Si los dos cambiamos lo mismo a la vez: diálogo con quién, las dos versiones y un botón para elegir. Lo elegido
//    se manda a los demás («resolved»); si los dos eligen a la vez, gana la elección más reciente en los dos móviles.
//  - Al guardar, aviso «guardado» con los cambios exactos: los demás suben su versión sin descargar el informe.
//  - Quién está: «here» al entrar y al cambiar de campo, cada 30 s si hay alguien más, y «bye» al salir.
import { api } from './api.js';
import { liveApp } from './live.js';
import { hashVal, getAt, pathKey } from './live-ops.js';
import { createSession, fieldKey } from './live-session.js';
import { state, liveHooks, applyRemote, applySaved, refreshReport, touchReport, autoMerge } from './store.js';
import { idb } from './db.js';

export const live = liveApp({ api, WS: globalThis.WebSocket, version: () => state.serverVersion, online: () => navigator.onLine });

// estados, asignaciones, informes nuevos o borrados: que las listas de los demás se pongan al día
window.addEventListener('server-change', (e) => { live.listChanged(e.detail?.id || ''); });

const SEND_EVERY = 400, HERE_EVERY = 30000, PEERS_EVERY = 15000;
const sidOf = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
const nameOf = (u) => state.people.find((p) => p.id === u)?.name || '';

/**
 * ui = { getFocusKey(), patch(ops) (aplica a la pantalla lo mismo que al móvil, en el mismo turno), applied(keys), peers(list), notice(parts),
 *        clash({ path, name, mine, theirs }) → { promise: Promise<'mine'|'theirs'|null>, close() } }
 * Devuelve { focusChanged(prev, next), close() }.
 */
export function openLiveReport(id, ui) {
  const me = state.user;
  const s = createSession({ sid: sidOf() });
  const timers = new Map();
  let ch = null, closed = false, listH = null, hereT = null, peersT = null;
  let queue = Promise.resolve();
  const held = []; // avisos «guardado» que tocan el campo donde estoy escribiendo
  const clashes = []; // { op, by, seq }
  let open = null; // { key, close }
  const run = (fn) => { queue = queue.then(fn).catch((e) => console.warn('directo:', e)); return queue; };
  const canSend = () => !!(ch && ch.write && ch.joined);
  const patch = (ops) => { if (ops && ops.length) ui.patch(ops); };
  // tras resolver un choque en directo, el aviso de conflicto que hubiera por lo mismo se junta solo (ya está decidido)
  const settle = async () => { const cur = await idb.get('reports', id); if (cur?.conflict?.data) await autoMerge(id); };

  // ---- lo mío ----
  const sendKey = (key) => {
    clearTimeout(timers.get(key)); timers.delete(key);
    const m = s.take(key);
    if (m && canSend()) ch.send('ops', { ...m, sid: s.sid, u: me.id });
  };
  const flushAll = () => { for (const k of new Set([...timers.keys(), ...s.pendingKeys()])) sendKey(k); };
  const onLocal = (e) => {
    if (e.detail?.id !== id || closed) return;
    for (const k of s.ownOps(e.detail.ops)) if (!timers.has(k)) timers.set(k, setTimeout(() => sendKey(k), SEND_EVERY));
  };
  const onSaved = (e) => {
    const d = e.detail;
    if (d?.id !== id || closed) return;
    if (canSend()) ch.send('saved', { sid: s.sid, u: me.id, from: d.from, to: d.to, ...(d.big ? { big: true } : { ops: d.ops }), status: d.status, seq: s.lastSeq() });
    if (d.isNew || d.statusChanged) live.listChanged(id);
  };
  const here = (extra = {}) => { if (canSend()) ch.send('here', { sid: s.sid, u: me.id, name: me.name || me.username || '', f: ui.getFocusKey(), ...extra }); };
  const showPeers = () => { const now = Date.now(); s.expire(now); ui.peers(s.peers(now)); };

  // ---- lo de los demás ----
  function takeOps(list) {
    return run(async () => {
      const done = [];
      const cur = await applyRemote(id, (now) => {
        const apply = [];
        for (const x of list) {
          const what = s.incoming(x.op, now, ui.getFocusKey(), x.by, x.seq);
          if (what === 'apply') { apply.push(x.op); done.push(x); } else if (what === 'clash') clashes.push(x);
        }
        return apply;
      }, patch);
      done.forEach((x) => s.applied(x.op, x.by, x.seq));
      if (cur) ui.applied([...new Set(done.map((x) => fieldKey(x.op.path)))]);
      askNext();
    });
  }
  function takeSaved(m) {
    return run(async () => {
      let changed = [];
      const kind = await applySaved(id, { ...m, by: m.u }, (ops) => { patch(ops); changed = ops; });
      if (kind !== 'ok') return;
      s.savedBy(m.u, m.seq);
      ui.applied([...new Set(changed.map((o) => fieldKey(o.path)))]);
    });
  }
  // un choque cada vez; el diálogo no para lo demás que va llegando
  async function askNext() {
    if (open || closed || !clashes.length) return;
    const c = clashes.shift();
    const key = pathKey(c.op.path);
    for (let i = clashes.length - 1; i >= 0; i--) if (pathKey(clashes[i].op.path) === key) { c.op = clashes[i].op; clashes.splice(i, 1); } // lo último suyo
    const cur = await idb.get('reports', id);
    const myVal = cur ? getAt({ data: cur.data ?? {}, english: cur.english ?? {} }, c.op.path) : undefined;
    if (hashVal(myVal) === hashVal(c.op.v)) return askNext();
    const d = ui.clash({ path: c.op.path, name: nameOf(c.by), mine: myVal, theirs: c.op.v });
    open = { key, close: d.close };
    const choice = await d.promise;
    open = null;
    if (choice === 'mine' || choice === 'theirs') {
      const v = choice === 'mine' ? myVal : c.op.v;
      await run(async () => {
        const res = s.resolve(c.op.path, v, Date.now());
        s.decide(c.op.path, hashVal(choice === 'mine' ? c.op.v : myVal));
        if (canSend()) ch.send('resolved', { ...res, u: me.id });
        if (choice === 'theirs' && (await applyRemote(id, [{ path: c.op.path, v }], patch))) ui.applied([fieldKey(c.op.path)]);
        await touchReport(id); // que el servidor tenga lo elegido
        await settle();
      });
    }
    askNext();
  }
  function theirChoice(p) {
    return run(async () => {
      if (s.theirResolution(p) !== 'apply') return;
      const key = pathKey(p.path);
      for (let i = clashes.length - 1; i >= 0; i--) if (pathKey(clashes[i].op.path) === key) clashes.splice(i, 1);
      if (open && open.key === key) { open.close(); }
      const cur = await applyRemote(id, (now) => {
        const mine = getAt(now, p.path);
        if (hashVal(mine) === hashVal(p.v)) return [];
        s.decide(p.path, hashVal(mine));
        return [{ path: p.path, v: p.v }];
      }, patch);
      if (cur) {
        ui.applied([fieldKey(p.path)]);
        ui.notice({ name: nameOf(p.u), path: p.path });
      }
      await settle();
    });
  }

  function onMsg(event, p) {
    if (closed || !p || p.sid === s.sid) return;
    if (event === 'ops') {
      if (!p.big && Array.isArray(p.ops)) takeOps(p.ops.map((op) => ({ op, by: p.u, seq: p.seq }))); // lo grande llega con «guardado»
    } else if (event === 'saved') {
      const f = ui.getFocusKey();
      if (f && !p.big && (p.ops || []).some((o) => fieldKey(o.path) === f)) held.push(p);
      else takeSaved(p);
    } else if (event === 'resolved') {
      if (Array.isArray(p.path)) theirChoice(p);
    } else if (event === 'here') {
      s.here(p, Date.now()); showPeers();
      if (p.hello) here();
    } else if (event === 'bye') { s.bye(p.sid); showPeers(); }
  }

  liveHooks.beforeSave = async (rid) => { if (rid === id) flushAll(); };
  liveHooks.hints = (rid) => (rid === id ? s.hints() : null);
  liveHooks.keep = (rid, by, seq) => (rid === id ? s.keepAfter(by, seq) : []);
  window.addEventListener('report-local-ops', onLocal);
  window.addEventListener('report-saved', onSaved);

  (async () => {
    const h = await live.openReport(id, {
      onMsg,
      onState: (st) => { if (st === 'joined') here({ hello: true }); },
      resync: () => { refreshReport(id).catch(() => {}); },
    });
    if (closed) { h && h.leave(); return; }
    ch = h;
    if (!ch) return;
    listH = await live.openList((p) => { if (p && p.id === id && !closed) refreshReport(id).catch(() => {}); });
    hereT = setInterval(() => { if (s.peers(Date.now()).length) here(); }, HERE_EVERY);
    peersT = setInterval(showPeers, PEERS_EVERY);
  })();

  return {
    /** El foco pasó de un campo a otro: aviso a los demás y lo que esperaba por el campo que dejo. */
    focusChanged(prev, next) {
      here();
      if (!prev || prev === next) return;
      const waiting = s.flush(prev);
      if (waiting.length) takeOps(waiting);
      for (const m of held.splice(0, held.length)) takeSaved(m);
    },
    close() {
      if (closed) return;
      flushAll();
      if (canSend()) ch.send('bye', { sid: s.sid });
      closed = true;
      if (open) open.close();
      for (const t of timers.values()) clearTimeout(t);
      clearInterval(hereT); clearInterval(peersT);
      window.removeEventListener('report-local-ops', onLocal);
      window.removeEventListener('report-saved', onSaved);
      liveHooks.beforeSave = async () => {}; liveHooks.hints = () => null; liveHooks.keep = () => [];
      if (ch) ch.leave();
      if (listH) listH.leave();
    },
  };
}
