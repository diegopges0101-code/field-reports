// v2.27 (chat): nombres de las conversaciones y mezcla de mensajes. Sin imports: se prueba en Node.
//  Conversaciones: general · t:<equipo> · sup · p:<idMenor>:<idMayor> (las mismas reglas que el servidor, core/chat.ts).
const okId = (id) => !!id && String(id).indexOf(':') < 0;

export function privateConv(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!okId(a) || !okId(b) || a === b) throw new Error('Persona no válida');
  return 'p:' + (a < b ? a + ':' + b : b + ':' + a);
}

const nameOf = (people, id) => (people || []).find((p) => p.id === id)?.name || 'Persona';

/** Título de una conversación de chatList (en la vista del admin, las privadas ajenas llevan a y b). */
export function convTitle(c, people, teams) {
  if (c.kind === 'general') return 'General';
  if (c.kind === 'sup') return 'Supervisión y jefes';
  if (c.kind === 'team') return (teams || []).find((t) => t.id === c.team)?.name || 'Equipo';
  if (c.other) return nameOf(people, c.other);
  return `${nameOf(people, c.a)} y ${nameOf(people, c.b)}`;
}

/** Junta mensajes sin repetir (por id) y los ordena por hora; si empatan, por id. */
export function mergeMessages(list, incoming) {
  const byId = new Map();
  for (const m of [...(list || []), ...(incoming || [])]) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) => String(x.at).localeCompare(String(y.at)) || String(x.id).localeCompare(String(y.id)));
}
