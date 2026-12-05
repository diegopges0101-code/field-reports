// v2.25: «Consumo y límites» (Empresa, solo administradores). Puro: convierte lo que devuelve la acción usage
// en filas con texto, porcentaje y color (verde < 70 %, naranja ≥ 70 %, rojo ≥ 90 %).

/** 'ok' | 'warn' | 'bad' según lo gastado del límite. Sin límite o sin dato: 'ok'. */
export function usageLevel(used, limit) {
  if (used == null || !limit || !isFinite(used) || !isFinite(limit)) return 'ok';
  const p = used / limit;
  return p >= 0.9 ? 'bad' : p >= 0.7 ? 'warn' : 'ok';
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
/** 1536 → «1,5 KB»; desde 10, sin decimales. */
export function fmtBytes(n) {
  if (n == null || !isFinite(n)) return '—';
  let v = Number(n), i = 0;
  while (v >= 1024 && i < UNITS.length - 1) { v /= 1024; i++; }
  const s = i === 0 || v >= 10 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '').replace('.', ',');
  return s + ' ' + UNITS[i];
}
/** 460000 → «460.000». */
export const fmtCount = (n) => (n == null || !isFinite(n) ? '—' : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'));

// [grupo, clave, nombre, tipo, ayuda]
const ROWS = [
  ['Supabase', 'db', 'Base de datos', 'bytes', 'Informes, usuarios y ajustes. Al 70 % lo antiguo pasa solo a Drive.'],
  ['Supabase', 'storage', 'Miniaturas de las fotos', 'bytes', 'Fotos pequeñas para ver los informes rápido. Las fotos completas están en Drive.'],
  ['Supabase', 'calls', 'Peticiones este mes', 'count', 'Cada vez que la app guarda, abre o busca algo.'],
  ['Supabase', 'transfer', 'Datos enviados este mes (aprox.)', 'bytes', 'Lo que la app descarga del servidor.'],
  ['Supabase', 'realtime', 'Conexiones en directo (última hora, aprox.)', 'count', 'Personas con la app abierta en directo en la última hora. El plan gratuito admite 200 a la vez.'],
  ['Supabase', 'pause', 'Días sin copia automática', 'days', 'El plan gratuito se pausa tras 7 días sin uso; la copia cada 15 minutos lo evita.'],
  ['Google', 'drive', 'Espacio de Google Drive', 'bytes', 'Fotos, PDF y lo pasado a Drive.'],
  ['Google', 'mail', 'Correos enviados hoy', 'count', 'Límite diario de Gmail; se reinicia cada día.'],
];

/** Filas del panel. Si Google no contestó (google: null), sin sus filas. */
export function usageRows(u) {
  const out = [];
  for (const [group, key, label, kind, help] of ROWS) {
    const src = group === 'Supabase' ? u?.supabase : u?.google;
    const m = src && src[key];
    if (!m) continue;
    const { used, limit } = m;
    let text;
    if (used == null) text = key === 'pause' ? 'Aún no hay copia automática' : 'Aún no se usa';
    else if (kind === 'bytes') text = `${fmtBytes(used)} / ${fmtBytes(limit)}`;
    else if (kind === 'days') text = `${used} / ${limit}`;
    else text = `${fmtCount(used)} / ${fmtCount(limit)}`;
    const pct = used == null || !limit ? null : Math.round((used / limit) * 1000) / 10;
    out.push({ group, key, label, help, used, limit, text, pct, level: usageLevel(used, limit) });
  }
  return out;
}
