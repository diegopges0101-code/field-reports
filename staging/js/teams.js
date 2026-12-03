// v2.17 (fase 5): equipos, jefe de equipo, asignación y aprobación en dos niveles.
// Las mismas reglas que el Code.gs 2.6.0. Aquí solo deciden qué se muestra: el servidor es quien da o niega el permiso.
import { state } from './store.js';
import { versionGte } from './elements.js';
import { locale } from './i18n.js';

/** Fecha para la pantalla, en el idioma de la app (los informes la ponen en inglés). */
export function uiDate(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return iso || '';
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export const TEAMS_SERVER = '2.6.0';
export const ROLE_LABEL = { admin: 'Administrador', supervisor: 'Supervisor', lead: 'Jefe de equipo', technician: 'Técnico' };

/** ¿El Code.gs ya sabe de equipos y asignaciones? */
export const teamsOnServer = () => versionGte(state.serverVersion, TEAMS_SERVER);

const isBoss = (u) => u?.role === 'admin' || u?.role === 'supervisor';
const teamOf = (id) => state.people.find((p) => p.id === id)?.team_id || '';
export const personName = (id) => state.people.find((p) => p.id === id)?.name || '';
/** «A · B · C» como textos separados: así la traducción de la pantalla traduce cada parte por su cuenta. */
export const dotParts = (parts) => parts.filter(Boolean).flatMap((p, i) => (i ? [' · ', p] : [p]));

/** Equipos activos que dirige (solo con el rol «Jefe de equipo»). */
export function ledTeams(u = state.user) {
  if (u?.role !== 'lead') return [];
  return (state.teams || []).filter((t) => t.active && t.lead_id === u.id).map((t) => t.id);
}

/** Personas de un informe: quien lo creó, los técnicos, el supervisor y los asignados. */
export function reportPeople(r) {
  const d = r.data || {};
  const ids = [r.created_by, ...(d.technicians?.ids || []), ...(d.supervisor?.ids || []), ...(r.participants || []), ...(r.assigned_to || [])].filter(Boolean);
  return [...new Set(ids)];
}

/** ¿Es jefe de alguien de este informe? */
export function leadsReport(r, u = state.user) {
  const teams = ledTeams(u);
  return !!teams.length && reportPeople(r).some((id) => teams.includes(teamOf(id)));
}

/** Admin y supervisor gestionan todo; el jefe, los trabajos de su gente. */
export const manages = (r, u = state.user) => isBoss(u) || leadsReport(r, u);
export const isMine = (r, u = state.user) => reportPeople(r).includes(u?.id);
export const canAssign = (u = state.user) => teamsOnServer() && (isBoss(u) || u?.role === 'lead');

/** A quién puede asignar: el jefe, a sí mismo y a su equipo; supervisor y admin, a cualquiera activo. */
export function assignable(u = state.user, keep = []) {
  const teams = ledTeams(u);
  return state.people.filter((p) => p.active !== false && (isBoss(u) || p.id === u.id || keep.includes(p.id) || teams.includes(p.team_id)));
}

/** ¿Tiene algún participante un jefe de equipo activo? Si no, aprueba directamente el supervisor. */
export function hasLead(r) {
  const leads = new Set(state.people.filter((p) => p.active !== false && p.role === 'lead').map((p) => p.id));
  const led = new Set((state.teams || []).filter((t) => t.active && leads.has(t.lead_id)).map((t) => t.id));
  return reportPeople(r).some((id) => led.has(teamOf(id)));
}

/** Lo que espera la aprobación de este usuario (para el contador de «Por aprobar»). */
export function awaitsMe(r, u = state.user) {
  if (r.status === 'supervisor_review') return isBoss(u);
  if (r.status !== 'ready_for_review') return false;
  return isBoss(u) ? !hasLead(r) : leadsReport(r, u);
}

/** «Mis trabajos»: asignados a mí sin empezar, con tareas mías abiertas o con correcciones pedidas. */
export function isTodo(r, u = state.user) {
  if (['issued', 'archived'].includes(r.status)) return false;
  return (r.status === 'assigned' && (r.assigned_to || []).includes(u.id)) || (r.open_tasks || []).includes(u.id)
    || (r.status === 'changes_requested' && isMine(r, u));
}

/** Tareas abiertas de una persona en un informe. */
export const myOpenTasks = (d, u = state.user) => (d?.tasks || []).filter((t) => t.to === u?.id && (!t.status || t.status === 'pending'));

/** Mismo criterio que canEdit_ del servidor. */
export function canEditReport(r, u = state.user) {
  if (['issued', 'archived'].includes(r.status)) return false;
  if (r.isNew || manages(r, u)) return true;
  return ['assigned', 'draft', 'changes_requested', 'ready_for_review'].includes(r.status);
}
