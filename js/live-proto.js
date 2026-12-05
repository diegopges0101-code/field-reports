// v2.26 (F4): mensajes del protocolo de Supabase Realtime (Phoenix 1.0, JSON) para canales privados de «broadcast».
// Sin librería: solo lo que usa la app. Los canales van con 'realtime:' delante.
const T = (topic) => 'realtime:' + topic;
const s = (o) => JSON.stringify(o);

/** Unirse a un canal privado: lo propio no vuelve (self: false) y sin la presencia de Supabase (la app manda la suya). */
export const joinMsg = (topic, token, ref) => s({ topic: T(topic), event: 'phx_join', ref: String(ref), join_ref: String(ref), payload: {
  config: { broadcast: { self: false, ack: false }, presence: { key: '', enabled: false }, postgres_changes: [], private: true }, access_token: token } });
export const sendMsg = (topic, event, payload, joinRef, ref) =>
  s({ topic: T(topic), event: 'broadcast', ref: String(ref), join_ref: String(joinRef), payload: { type: 'broadcast', event, payload } });
/** Token nuevo sin salir del canal. */
export const tokenMsg = (topic, token, joinRef, ref) => s({ topic: T(topic), event: 'access_token', ref: String(ref), join_ref: String(joinRef), payload: { access_token: token } });
export const beatMsg = (ref) => s({ topic: 'phoenix', event: 'heartbeat', ref: String(ref), payload: {} });
export const leaveMsg = (topic, joinRef, ref) => s({ topic: T(topic), event: 'phx_leave', ref: String(ref), join_ref: String(joinRef), payload: {} });

export function parse(raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  const topic = String(m.topic || '');
  return { topic: topic.indexOf('realtime:') === 0 ? topic.slice(9) : topic, event: m.event, payload: m.payload, ref: m.ref ?? null };
}
