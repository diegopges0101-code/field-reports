// v2.17 (fase 5): tareas sueltas dentro de un trabajo.
// Las pone el jefe de equipo o el supervisor; cada participante las marca (hecha / no aplica) con una nota.
// Solo salen en la versión interna. El servidor 2.6.0 impide que alguien que no gestiona el trabajo las cree o las cambie.
import { richText } from './richtext.js';
import { h, uid } from './ui.js';
import { state } from './store.js';
import { manages, isMine, assignable, personName, reportPeople, teamsOnServer, dotParts, uiDate as formatDate } from './teams.js';

export const TASK_STATUS = [{ v: 'pending', es: 'Pendiente' }, { v: 'done', es: 'Hecha' }, { v: 'na', es: 'No aplica' }];
const today = () => new Date().toISOString().slice(0, 10);

/** ¿Se muestra el paso «Tareas»? Si hay tareas, o si quien lo abre puede ponerlas. */
export const showTasksStep = (r) => (r.data?.tasks || []).length > 0 || (teamsOnServer() && manages(r));

export function tasksField(ctx, rows0, ro, onChange) {
  const r = ctx.report;
  const boss = !ro && teamsOnServer() && manages(r);
  const canMark = !ro && (boss || isMine(r));
  let rows = rows0;
  const change = (nv, re) => { rows = nv; onChange(nv, re); };
  const patch = (id, p, re = false) => change(rows.map((t) => (t.id === id ? { ...t, ...p } : t)), re);
  // a quién: las personas del informe y, para el jefe, también su equipo
  const who = () => {
    const ids = new Set([...reportPeople(r), ...assignable(state.user).map((p) => p.id)]);
    return state.people.filter((p) => ids.has(p.id) && (p.active !== false || rows.some((t) => t.to === p.id)));
  };
  const card = (t, i) => {
    const mine = t.to === state.user?.id && (!t.status || t.status === 'pending');
    const seg = h('div', { class: 'seg seg-wrap' }, TASK_STATUS.map((s) => h('button', {
      type: 'button', disabled: !canMark, class: (t.status || 'pending') === s.v ? 'on' : '',
      onclick: () => patch(t.id, { status: s.v, done_at: s.v === 'pending' ? '' : today(), done_by: s.v === 'pending' ? '' : state.user.id }, true),
    }, s.es)));
    const head = h('div', { class: 'eq-head' },
      h('span', {}, `Tarea ${i + 1}`, mine ? h('span', { class: 'badge warn tiny' }, 'Tuya') : null),
      boss ? h('button', { type: 'button', class: 'btn small danger', title: 'Quitar', 'aria-label': 'Quitar tarea', onclick: () => change(rows.filter((x) => x.id !== t.id), true) }, '✕') : null);
    const fixed = (label, value) => h('div', {}, h('div', { class: 'sublabel' }, label), h('div', { class: 'ro-val' }, value || '—'));
    return h('div', { class: `card eq task-card ${mine ? 'mine' : ''}` }, head,
      h('div', { class: 'grid2 rep-grid' },
        boss
          ? [h('div', { class: 'rep-wide' }, h('div', { class: 'sublabel' }, 'Qué hay que hacer'), h('input', { value: t.title || '', placeholder: 'ej. Comprobar el LNB y anotar el nivel', oninput: (e) => patch(t.id, { title: e.target.value }) })),
            h('div', {}, h('div', { class: 'sublabel' }, 'Para'), h('select', { onchange: (e) => patch(t.id, { to: e.target.value }, true) },
              h('option', { value: '' }, '— Elegir —'), who().map((p) => h('option', { value: p.id, selected: p.id === t.to }, p.name)))),
            h('div', {}, h('div', { class: 'sublabel' }, 'Fecha límite'), h('input', { type: 'date', value: t.due || '', onchange: (e) => patch(t.id, { due: e.target.value }) })),
            h('div', { class: 'rep-wide' }, h('div', { class: 'sublabel' }, 'Detalle'), richText(h('textarea', { rows: 2, oninput: (e) => patch(t.id, { detail: e.target.value }) }, t.detail || '')))]
          : [h('div', { class: 'rep-wide' }, fixed('Qué hay que hacer', t.title)),
            fixed('Para', personName(t.to)), fixed('Fecha límite', t.due ? formatDate(t.due) : ''),
            t.detail ? h('div', { class: 'rep-wide' }, fixed('Detalle', t.detail)) : null],
        h('div', { class: 'rep-wide' }, h('div', { class: 'sublabel' }, 'Estado'), seg),
        h('div', { class: 'rep-wide' }, h('div', { class: 'sublabel' }, 'Nota al cerrarla'),
          richText(h('textarea', { rows: 2, disabled: !canMark, placeholder: 'Qué se hizo, qué se encontró…', oninput: (e) => patch(t.id, { note: e.target.value }) }, t.note || ''))),
        t.by ? h('div', { class: 'rep-wide muted tiny' }, dotParts([`Puesta por ${personName(t.by) || '—'}`, t.done_at ? `cerrada el ${formatDate(t.done_at)}${t.done_by ? ` por ${personName(t.done_by)}` : ''}` : ''])) : null));
  };
  return h('div', { class: 'stack' },
    rows0.map(card),
    rows0.length ? null : h('p', { class: 'muted small' }, 'No hay tareas.'),
    boss ? h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip add', onclick: () => change([...rows, { id: uid(), title: '', detail: '', to: '', due: '', status: 'pending', by: state.user.id, at: new Date().toISOString() }], true) }, '+ Añadir tarea')) : null);
}
