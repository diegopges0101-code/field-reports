// Tareas de red en paralelo (v2.24.1 F2): como mucho n a la vez. Si se va la cobertura (código «offline»), no empieza
// ninguna más: lo pendiente se queda en la cola del dispositivo y sigue al volver.
/** @returns {Promise<Error[]>} los errores, en el orden en que pasaron */
export async function runPool(items, n, fn) {
  const errors = [];
  let next = 0, stop = false;
  async function worker() {
    while (!stop && next < items.length) {
      const item = items[next++];
      try { await fn(item); }
      catch (e) { errors.push(e); if (e && e.code === 'offline') stop = true; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return errors;
}
