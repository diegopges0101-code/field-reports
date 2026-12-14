// =====================================================================
//  Diario del trabajo (v2.13): un registro por día con las horas de cada
//  persona. Se escribe una vez para todo el equipo y es SOLO INTERNO
//  (sale en la versión interna del PDF y del correo, nunca en la del cliente).
//
//  Entrada: { id, date: 'YYYY-MM-DD', kind: 'Service'|'Travel'|'Standby',
//             hours: { [clave persona]: número }, desc, issues, internal }
//  Clave persona: el id del usuario, o 'x:Nombre' para personas externas.
// =====================================================================

const o = (v, es) => ({ v, es });
/** Tipo de jornada: el valor (inglés) sale en el informe; «es» es lo que ve el técnico. */
export const LOG_KIND = [o('Service', 'Servicio'), o('Travel', 'Viaje'), o('Standby', 'Espera')];

export const MAX_DAY_HOURS = 24;

/** Número de horas válido (o null). Acepta coma decimal. */
export function hoursOf(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** "8", "7.5", "0.25": sin ceros de más. */
export const fmtHours = (n) => String(Math.round(n * 100) / 100);

/**
 * Personas del diario: los técnicos del informe (en su orden) y cualquiera que ya tenga horas apuntadas.
 * people = [{ id, name }] (directorio). Devuelve [{ key, name }].
 */
export function logPeople(d, people = []) {
  const out = [];
  const seen = new Set();
  const nameOf = (key) => (key.startsWith('x:') ? key.slice(2) : people.find((p) => p.id === key)?.name || people.find((p) => p.id === key)?.full_name || key);
  const add = (key) => { if (key && !seen.has(key)) { seen.add(key); out.push({ key, name: nameOf(key) }); } };
  (d?.technicians?.ids ?? []).forEach(add);
  String(d?.technicians?.other ?? '').split(',').map((s) => s.trim()).filter(Boolean).forEach((n) => add(`x:${n}`));
  (d?.log ?? []).forEach((e) => Object.keys(e.hours ?? {}).forEach((k) => { if (hoursOf(e.hours[k]) != null) add(k); }));
  return out;
}

/** Entradas ordenadas por fecha (las que no tienen fecha, al final, en su orden). */
export function sortedLog(log = []) {
  return log.map((e, i) => ({ e, i })).sort((a, b) => {
    const da = a.e.date || '9999', db = b.e.date || '9999';
    return da === db ? a.i - b.i : da < db ? -1 : 1;
  }).map((x) => x.e);
}

/** ¿La entrada tiene algo escrito? (las vacías no salen en el informe) */
export const entryHasContent = (e) => !!(e && (e.date || (e.desc ?? '').trim() || (e.issues ?? '').trim() || (e.internal ?? '').trim()
  || Object.values(e.hours ?? {}).some((h) => hoursOf(h) != null) || Object.values(e.work ?? {}).some((t) => String(t ?? '').trim())));

/**
 * Totales: { total, byPerson: { key: { total, byKind: { Service: n… } } }, byKind: { Service: n… } }
 */
export function logTotals(log = []) {
  const out = { total: 0, byPerson: {}, byKind: {} };
  for (const e of log) {
    const kind = e.kind || 'Service';
    for (const [k, v] of Object.entries(e.hours ?? {})) {
      const n = hoursOf(v);
      if (n == null || n === 0) continue;
      out.total += n;
      if (!out.byPerson[k]) out.byPerson[k] = { total: 0, byKind: {} };
      const p = out.byPerson[k];
      p.total += n;
      p.byKind[kind] = (p.byKind[kind] ?? 0) + n;
      out.byKind[kind] = (out.byKind[kind] ?? 0) + n;
    }
  }
  return out;
}

/**
 * Avisos para revisar (no bloquean nada):
 *  - un día en que alguien tiene horas y otra persona del trabajo no (pasó en el caso NCL Jewel, 29 y 30 sep);
 *  - más de 24 h de una persona en un mismo día;
 *  - horas sin fecha.
 * Devuelve [{ type: 'gap'|'over'|'nodate', date, key }].
 */
export function logWarnings(log = [], keys = []) {
  const out = [];
  const byDate = new Map();
  for (const e of log) {
    const withHours = Object.entries(e.hours ?? {}).filter(([, v]) => (hoursOf(v) ?? 0) > 0);
    if (!withHours.length) continue;
    if (!e.date) { out.push({ type: 'nodate', date: '', key: '' }); continue; }
    const day = byDate.get(e.date) ?? new Map();
    withHours.forEach(([k, v]) => day.set(k, (day.get(k) ?? 0) + hoursOf(v)));
    byDate.set(e.date, day);
  }
  for (const [date, day] of [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    keys.forEach((k) => { if (!day.has(k)) out.push({ type: 'gap', date, key: k }); });
    day.forEach((n, k) => { if (n > MAX_DAY_HOURS) out.push({ type: 'over', date, key: k }); });
  }
  return out;
}

/** Fecha del siguiente día a apuntar: el día después del último, o la fecha del informe, o hoy. */
export function nextLogDate(d, today = new Date().toISOString().slice(0, 10)) {
  const dates = (d?.log ?? []).map((e) => e.date).filter(Boolean).sort();
  if (!dates.length) return d?.date || today;
  const [y, m, dd] = dates[dates.length - 1].split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------
// v2.19: autor de cada apunte. { by: id de usuario, at: ISO } se pone al crearlo y no cambia.
// Solo el autor lo cambia o lo borra (y el jefe de equipo, el supervisor o el admin del trabajo).
// Los apuntes sin autor (anteriores a v2.19) son generales: cualquiera que pueda editar el informe.
// La misma regla la aplica el servidor (Code.gs 2.9.0, checkLog_).
// ---------------------------------------------------------------------
export const entryEditable = (e, userId, boss = false) => !e?.by || boss || String(e.by) === String(userId || '');

/** Nombre del autor (o '' si el apunte es general). */
export function entryAuthor(e, people = [], gone = 'Usuario dado de baja') {
  if (!e?.by) return '';
  const p = people.find((x) => x.id === e.by);
  return p?.name || p?.full_name || gone;
}

/** Iniciales para la marca del autor: «Pablo Ruiz» → «PR». */
export function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '?';
  return ((w[0][0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}

// ---------------------------------------------------------------------
// v2.34: «Qué hizo <persona>» en cada día (e.work = { clave de persona: texto }; e.desc es lo general).
// Cada persona escribe la suya aunque el día lo creara otro (servidor ≥ 2.16.0, checkLog); el autor y el jefe, todas.
// ---------------------------------------------------------------------
export const DAILY_SERVER = '2.16.0';

/** Casillas del día: una por persona y la general; con una sola persona, solo la suya (y la general si ya tenía texto). */
export function dayParts(e, persons = []) {
  const general = { key: '', general: true };
  if (!persons.length) return [general];
  const own = persons.map((p) => ({ key: p.key, name: p.name }));
  if (persons.length === 1) return String(e?.desc ?? '').trim() ? [...own, general] : own;
  return [...own, general];
}

/** ¿Puede esta persona escribir esa casilla? (key '' = la general) */
export function partEditable(e, key, userId, boss = false, serverOk = false) {
  if (entryEditable(e, userId, boss)) return true;
  return !!key && serverOk && String(key) === String(userId || '');
}

const lines = (arr) => arr.filter(Boolean);
/**
 * Correo de un día del diario. Los títulos pasan por tr (idioma de la app de quien envía); los textos van tal cual.
 * persons = [{ key, name }] (logPeople); dateText y kindText ya en el idioma de la app.
 */
export function dailyMail({ report, entry, persons = [], tr = (s) => s, dateText = '', kindText = '' }) {
  const d = report?.data ?? {};
  const site = [d.site_code, d.site_name].map((x) => String(x ?? '').trim()).filter(Boolean).join(' – ');
  const num = String(report?.number ?? '').trim(), cs = String(d.ns_case ?? '').trim();
  const subject = (cs ? `[Case ${cs}] ` : '') + lines([`${tr('Diario')} ${dateText}`.trim(), site, num]).join(' – ');
  const nameOf = (k) => persons.find((p) => p.key === k)?.name || (String(k).startsWith('x:') ? String(k).slice(2) : k);
  const keys = [...persons.map((p) => p.key), ...Object.keys(entry?.hours ?? {}).filter((k) => !persons.some((p) => p.key === k))];
  const hrs = keys.map((k) => [k, hoursOf(entry?.hours?.[k])]).filter(([, n]) => n != null && n > 0);
  const total = hrs.reduce((a, [, n]) => a + n, 0);
  const works = keys.map((k) => [k, String(entry?.work?.[k] ?? '').trim()]).filter(([, t]) => t);
  const txt = (k) => String(entry?.[k] ?? '').trim();
  const blocks = [
    lines([lines([tr('Diario'), dateText, site]).join(' – '),
      num ? `${tr('Informe')} ${num}${cs ? ` · Case ${cs}` : ''}` : cs ? `Case ${cs}` : '',
      kindText ? `${tr('Jornada')}: ${kindText}` : '']),
    hrs.length ? [tr('Horas'), ...hrs.map(([k, n]) => `${nameOf(k)}: ${fmtHours(n)} h`), `${tr('Total')}: ${fmtHours(total)} h`] : [],
    works.length ? [tr('Qué hizo cada uno'), ...works.map(([k, t]) => `${nameOf(k)}: ${t}`)] : [],
    lines([txt('desc') ? `${tr('General')}: ${txt('desc')}` : '', txt('issues') ? `${tr('Incidencias')}: ${txt('issues')}` : '', txt('internal') ? `${tr('Nota interna')}: ${txt('internal')}` : '']),
  ];
  return { subject, body: blocks.filter((b) => b.length).map((b) => b.join('\n')).join('\n\n') };
}

/** Correos de equipo (config.team_emails) de los equipos de las personas del informe, sin repetir: «a@x.com, b@y.com». */
export function teamEmails(report, people = [], config = {}) {
  let map = {};
  try { const v = JSON.parse(config?.team_emails || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) map = v; } catch { map = {}; }
  const d = report?.data ?? {};
  const ids = (x) => (Array.isArray(x) ? x : String(x ?? '').split(',')).map((s) => String(s).trim()).filter(Boolean);
  const who = [...ids(report?.created_by), ...ids(d.technicians?.ids), ...ids(d.supervisor?.ids), ...ids(report?.participants), ...ids(report?.assigned_to)];
  const out = [], seen = new Set();
  for (const id of who) {
    const team = people.find((p) => p.id === id)?.team_id;
    for (const m of ids(team ? map[team] : '')) if (!seen.has(m.toLowerCase())) { seen.add(m.toLowerCase()); out.push(m); }
  }
  return out.join(', ');
}
