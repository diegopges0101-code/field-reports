// v2.18 (fase 6): estadísticas. Las cuentas las hace el servidor (Code.gs 2.7.0) con el alcance de cada rol:
// el técnico ve lo suyo; el jefe, su equipo; el supervisor y el administrador, todo (o un equipo).
// «Terminados» = enviados a revisión o emitidos, la primera vez. «Aprobados» = dados por buenos. Horas = las del diario, por su fecha.
import { h, toast, downloadBlob } from '../ui.js';
import { icon } from '../svg.js';
import { api } from '../api.js';
import { kv } from '../db.js';
import { state } from '../store.js';
import { versionGte } from '../elements.js';
import { JOB_TYPES, MODALITIES, OPT } from '../templates.js';
import { locale } from '../i18n.js';
import { personName, uiDate } from '../teams.js';
import { historyOf } from '../person-filter.js';
import { STATUS_LABEL } from './list.js';

export const STATS_SERVER = '2.7.0';
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtH = (n) => String(Math.round((n || 0) * 10) / 10).replace('.', locale().startsWith('en') ? '.' : ',');

/** Periodos rápidos, en la fecha local del dispositivo. */
function period(key) {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  switch (key) {
    case 'last_month': return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
    case 'last_3': return [ymd(new Date(y, m - 2, 1)), ymd(now)];
    case 'year': return [`${y}-01-01`, ymd(now)];
    case 'last_year': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    default: return [ymd(new Date(y, m, 1)), ymd(now)];
  }
}
const PERIODS = [['month', 'Este mes'], ['last_month', 'Mes pasado'], ['last_3', 'Últimos 3 meses'], ['year', 'Este año'], ['last_year', 'Año pasado'], ['custom', 'Personalizado']];
const typeName = (j, m) => (j === 'survey' ? 'Survey' : `${JOB_TYPES[j]?.es || 'Instalación'}${m ? ` · ${MODALITIES[m] || m}` : ''}`);
const RESULT_LABEL = Object.fromEntries([...OPT.finalStatus, ...OPT.feasibility].map((o) => [o.v, o.es]));
// v2.18: pantalla ligera: periodo, tipo de trabajo y (supervisor/admin) equipo
const f = { period: 'month', from: '', to: '', job_type: '', team_id: '' };

export async function statsView(page) {
  let personF = '', lastS = null; // v2.27: tocar a alguien en «Por persona» deja solo sus trabajos del periodo
  const box = h('div', { class: 'stack stats' });
  page.append(h('div', { class: 'ad-head' }, h('div', { class: 'grow' }, h('h2', {}, 'Estadísticas'), h('p', { class: 'muted', id: 'st-scope' }, ''))), box);
  if (!versionGte(state.serverVersion, STATS_SERVER)) {
    box.appendChild(h('div', { class: 'warn' }, 'Para ver las estadísticas hay que actualizar el servidor (Code.gs) a la versión 2.7.0. Mira el LEEME de esta versión.'));
    return;
  }
  const boss = ['admin', 'supervisor'].includes(state.user.role);
  if (!f.from) [f.from, f.to] = period('month');
  // v2.19: «Estadísticas del equipo» desde Equipos de trabajo abre aquí con ese equipo elegido
  try { const t = sessionStorage.getItem('fr_stats_team'); if (t) { sessionStorage.removeItem('fr_stats_team'); if (boss) f.team_id = t; } } catch { /* */ }

  const sel = (key, opts, onchange) => h('select', { onchange: (e) => { f[key] = e.target.value; onchange?.(); load(); } }, opts.map(([v, l]) => h('option', { value: v, selected: f[key] === v }, l)));
  const fromIn = h('input', { type: 'date', value: f.from, onchange: (e) => { f.from = e.target.value; f.period = 'custom'; drawFilters(); load(); } });
  const toIn = h('input', { type: 'date', value: f.to, onchange: (e) => { f.to = e.target.value; f.period = 'custom'; drawFilters(); load(); } });
  const teamSel = h('span', {});
  const filters = h('div', { class: 'filters stats-filters' });
  const drawFilters = () => filters.replaceChildren(...[
    sel('period', PERIODS, () => { if (f.period !== 'custom') { [f.from, f.to] = period(f.period); fromIn.value = f.from; toIn.value = f.to; } }),
    fromIn, toIn,
    sel('job_type', [['', 'Todos los trabajos'], ['installation', 'Instalación'], ['maintenance', 'Mantenimiento'], ['decommission', 'Desinstalación'], ['survey', 'Survey']]),
    teamSel,
  ]);
  drawFilters();
  const body = h('div', { class: 'stack' }, h('div', { class: 'skel', style: { height: '120px' } }));
  box.append(filters, body);

  let seq = 0, tries = 0;
  async function load() {
    const my = ++seq;
    const params = { from: f.from, to: f.to, job_type: f.job_type, team_id: boss ? f.team_id : '' };
    const key = 'stats:' + JSON.stringify(params);
    const cached = await kv.get(key);
    if (cached) draw(cached, true);
    try {
      const res = await api('stats', params, { timeout: 90000 });
      if (my !== seq) return;
      await kv.set(key, res);
      draw(res, false);
      // informes antiguos aún sin preparar: se piden más tandas solas
      if (res.pending > 0 && tries++ < 20) setTimeout(() => { if (my === seq) load(); }, 800); else if (!res.pending) tries = 0;
    } catch (e) {
      if (my !== seq) return;
      if (cached) body.prepend(h('div', { class: 'warn' }, e.code === 'offline' ? 'Sin conexión: son las cifras de la última vez.' : e.message));
      else body.replaceChildren(h('div', { class: 'error' }, e.code === 'offline' ? 'Las estadísticas necesitan conexión.' : e.message));
    }
  }

  function draw(s, stale) {
    lastS = s; if (personF && !(s.byPerson || []).some((p) => p.id === personF)) personF = '';
    const scopeEl = document.getElementById('st-scope');
    const teamNames = (s.teams || []).map((t) => t.name).join(', ');
    if (scopeEl) scopeEl.textContent = s.scope === 'me' ? 'Tus trabajos' : s.scope === 'team' ? `Tu equipo de trabajo: ${teamNames}` : 'Toda la empresa';
    if (boss) teamSel.replaceChildren(sel('team_id', [['', 'Todos los equipos de trabajo'], ...(s.teams || []).map((t) => [t.id, t.name])]));
    const tile = (n, label, sub, onclick) => h(onclick ? 'button' : 'div', { class: `card stat-tile ${onclick ? 'click' : ''}`, onclick, type: onclick ? 'button' : undefined },
      h('div', { class: 'stat-n' }, String(n)), h('div', { class: 'stat-l' }, label), sub ? h('div', { class: 'muted tiny' }, sub) : null);
    const awaitTile = s.scope !== 'me' || s.awaiting ? tile(s.awaiting, 'Esperando tu aprobación', 'Ahora, sin filtro de fechas', s.awaiting ? () => { sessionStorage.setItem('fr_list_view', 'approve'); location.hash = '#/'; } : null) : null;
    const parts = [
      s.pending > 0 ? h('div', { class: 'info-box' }, `Preparando los datos de ${s.pending} informe(s) antiguo(s)… Las cifras se completan solas.`) : null,
      stale ? h('div', { class: 'muted tiny' }, 'Actualizando…') : null,
      h('div', { class: 'stat-tiles' },
        tile(s.totals.finished, 'Terminados', 'Enviados a revisión o emitidos'),
        tile(s.totals.approved, 'Aprobados', 'Dados por buenos'),
        tile(fmtH(s.totals.hours), 'Horas', 'Del diario, por su fecha'),
        awaitTile),
      resultsCard(s),
      trendCard(s),
      s.byTeam.length > 1 || (s.scope === 'all' && s.byTeam.length) ? peopleCard('Por equipo de trabajo',
        s.byTeam.map((t) => ({ name: t.id ? t.name : 'Sin equipo de trabajo', nt: !!t.id, finished: t.finished, approved: t.approved, hours: t.hours }))) : null,
      s.byPerson.length ? peopleCard('Por persona', s.byPerson.map((p) => ({ id: p.id, name: p.name, nt: true,
        sub: (s.teams || []).find((t) => t.id === p.team_id)?.name || (state.teams || []).find((t) => t.id === p.team_id)?.name || '',
        finished: p.finished, approved: p.approved, hours: p.hours })), (id) => { personF = personF === id ? '' : id; draw(lastS); }) : null,
      historyCard(s),
      h('div', { class: 'row wrap' }, h('button', { class: 'btn small', onclick: () => exportCsv(s) }, icon('download', { size: 16 }), 'Descargar CSV')),
      h('p', { class: 'muted tiny' }, 'Un trabajo cuenta para cada técnico y para el equipo de cada uno; en el total, una sola vez. Los equipos son los de ahora.'),
    ];
    body.replaceChildren(...parts.filter(Boolean));
  }

  function resultsCard(s) {
    const row = (res, n, max) => h('div', { class: 'res-row' }, h('span', { class: 'res-l' }, res ? RESULT_LABEL[res] || res : 'Sin dato'),
      h('span', { class: 'res-bar' }, h('span', { style: { width: `${max ? Math.max(2, (n / max) * 100) : 0}%` } })), h('span', { class: 'res-n' }, String(n)));
    const block = (title, map, order) => {
      const keys = [...order.filter((k) => map[k]), ...Object.keys(map).filter((k) => !order.includes(k))];
      if (!keys.length) return null;
      const max = Math.max(...keys.map((k) => map[k]));
      return h('div', {}, h('div', { class: 'sublabel' }, title), keys.map((k) => row(k, map[k], max)));
    };
    const w = block('Instalación, mantenimiento y desinstalación (estado final)', s.results.work, OPT.finalStatus.map((o) => o.v));
    const sv = block('Survey (viabilidad)', s.results.survey, OPT.feasibility.map((o) => o.v));
    if (!w && !sv) return null;
    return h('div', { class: 'card' }, h('h4', {}, 'Resultado de los terminados'), w, sv);
  }

  // v2.18.1: por meses, una fila por mes con las cifras escritas al lado de cada barra (sin tener que pasar el dedo por encima).
  // Del mes más reciente al más antiguo, desde el primer mes con algo. Mismo color para lo mismo en toda la pantalla.
  function trendCard(s) {
    const all = s.months || [];
    const first = all.findIndex((m) => m.finished || m.approved || m.hours);
    if (first < 0) return null;
    const months = all.slice(first).reverse();
    const max = Math.max(1, ...months.map((m) => Math.max(m.finished, m.approved)));
    const monthName = (m) => { const t = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }); return t.charAt(0).toUpperCase() + t.slice(1); };
    const bar = (n, cls, one, many) => h('div', { class: 'mbar' },
      h('span', { class: 'mbar-track' }, h('span', { class: `mbar-fill ${cls}`, style: { width: n ? `${Math.max(3, (n / max) * 100)}%` : '0' } })),
      h('span', { class: `mbar-n ${n ? '' : 'zero'}` }, n === 1 ? one : many.replace('{0}', String(n))));
    return h('div', { class: 'card viz' },
      h('h4', {}, 'Por meses'),
      h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw s1' }), 'Terminados'), h('span', {}, h('i', { class: 'sw s2' }), 'Aprobados')),
      h('div', { class: 'mrows' }, months.map((m) => h('div', { class: 'mrow' },
        h('div', { class: 'mrow-head' }, h('strong', {}, monthName(m.month)), m.hours ? h('span', { class: 'muted small' }, `${fmtH(m.hours)} h`) : null),
        bar(m.finished, 's1', '1 terminado', '{0} terminados'),
        bar(m.approved, 's2', '1 aprobado', '{0} aprobados')))));
  }

  // v2.18.1: personas y equipos como filas (nombre arriba, cifras debajo): caben en el móvil sin partir nombres
  function peopleCard(title, rows, onPick) {
    const num = (n, one, many) => h('span', { class: 'pnum' }, h('b', {}, String(n)), ' ', n === 1 ? one : many);
    return h('div', { class: 'card' }, h('h4', {}, title), onPick ? h('p', { class: 'muted tiny' }, 'Toca a una persona para ver solo sus trabajos.') : null,
      h('div', { class: 'prows' }, rows.map((r) => h('div', { class: `prow${onPick ? ' pick' : ''}${onPick && r.id === personF ? ' on' : ''}`, onclick: onPick ? () => onPick(r.id) : null },
      h('div', { class: 'prow-name' }, h('strong', { 'data-nt': r.nt ? '' : null }, r.name), r.sub ? h('span', { class: 'muted small', 'data-nt': '' }, r.sub) : null),
      h('div', { class: 'prow-nums' },
        num(r.finished, 'terminado', 'terminados'), num(r.approved, 'aprobado', 'aprobados'),
        h('span', { class: 'pnum' }, h('b', {}, fmtH(r.hours)), ' h'))))));
  }

  function historyCard(s) {
    const who = personF ? (s.byPerson || []).find((p) => p.id === personF)?.name || '' : '';
    const title = s.scope === 'me' ? 'Tus trabajos del periodo' : 'Trabajos del periodo';
    const head = h('div', { class: 'row between' }, h('h4', {}, title, who ? [' · ', h('span', { 'data-nt': '' }, who)] : null),
      who ? h('button', { class: 'btn small', onclick: () => { personF = ''; draw(lastS); } }, 'Ver todos') : null);
    const rows = historyOf(s.history, personF);
    if (!rows.length) return h('div', { class: 'card' }, head, h('p', { class: 'muted' }, 'Ningún trabajo terminado ni aprobado en este periodo.'));
    return h('div', { class: 'card' }, head,
      !who && s.history_total > s.history.length ? h('p', { class: 'muted small' }, `Se muestran ${s.history.length} de ${s.history_total}.`) : null,
      h('div', { class: 'list' }, rows.map((r) => h('a', { class: 'list-row hist-row', href: `#/r/${r.id}` },
        h('div', { class: 'grow' },
          h('div', { class: 'row between hist-top' }, h('strong', { 'data-nt': r.site ? '' : null }, r.site || '(sin sitio)'), h('span', { class: `badge st-${r.status}` }, STATUS_LABEL[r.status] || r.status)),
          h('div', { class: 'muted small' }, [typeName(r.job_type || (r.type === 'survey' ? 'survey' : 'installation'), r.modality), r.number, r.client].filter(Boolean).join(' · ')),
          h('div', { class: 'small' }, [r.finished_at ? `Terminado: ${uiDate(r.finished_at)}` : '', r.approved_at ? `Aprobado: ${uiDate(r.approved_at)}` : '',
            r.result ? `Resultado: ${RESULT_LABEL[r.result] || r.result}` : ''].filter(Boolean).join(' · ')),
          s.scope !== 'me' && r.workers?.length ? h('div', { class: 'muted tiny', 'data-nt': '' }, r.workers.map(personName).filter(Boolean).join(', ')) : null)))));
  }

  function exportCsv(s) {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Periodo', s.from, s.to].map(q).join(';'), '', ['Persona', 'Equipo', 'Terminados', 'Aprobados', 'Horas'].map(q).join(';'),
      ...(s.scope === 'me' ? [[state.user.name, '', s.totals.finished, s.totals.approved, s.totals.hours]] : s.byPerson.map((p) => [p.name, (s.teams || []).find((t) => t.id === p.team_id)?.name || '', p.finished, p.approved, p.hours])).map((r) => r.map(q).join(';')),
      '', ['Referencia', 'Sitio', 'Cliente', 'Tipo', 'Estado', 'Resultado', 'Terminado', 'Aprobado', 'Técnicos'].map(q).join(';'),
      ...s.history.map((r) => [r.number, r.site, r.client, typeName(r.job_type || (r.type === 'survey' ? 'survey' : 'installation'), r.modality), STATUS_LABEL[r.status] || r.status, RESULT_LABEL[r.result] || r.result, r.finished_at, r.approved_at, (r.workers || []).map(personName).join(', ')].map(q).join(';'))];
    downloadBlob(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `stats_${s.from}_${s.to}.csv`);
    toast('CSV descargado');
  }

  load();
}
