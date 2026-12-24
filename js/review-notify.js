// v2.36: aviso por correo al enviar un informe a revisión. Reglas puras (sin pantalla ni estado): se prueban en Node.
// El correo lo manda el servidor (2.17.0): siempre a los jefes de equipo; aquí se decide qué supervisores se ofrecen y cuáles salen marcados.
export const REVIEW_MAIL_SERVER = '2.17.0';

const active = (p) => p.active !== false;
const byName = (a, b) => String(a.name).localeCompare(String(b.name));

/**
 * ids: personas del informe; people, teams: los de la empresa; me: quien lo envía (a sí mismo no se avisa);
 * reportBosses: supervisores puestos en el informe. Devuelve { leads, bosses, checked:Set } — leads va fijo; bosses, con casilla.
 */
export function reviewContacts(ids, { people = [], teams = [], me = '', reportBosses = [] } = {}) {
  const mine = new Set(ids.map((id) => people.find((p) => p.id === id)?.team_id).filter(Boolean));
  const led = new Set(teams.filter((t) => t.active && mine.has(t.id)).map((t) => t.lead_id));
  const others = people.filter((p) => active(p) && p.id !== me);
  const leads = others.filter((p) => p.role === 'lead' && led.has(p.id)).sort(byName);
  const sups = others.filter((p) => p.role === 'supervisor');
  const own = (p) => reportBosses.includes(p.id);
  // los del informe, primero; sin ningún supervisor en la empresa, los administradores
  const bosses = (sups.length ? sups : others.filter((p) => p.role === 'admin')).sort((a, b) => own(b) - own(a) || byName(a, b));
  const onReport = bosses.filter(own);
  const checked = new Set(leads.length ? [] : (onReport.length ? onReport : bosses).map((p) => p.id));
  return { leads, bosses, checked };
}

/** Frases para la pantalla con lo que respondió el servidor en «notified» (vacío si no hay nada que contar). */
export function notifiedLines(n) {
  const out = [];
  if (!n) return out;
  if (n.sent?.length) out.push(`Se ha avisado por correo a: ${n.sent.join(', ')}`);
  if (n.missing?.length) out.push(`Sin correo en la app, no se le ha avisado: ${n.missing.join(', ')}`, 'El administrador puede añadir el correo en «Usuarios».');
  if (n.error) out.push('El informe está en revisión, pero el correo no se pudo enviar.', n.error, 'Avisa tú al jefe de equipo.');
  return out;
}
