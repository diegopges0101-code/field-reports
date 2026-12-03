// v2.19: permisos de administración. La tabla vive en el servidor (Code.gs 2.9.0, PERM) y llega al entrar
// (bootstrap: can, grantable). Aquí no se repite: la app solo pregunta «¿puedo?». El servidor vuelve a comprobarlo todo.
//  · Administrador: todo, incluidos los datos de la empresa y nombrar supervisores y administradores.
//  · Supervisor general: usuarios técnicos y jefes, equipos, catálogo y aprobar; no la empresa ni a supervisores o admins.
//  · Jefe de equipo: dar de alta técnicos en su equipo y restablecer sus contraseñas.
import { state } from './store.js';

// Con un servidor anterior a 2.9.0 (sin «can»): como antes, el administrador todo y el supervisor los equipos.
const LEGACY = {
  admin: ['users.view', 'users.create', 'users.edit', 'users.reset', 'users.delete', 'teams.manage', 'catalog.manage', 'company.manage', 'reports.deleteAny'],
  supervisor: ['teams.manage'],
};

/** ¿Puede el usuario actual hacer esta acción de administración? */
export const can = (action) => (Array.isArray(state.can) ? state.can : LEGACY[state.user?.role] || []).includes(action);

/** Roles que el usuario actual puede dar al crear o cambiar a alguien. */
export const grantable = () => (Array.isArray(state.grantable) ? state.grantable : state.user?.role === 'admin' ? ['admin', 'supervisor', 'lead', 'technician'] : []);

/** Rutas de administración y lo que hace falta para verlas. */
export const ADMIN_ROUTES = {
  '#/admin/users': 'users.edit',
  '#/admin/catalog': 'catalog.manage',
  '#/admin/company': 'company.manage',
};
export const canRoute = (hash) => !ADMIN_ROUTES[hash] || can(ADMIN_ROUTES[hash]);
