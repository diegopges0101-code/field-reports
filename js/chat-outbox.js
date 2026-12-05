// v2.27 (chat): mensajes pendientes de enviar (sin cobertura). Esperan en el móvil y salen solos, en orden; el servidor
// no los duplica (el id lo pone el móvil). Un error que no es de red (conversación ya no permitida…) quita ese mensaje.
// load()/save(list) guardan la lista entera (en la app: kv 'chat:outbox'); send(item) lo envía. Sin imports: se prueba en Node.
export function createOutbox({ load, save, send, isOffline }) {
  let chain = Promise.resolve();
  const lock = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  const drop = (id) => lock(async () => { const l = await load(); await save(l.filter((x) => x.id !== id)); });
  let running = null;

  async function run() {
    let sent = 0;
    const failed = [];
    for (;;) {
      const it = (await load())[0];
      if (!it) break;
      try {
        await send(it);
        sent++;
        await drop(it.id);
      } catch (e) {
        if (isOffline(e)) break;
        failed.push({ item: it, error: e });
        await drop(it.id);
      }
    }
    return { sent, left: (await load()).length, failed };
  }

  return {
    add: (item) => lock(async () => { const l = await load(); l.push(item); await save(l); }),
    /** Envía lo pendiente; si ya se está enviando, espera a ese envío. */
    flush() { if (!running) running = run().finally(() => { running = null; }); return running; },
    pending: async (conv) => (await load()).filter((x) => !conv || x.conv === conv),
  };
}
