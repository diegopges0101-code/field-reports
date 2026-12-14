// v2.18: «Equipos de trabajo» con organigrama, para todos.
//  - Todos ven cómo está organizada la empresa: administración, supervisión general, cada equipo con su jefe y sus técnicos.
//  - El jefe de equipo gestiona el suyo: añade técnicos que aún no tienen equipo y quita a los suyos.
//  - El supervisor general y el administrador gestionan todos los equipos (crear, nombre, jefe, activar, borrar, mover personas).
//  - Solo el administrador nombra o quita supervisores generales.
// El servidor (Code.gs 2.8.0) comprueba cada permiso; aquí solo se decide qué botones se ven.
import { h, toast, confirmBox, confirmDelete } from '../ui.js';
import { icon } from '../svg.js';
import { api } from '../api.js';
import { state, bootstrap } from '../store.js';
import { versionGte } from '../elements.js';
import { ROLE_LABEL, ledTeams, teamsOnServer } from '../teams.js';
import { can, grantable } from '../perms.js';
import { showPassword } from './admin.js';
import { DAILY_SERVER, emailList } from '../worklog.js';

export const TEAM_ADMIN_SERVER = '2.8.0';

export async function teamsView(page) {
  const box = h('div', { class: 'stack org' });
  page.append(h('div', { class: 'ad-head' }, h('div', { class: 'grow' }, h('h2', {}, 'Equipos de trabajo'),
    h('p', { class: 'muted' }, 'Cómo está organizada la empresa: quién supervisa, qué equipos hay, quién es el jefe de cada uno y quién está en cada equipo.'))), box);
  if (!teamsOnServer()) { box.appendChild(h('div', { class: 'warn' }, 'Para usar equipos hay que actualizar el servidor (Code.gs). Mira el LEEME de esta versión.')); return; }
  const me = state.user;
  // v2.19: según los permisos que manda el servidor (js/perms.js)
  const admin = grantable().includes('supervisor');          // nombra o quita supervisores generales
  const boss = can('teams.manage');                          // gestiona todos los equipos
  const canManage = versionGte(state.serverVersion, TEAM_ADMIN_SERVER);
  try { await bootstrap(); } catch { /* sin conexión: lo guardado */ }

  const run = async (fn, msg) => {
    try { await fn(); await bootstrap().catch(() => {}); if (msg) toast(msg); } catch (e) { toast(e.message); }
    draw();
  };
  const moveTo = (id, team_id, msg) => run(() => api('setUserTeam', { id, team_id }), msg);
  const active = () => state.people.filter((p) => p.active !== false);
  // v2.34: correo de cada equipo (config.team_emails = { idEquipo: 'a@x.com, b@y.com' }); sale en «Para» del correo del día
  const teamMails = () => { try { const v = JSON.parse(state.config?.team_emails || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
  const mailOk = versionGte(state.serverVersion, DAILY_SERVER);
  const nameChip = (p, extra) => h('span', { class: `org-chip ${p.id === me.id ? 'me' : ''}` }, h('span', { 'data-nt': '' }, p.name), p.id === me.id ? h('span', { class: 'badge tiny' }, 'Tú') : null, extra || null);

  function draw() {
    const people = active();
    const teams = (state.teams || []).slice();
    const led = ledTeams(me);
    const myTeam = people.find((p) => p.id === me.id)?.team_id;
    // primero mi equipo (o los que dirijo)
    teams.sort((a, b) => Number(led.includes(b.id) || b.id === myTeam) - Number(led.includes(a.id) || a.id === myTeam) || Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
    const admins = people.filter((p) => p.role === 'admin');
    const sups = people.filter((p) => p.role === 'supervisor');
    const noTeam = people.filter((p) => !p.team_id && ['technician', 'lead'].includes(p.role));

    // --- cabecera del organigrama ---
    const supCard = h('div', { class: 'card org-box' }, h('div', { class: 'org-title' }, 'Supervisión general'),
      h('div', { class: 'org-chips' }, sups.length ? sups.map((p) => nameChip(p, admin && canManage && p.id !== me.id
        ? h('button', { class: 'chip-x', title: 'Quitar como supervisor general', 'aria-label': 'Quitar como supervisor general', onclick: async () => {
          if (await confirmBox(`¿Quitar a ${p.name} como supervisor general? Pasará a ser técnico.`, 'Quitar')) run(() => api('updateUser', { id: p.id, patch: { role: 'technician' } }), 'Guardado');
        } }, '✕') : null)) : h('span', { class: 'muted small' }, 'Nadie todavía')),
      h('div', { class: 'muted tiny mt' }, 'Ve todos los equipos, aprueba lo que le pasan los jefes y lo de quien no tiene jefe.'),
      admin && canManage ? h('select', { class: 'mt', onchange: async (e) => {
        const p = people.find((x) => x.id === e.target.value); e.target.value = '';
        if (p && await confirmBox(`¿Nombrar a ${p.name} supervisor general? Verá y podrá aprobar los trabajos de todos los equipos.`, 'Nombrar')) run(() => api('updateUser', { id: p.id, patch: { role: 'supervisor' } }), `${p.name} es ahora supervisor general`);
      } }, h('option', { value: '' }, '+ Nombrar supervisor general…'), people.filter((p) => !['admin', 'supervisor'].includes(p.role)).map((p) => h('option', { value: p.id, 'data-nt': '' }, p.name))) : null);
    const top = h('div', { class: 'org-top' },
      h('div', { class: 'card org-box' }, h('div', { class: 'org-title' }, 'Administración'), h('div', { class: 'org-chips' }, admins.map((p) => nameChip(p))),
        h('div', { class: 'muted tiny mt' }, 'Usuarios, catálogo, empresa y supervisores.')),
      supCard);

    // --- equipos ---
    const teamCard = (t) => {
      const members = people.filter((p) => p.team_id === t.id);
      const lead = people.find((p) => p.id === t.lead_id);
      const mine = led.includes(t.id);
      const edit = canManage && t.active && (boss || mine);
      // a quién se puede añadir: el jefe, técnicos sin equipo; supervisor y admin, cualquiera de campo que no esté ya
      const addable = people.filter((p) => p.team_id !== t.id && (boss ? ['technician', 'lead'].includes(p.role) : p.role === 'technician' && !p.team_id));
      const techs = members.filter((p) => p.id !== t.lead_id);
      // v2.19: el jefe (y el supervisor) restablece la contraseña de sus técnicos desde aquí
      const resetBtn = (p) => (edit && can('users.reset') && p.role === 'technician' && p.id !== me.id ? h('button', {
        class: 'chip-x key', title: 'Nueva contraseña', 'aria-label': `Nueva contraseña para ${p.name}`,
        onclick: async () => {
          if (!(await confirmBox(`¿Generar una contraseña nueva para ${p.name}? La actual dejará de valer.`, 'Generar'))) return;
          try { const r = await api('resetPassword', { id: p.id }); showPassword(p.name, r.password); } catch (e) { toast(e.message); }
        },
      }, icon('key', { size: 13 })) : null);
      const card = h('div', { class: `card org-team ${t.active ? '' : 'off'} ${mine || t.id === myTeam ? 'mine' : ''}` },
        h('div', { class: 'row between' }, h('strong', { class: 'org-team-name', 'data-nt': '' }, t.name),
          !t.active ? h('span', { class: 'badge bad' }, 'Inactivo') : mine ? h('span', { class: 'badge' }, 'Tu equipo') : t.id === myTeam ? h('span', { class: 'badge' }, 'Tu equipo') : null),
        h('div', { class: 'org-lead' }, h('div', { class: 'sublabel' }, 'Jefe de equipo'), lead ? nameChip(lead) : h('span', { class: 'muted small' }, 'Sin jefe: aprueba el supervisor general')),
        h('div', { class: 'org-line' }),
        h('div', {}, h('div', { class: 'sublabel' }, `Técnicos (${techs.length})`),
          h('div', { class: 'org-chips' }, techs.length ? techs.map((p) => nameChip(p, h('span', { class: 'chip-acts' }, resetBtn(p), edit && (boss || p.role === 'technician') ? h('button', {
            class: 'chip-x', title: 'Quitar del equipo', 'aria-label': `Quitar a ${p.name} del equipo`,
            onclick: async () => { if (await confirmBox(`¿Quitar a ${p.name} del equipo ${t.name}? Se quedará sin equipo.`, 'Quitar')) moveTo(p.id, '', 'Quitado del equipo'); },
          }, '✕') : null))) : h('span', { class: 'muted small' }, 'Nadie todavía'))),
        edit && addable.length ? h('select', { class: 'mt', 'aria-label': 'Añadir técnico', onchange: (e) => { const id = e.target.value; e.target.value = ''; if (id) moveTo(id, t.id, 'Añadido al equipo'); } },
          h('option', { value: '' }, boss ? '+ Añadir persona…' : '+ Añadir técnico sin equipo…'),
          addable.map((p) => h('option', { value: p.id, 'data-nt': '' }, p.team_id ? `${p.name} (${teams.find((x) => x.id === p.team_id)?.name || ''})` : p.name))) : null,
        teamMailBox(t, mine),
        mine && !boss && canManage && !addable.length ? h('div', { class: 'muted tiny mt' }, 'No hay técnicos sin equipo para añadir. Para traer a alguien de otro equipo, pídeselo al supervisor general.') : null,
        edit && can('users.create') && versionGte(state.serverVersion, '2.9.0') ? newTechForm(t) : null,
        (mine || boss) ? h('div', { class: 'row wrap mt' }, h('a', { class: 'btn small', href: '#/stats', onclick: () => { try { sessionStorage.setItem('fr_stats_team', t.id); } catch { /* */ } } }, icon('chart', { size: 15 }), 'Estadísticas del equipo')) : null,
        boss && canManage ? teamEditor(t, members) : null);
      return card;
    };
    // v2.34: el jefe de ese equipo, el supervisor y el administrador lo cambian; los demás lo ven
    const teamMailBox = (t, mine) => {
      const mail = String(teamMails()[t.id] || '');
      if (mailOk && (boss || mine)) {
        return h('div', { class: 'mt' }, h('div', { class: 'sublabel' }, 'Correo del equipo'),
          h('input', { class: 'team-mail', inputmode: 'email', autocomplete: 'off', placeholder: 'nombre@empresa.com, otro@empresa.com', value: mail,
            onchange: (e) => run(() => api('setTeamEmail', { team_id: t.id, email: emailList(e.target.value).join(', ') }), 'Correo del equipo guardado') }),
          h('div', { class: 'muted tiny' }, 'Para poner varios, sepáralos con una coma. Ejemplo: nombre@empresa.com, otro@empresa.com'));
      }
      return mail ? h('div', { class: 'mt' }, h('div', { class: 'sublabel' }, 'Correo del equipo'), h('span', { class: 'small', 'data-nt': '' }, mail)) : null;
    };
    // v2.19: dar de alta un técnico nuevo directamente en este equipo (jefe, supervisor y admin)
    const newTechForm = (t) => {
      const f = { name: h('input', { placeholder: 'ej. José García', autocomplete: 'off' }), username: h('input', { placeholder: 'ej. jose', autocapitalize: 'none', autocomplete: 'off' }),
        email: h('input', { type: 'email', placeholder: 'ej. jose@empresa.com', autocomplete: 'off' }), phone: h('input', { type: 'tel', placeholder: 'opcional', autocomplete: 'off' }) };
      const det = h('details', { class: 'org-newtech mt' }, h('summary', {}, icon('plus', { size: 15 }), 'Dar de alta un técnico nuevo'),
        h('div', { class: 'form-grid mt' },
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Nombre completo'), f.name),
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Usuario (para entrar)'), f.username),
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Email'), f.email),
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Teléfono'), f.phone)),
        h('div', { class: 'muted tiny mt' }, 'Entra en este equipo como técnico. Se genera una contraseña provisional que tendrá que cambiar al entrar.'),
        h('button', { class: 'btn primary mt', onclick: async (e) => {
          const user = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
          if (!user.name || !user.username) return toast('Nombre y usuario son obligatorios');
          e.target.disabled = true;
          try {
            const r = await api('createUser', { user: { ...user, role: 'technician', team_id: t.id } });
            showPassword(user.name, r.password);
            await bootstrap().catch(() => {});
            draw();
          } catch (ex) { toast(ex.message); e.target.disabled = false; }
        } }, 'Crear técnico'));
      return det;
    };
    const teamEditor = (t, members) => {
      const det = h('details', { class: 'org-edit mt' }, h('summary', {}, 'Editar equipo'),
        h('div', { class: 'form-grid mt' },
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Nombre'), h('input', { value: t.name, onchange: (e) => { const v = e.target.value.trim(); if (v) run(() => api('saveTeam', { team: { ...t, name: v } }), 'Guardado'); } })),
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Jefe de equipo'), h('select', { onchange: (e) => run(() => api('saveTeam', { team: { ...t, lead_id: e.target.value } }), 'Jefe guardado') },
            h('option', { value: '' }, 'Sin jefe'), active().filter((p) => p.role !== 'admin').map((p) => h('option', { value: p.id, selected: p.id === t.lead_id }, `${p.name} · ${ROLE_LABEL[p.role] || p.role}`))))),
        h('div', { class: 'row wrap mt' },
          h('button', { class: 'btn small', onclick: () => run(() => api('saveTeam', { team: { ...t, active: !t.active } }), t.active ? 'Equipo desactivado' : 'Equipo activado') }, t.active ? 'Desactivar' : 'Activar'),
          members.length ? null : h('button', { class: 'btn small danger', onclick: async () => {
            if (await confirmDelete({ section: 'Equipos de trabajo', field: 'Equipo de trabajo', value: t.name, consequence: 'el equipo desaparecerá. Los informes no cambian.' })) run(() => api('deleteTeam', { id: t.id }), 'Eliminado');
          } }, icon('trash', { size: 16 }), 'Eliminar')),
        h('div', { class: 'muted tiny mt' }, 'Si eliges como jefe a un técnico, pasa a ser «Jefe de equipo» y entra en este equipo.'));
      return det;
    };

    // --- nuevo equipo ---
    let newBox = null;
    if (boss && canManage) {
      const name = h('input', { placeholder: 'ej. Equipo Norte' });
      const lead = h('select', {}, h('option', { value: '' }, 'Sin jefe'), active().filter((p) => p.role !== 'admin').map((p) => h('option', { value: p.id }, `${p.name} · ${ROLE_LABEL[p.role] || p.role}`)));
      newBox = h('details', { class: 'card org-new' }, h('summary', {}, icon('plus', { size: 16 }), 'Nuevo equipo'),
        h('div', { class: 'form-grid mt' },
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Nombre del equipo'), name),
          h('div', { class: 'field half' }, h('label', { class: 'label' }, 'Jefe de equipo'), lead)),
        h('button', { class: 'btn primary mt', onclick: () => { if (!name.value.trim()) return toast('El equipo necesita un nombre'); run(() => api('saveTeam', { team: { name: name.value.trim(), lead_id: lead.value } }), 'Equipo creado'); } }, 'Crear equipo'));
    }

    box.replaceChildren(...[
      !canManage && (boss || led.length) ? h('div', { class: 'info-box' }, 'Para gestionar los equipos desde aquí hay que actualizar el servidor (Code.gs) a la versión 2.8.0.') : null,
      top,
      h('div', { class: 'org-down' }),
      teams.length ? h('div', { class: 'org-teams' }, teams.filter((t) => t.active || boss).map(teamCard)) : h('p', { class: 'muted' }, 'Aún no hay equipos.'),
      noTeam.length ? h('div', { class: 'card org-team org-none' }, h('strong', {}, 'Sin equipo de trabajo'),
        h('div', { class: 'org-chips mt' }, noTeam.map((p) => nameChip(p))),
        h('div', { class: 'muted tiny mt' }, 'Sus trabajos los aprueba directamente el supervisor general.')) : null,
      newBox,
    ].filter(Boolean));
  }
  draw();
}
