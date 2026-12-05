// v2.27: filtro «Persona». A quién puede elegir cada uno (el servidor lo vuelve a comprobar) y, en Estadísticas, los
// trabajos del periodo de una persona. Sin imports: se prueba en Node.
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es') || String(a.id).localeCompare(String(b.id));

/** Admin y supervisor: todos los activos. Jefe: él y los activos de los equipos activos que dirige. Técnico: nadie. */
export function personOptions(user, people, teams) {
  if (!user) return [];
  const active = (people || []).filter((p) => p.active);
  let list = [];
  if (user.role === 'admin' || user.role === 'supervisor') list = active;
  else if (user.role === 'lead') {
    const led = (teams || []).filter((t) => t.active && t.lead_id === user.id).map((t) => t.id);
    list = active.filter((p) => p.id === user.id || (p.team_id && led.includes(p.team_id)));
  }
  return list.map((p) => ({ id: p.id, name: p.name })).sort(byName);
}

/** Los trabajos del periodo en los que trabajó esa persona (sin persona: todos). */
export const historyOf = (history, personId) => (personId ? (history || []).filter((r) => (r.workers || []).includes(personId)) : history || []);
