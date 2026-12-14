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
const trimmed = (t) => String(t ?? '').trim();
/** Textos escritos a mano del día, con su ruta de traducción («Revisar inglés»): lo de cada persona, lo general, incidencias y nota. */
export function mailTexts(entry) {
  const id = entry?.id;
  return [...Object.entries(entry?.work ?? {}).map(([k, t]) => ({ path: `log.${id}.work.${k}`, text: trimmed(t) })),
    ...['desc', 'issues', 'internal'].map((k) => ({ path: `log.${id}.${k}`, text: trimmed(entry?.[k]) }))].filter((x) => x.text);
}
const direct = (report) => (report?.data?.input_lang ?? 'es') === 'en'; // escrito directamente en inglés
// Traducción válida: la de este mismo texto (no de uno anterior), que no falló y no está vacía
const validEn = (report, path, t) => { const e = report?.english?.[path]; return e && e.src === t && e.status !== 'failed' && trimmed(e.en) ? trimmed(e.en) : ''; };
const enOf = (report, path, text) => { const t = trimmed(text); return !t || direct(report) ? t : validEn(report, path, t) || t; };
/** v2.34.1: textos del día que aún no tienen traducción al inglés válida (ninguno si el informe se escribe en inglés). */
export function untranslated(report, entry) {
  if (direct(report)) return [];
  return mailTexts(entry).filter(({ path, text }) => !validEn(report, path, text));
}
const enDate = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return y && m && d ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
};
/**
 * Correo de un día del diario, siempre en inglés (v2.34.1): títulos, fecha y tipo de jornada; lo escrito a mano, con su
 * traducción de «Revisar inglés» si la hay y está al día (si no, tal cual). persons = [{ key, name }] (logPeople).
 */
export function dailyMail({ report, entry, persons = [] }) {
  const d = report?.data ?? {};
  const site = [d.site_code, d.site_name].map(trimmed).filter(Boolean).join(' – ');
  const num = trimmed(report?.number), cs = trimmed(d.ns_case);
  const dateText = enDate(entry?.date) || 'No date';
  const kind = LOG_KIND.find((k) => k.v === entry?.kind)?.v || 'Service';
  const subject = (cs ? `[Case ${cs}] ` : '') + lines([`Work log ${dateText}`, site, num]).join(' – ');
  const nameOf = (k) => persons.find((p) => p.key === k)?.name || (String(k).startsWith('x:') ? String(k).slice(2) : k);
  const keys = [...persons.map((p) => p.key), ...Object.keys(entry?.hours ?? {}).filter((k) => !persons.some((p) => p.key === k))];
  const hrs = keys.map((k) => [k, hoursOf(entry?.hours?.[k])]).filter(([, n]) => n != null && n > 0);
  const total = hrs.reduce((a, [, n]) => a + n, 0);
  const wkeys = [...keys, ...Object.keys(entry?.work ?? {}).filter((k) => !keys.includes(k))];
  const works = wkeys.map((k) => [k, enOf(report, `log.${entry?.id}.work.${k}`, entry?.work?.[k])]).filter(([, t]) => t);
  const txt = (k) => enOf(report, `log.${entry?.id}.${k}`, entry?.[k]);
  const blocks = [
    lines([lines(['Work log', dateText, site]).join(' – '),
      num ? `Report ${num}${cs ? ` · Case ${cs}` : ''}` : cs ? `Case ${cs}` : '',
      `Day type: ${kind}`]),
    hrs.length ? ['Hours', ...hrs.map(([k, n]) => `${nameOf(k)}: ${fmtHours(n)} h`), `Total: ${fmtHours(total)} h`] : [],
    works.length ? ['What each person did', ...works.map(([k, t]) => `${nameOf(k)}: ${t}`)] : [],
    lines([txt('desc') ? `General: ${txt('desc')}` : '', txt('issues') ? `Issues: ${txt('issues')}` : '', txt('internal') ? `Internal note: ${txt('internal')}` : '']),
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

// v2.34.1: varias direcciones de correo, separadas por coma, punto y coma, espacio o salto de línea; sin repetir
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
export function emailList(s) {
  const out = [], seen = new Set();
  for (const m of String(s ?? '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)) if (!seen.has(m.toLowerCase())) { seen.add(m.toLowerCase()); out.push(m); }
  return out;
}
/** La primera dirección mal escrita (o undefined). */
export const badEmail = (list) => list.find((m) => !EMAIL_RE.test(m));

/** v2.34.2: «Para» del correo del día: los correos de equipo y el del Case de NetSuite del informe (si está bien escrito), sin repetir. */
export function dailyRecipients(report, people = [], config = {}) {
  const ns = emailList(report?.data?.ns_email).filter((m) => !badEmail([m]));
  return emailList([teamEmails(report, people, config), ...ns].join(',')).join(', ');
}
