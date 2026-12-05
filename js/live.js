// v2.26 (F4): conexión a Supabase Realtime para el trabajo en grupo en directo.
//  - liveSocket: un WebSocket con sus canales. Latido cada 25 s (sin respuesta en 10 s = cortado), reconexión a
//    1, 2, 5, 10 y 30 s y vuelta a entrar a los canales.
//  - liveApp: lo que usa la app. Pide los tokens a la API («live»), los renueva 10 min antes de que caduquen y, si un
//    canal se cierra (token caducado…), pide otro y vuelve a entrar; al volver a entrar, el informe se pone al día.
//    Con un servidor sin «live» (Apps Script, Edge < 2.14.0) no hace nada: la app funciona como siempre.
import { joinMsg, sendMsg, tokenMsg, beatMsg, leaveMsg, parse } from './live-proto.js';

const BACKOFF = [1000, 2000, 5000, 10000, 30000];
const BEAT = 25000, BEAT_WAIT = 10000;
const RENEW_BEFORE = 10 * 60 * 1000;
const defaultTimers = () => ({ now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (id) => clearTimeout(id) });

export function liveSocket({ url, key, WS, timers = defaultTimers() }) {
  const channels = new Map();
  let ws = null, n = 0, attempt = 0, closed = false;
  let beatTimer = null, waitTimer = null, pendingBeat = null, retryTimer = null;
  const ref = () => String(++n);
  const isOpen = () => ws && ws.readyState === 1;
  const put = (msg) => { if (isOpen()) { ws.send(msg); return true; } return false; };

  function schedBeat() {
    timers.clearTimeout(beatTimer);
    beatTimer = timers.setTimeout(() => {
      if (!isOpen()) return;
      pendingBeat = ref();
      ws.send(beatMsg(pendingBeat));
      waitTimer = timers.setTimeout(() => { if (pendingBeat) { pendingBeat = null; ws && ws.close(); } }, BEAT_WAIT);
    }, BEAT);
  }
  function sendJoin(ch) {
    ch.joinRef = ref();
    ch.joined = false;
    put(joinMsg(ch.topic, ch.token, ch.joinRef));
  }
  function connect() {
    if (closed || ws) return;
    const me = new WS(url + '?apikey=' + encodeURIComponent(key) + '&vsn=1.0.0');
    ws = me;
    me.onopen = () => { if (ws !== me) return; attempt = 0; schedBeat(); for (const ch of channels.values()) sendJoin(ch); };
    me.onmessage = (e) => { if (ws === me) onMessage(parse(e.data)); };
    me.onerror = () => { try { me.close(); } catch { /* */ } };
    me.onclose = () => {
      if (ws !== me) return;
      ws = null; pendingBeat = null;
      timers.clearTimeout(beatTimer); timers.clearTimeout(waitTimer);
      for (const ch of channels.values()) if (ch.joined) { ch.joined = false; ch.onState('closed', 'socket'); }
      if (closed || !channels.size) return;
      retryTimer = timers.setTimeout(connect, BACKOFF[Math.min(attempt++, BACKOFF.length - 1)]);
    };
  }
  function onMessage(m) {
    if (!m) return;
    if (m.topic === 'phoenix') {
      if (m.event === 'phx_reply' && m.ref === pendingBeat) { pendingBeat = null; timers.clearTimeout(waitTimer); schedBeat(); }
      return;
    }
    const ch = channels.get(m.topic);
    if (!ch) return;
    if (m.event === 'phx_reply' && m.ref === ch.joinRef) {
      const ok = m.payload && m.payload.status === 'ok';
      ch.joined = ok;
      if (ok) ch.onState('joined');
      else ch.onState('denied', (m.payload && m.payload.response && m.payload.response.reason) || 'error');
    } else if (m.event === 'broadcast' && m.payload) {
      ch.onMsg(m.payload.event, m.payload.payload);
    } else if (m.event === 'system' && m.payload && m.payload.status === 'error') {
      ch.reason = m.payload.message || 'error';
    } else if (m.event === 'phx_close' || m.event === 'phx_error') {
      const was = ch.joined;
      ch.joined = false;
      if (was) ch.onState('closed', ch.reason || m.event);
      ch.reason = '';
    }
  }

  return {
    join(topic, token, onMsg, onState = () => {}) {
      const ch = { topic, token, onMsg, onState, joinRef: '', joined: false, reason: '' };
      channels.set(topic, ch);
      if (isOpen()) sendJoin(ch); else connect();
      return {
        get joined() { return ch.joined; },
        send: (event, payload) => (ch.joined ? put(sendMsg(topic, event, payload, ch.joinRef, ref())) : false),
        setToken(t) { ch.token = t; if (ch.joined) put(tokenMsg(topic, t, ch.joinRef, ref())); },
        rejoin() { if (channels.get(topic) === ch) { if (isOpen()) sendJoin(ch); else connect(); } },
        leave() {
          if (channels.get(topic) !== ch) return;
          if (ch.joined) put(leaveMsg(topic, ch.joinRef, ref()));
          channels.delete(topic);
        },
      };
    },
    close() {
      closed = true;
      timers.clearTimeout(retryTimer); timers.clearTimeout(beatTimer); timers.clearTimeout(waitTimer);
      if (ws) { const w = ws; ws = null; try { w.close(); } catch { /* */ } }
    },
  };
}

function versionGte(v, min) {
  const a = String(v || '').split('.').map(Number), b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; }
  return true;
}
const noLive = (e) => e && (e.code === 'nolive' || /Acción desconocida/i.test(String(e.message || '')));

/**
 * api(action, params): la de js/api.js. version(): la del servidor. online(): ¿hay conexión?
 * openReport(id, { onMsg, onState, resync }) y openList(onChanged) → { send, leave, write } o null.
 */
export function liveApp({ api, WS, timers = defaultTimers(), version, online = () => true }) {
  let disabled = false, sock = null, list = null;
  const listeners = new Set();
  const available = () => !disabled && !!WS && versionGte(version(), '2.14.0') && online();

  async function fetchToken(id) {
    try { return await api('live', id ? { id } : {}); } catch (e) { if (noLive(e)) disabled = true; throw e; }
  }
  /** Un canal con su token: renovación antes de caducar y vuelta a entrar si se cierra. */
  function channel(data, pick, id, onMsg, h) {
    const first = pick(data);
    sock = sock || liveSocket({ url: data.url, key: data.key, WS, timers });
    let renewT = null, retryT = null, tries = 0, joinedOnce = false, gone = false;
    const renew = (exp) => {
      timers.clearTimeout(renewT);
      renewT = timers.setTimeout(async () => {
        try { const d = await fetchToken(id); ch.setToken(pick(d).token); renew(d.exp); } catch { renew(Math.floor(timers.now() / 1000) + 11 * 60); }
      }, Math.max(60000, exp * 1000 - timers.now() - RENEW_BEFORE));
    };
    const again = () => {
      timers.clearTimeout(retryT);
      retryT = timers.setTimeout(async () => {
        if (gone) return;
        try { const d = await fetchToken(id); ch.setToken(pick(d).token); renew(d.exp); ch.rejoin(); } catch (e) {
          if (disabled || /permiso/i.test(String(e && e.message))) { h.onState && h.onState('off'); return; }
          again();
        }
      }, BACKOFF[Math.min(tries++, BACKOFF.length - 1)]);
    };
    const ch = sock.join(first.topic, first.token, onMsg, (st, why) => {
      if (st === 'joined') { tries = 0; if (joinedOnce && h.resync) h.resync(); joinedOnce = true; }
      if ((st === 'closed' && why !== 'socket') || st === 'denied') again();
      if (h.onState) h.onState(st, why);
    });
    renew(data.exp);
    return {
      get joined() { return ch.joined; },
      write: first.write !== false,
      send: (event, payload) => ch.send(event, payload),
      leave() { gone = true; timers.clearTimeout(renewT); timers.clearTimeout(retryT); ch.leave(); },
    };
  }

  return {
    available,
    async openReport(id, h = {}) {
      if (!available()) return null;
      let data;
      try { data = await fetchToken(id); } catch { return null; }
      if (!data || !data.report) return null;
      return channel(data, (d) => d.report, id, (ev, p) => h.onMsg && h.onMsg(ev, p), h);
    },
    async openList(onChanged) {
      if (onChanged) listeners.add(onChanged);
      const handle = (l) => (l ? { send: (ev, p) => l.send(ev, p), leave: () => listeners.delete(onChanged) } : null);
      if (list) return handle(await list);
      if (!available()) { listeners.delete(onChanged); return null; }
      list = (async () => {
        let data;
        try { data = await fetchToken(''); } catch { list = null; return null; }
        return channel(data, (d) => d.list, '', (ev, p) => { if (ev === 'changed') for (const f of listeners) f(p); }, {});
      })();
      const l = await list;
      if (!l) listeners.delete(onChanged);
      return handle(l);
    },
    /** Avisar a las listas de los demás (estado, asignación, informe nuevo o borrado). */
    async listChanged(id) { const l = await this.openList(); return !!(l && l.send('changed', { id })); },
  };
}
