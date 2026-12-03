// v2.19: texto del aviso de trabajo asignado. Siempre en inglés. Puro (sin DOM ni estado): se prueba en Node.
// Las instrucciones van tal como las escribió quien asigna (texto libre: no se traducen ni se mandan a ningún servicio).

/** «2 December 2026» a partir de «2026-12-02». */
export function enDate(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return String(iso || '');
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * job: { title, modality, client, site, date, due, caseNo, number, assignees:[names], by, instructions, files:[names], link }
 * Devuelve { subject, body }.
 */
export function assignEmail(job) {
  const j = job || {};
  const one = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const title = one(j.title) || 'Job';
  const head = [`${title}${j.modality ? ` (${one(j.modality)})` : ''}`, one(j.client), one(j.site), enDate(j.date)].filter(Boolean).join(' – ');
  const subject = `${j.caseNo ? `[Case ${one(j.caseNo)}] ` : ''}New job assigned: ${head}`;
  const L = ['Hello,', '', 'You have been assigned a new job in Orbius Field Reports.', ''];
  const row = (k, v) => { if (one(v)) L.push(`${k}: ${one(v)}`); };
  row('Job', `${title}${j.modality ? ` (${one(j.modality)})` : ''}`);
  row('Client', j.client);
  row('Site', j.site);
  row('Planned date', enDate(j.date));
  row('Due date', enDate(j.due));
  row('Case', j.caseNo);
  row('Report reference', j.number);
  row('Assigned to', (j.assignees || []).map(one).filter(Boolean).join(', '));
  row('Assigned by', j.by);
  const instr = String(j.instructions || '').replace(/\r\n?/g, '\n').trim();
  if (instr) L.push('', 'INSTRUCTIONS', instr);
  const files = (j.files || []).map(one).filter(Boolean);
  if (files.length) L.push('', `ATTACHED (${files.length})`, ...files.map((f) => `• ${f}`));
  if (j.link) L.push('', 'Open the job in the app:', j.link);
  L.push('', 'Best regards,');
  if (one(j.by)) L.push(one(j.by));
  return { subject, body: L.join('\n') };
}
