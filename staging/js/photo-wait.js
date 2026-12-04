// Aviso mientras llega la foto completa (v2.24.1 F2, spec 5.5): «loading» al empezar, «slow» si tarda más de
// slowMs, y «ready» (con la imagen) o «failed». retry() vuelve a empezar; cancel() calla todo (se cerró el aviso).
// Una carga antigua que termina después de un retry no cuenta.
export function waitFull({ load, onState, slowMs = 10000, timers = globalThis }) {
  let gen = 0, timer = null;
  const clear = () => { if (timer != null) { timers.clearTimeout(timer); timer = null; } };
  function start() {
    const my = ++gen;
    clear();
    onState('loading');
    timer = timers.setTimeout(() => { timer = null; if (my === gen) onState('slow'); }, slowMs);
    Promise.resolve().then(load).then(
      (v) => { if (my !== gen) return; clear(); onState('ready', v); },
      (e) => { if (my !== gen) return; clear(); onState('failed', e); },
    );
  }
  start();
  return {
    retry: () => { if (gen >= 0) start(); },
    cancel: () => { gen = -1; clear(); },
  };
}
