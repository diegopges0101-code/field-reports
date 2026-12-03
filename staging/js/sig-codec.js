// v2.21: firmas guardadas como trazos (puro: sin pantalla; se prueba en Node). Lo usa js/signature.js.
// ---------------------------------------------------------------------
// Codificación: «x,y,w,x,y,w…» con x/y en medios píxeles y diferencias respecto al punto anterior,
// grosor en décimas; trazos separados por «|». Ej.: { v: 1, w: 640, h: 300, d: '120,80,22,3,1,0,…|…' }
// ---------------------------------------------------------------------
export function encode(strokes) {
  return strokes.filter((s) => s.length).map((s) => {
    let px = 0, py = 0;
    return s.map((p, i) => {
      const x = Math.round(p.x * 2), y = Math.round(p.y * 2), w = Math.round(p.w * 10);
      const out = i ? `${x - px},${y - py},${w}` : `${x},${y},${w}`;
      px = x; py = y;
      return out;
    }).join(',');
  }).join('|');
}
export function decode(d) {
  if (!d) return [];
  return String(d).split('|').map((s) => {
    const n = s.split(',').map(Number);
    const pts = [];
    let x = 0, y = 0;
    for (let i = 0; i + 2 < n.length; i += 3) {
      x = i ? x + n[i] : n[i]; y = i ? y + n[i + 1] : n[i + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
      pts.push({ x: x / 2, y: y / 2, w: (n[i + 2] || 20) / 10 });
    }
    return pts;
  }).filter((s) => s.length);
}
export const hasInk = (sig) => !!(sig && sig.d && decode(sig.d).some((s) => s.length));

/** Quita puntos que no aportan (Ramer–Douglas–Peucker), conservando el grosor de los que quedan. */
export function simplify(pts, eps = 0.6) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const A = pts[a], B = pts[b];
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1e-9;
    let far = -1, fd = 0;
    for (let i = a + 1; i < b; i++) {
      const dist = Math.abs(dy * pts[i].x - dx * pts[i].y + B.x * A.y - B.y * A.x) / len;
      // también se conserva un punto si el grosor cambia mucho (la forma del trazo depende de él)
      const dw = Math.abs(pts[i].w - (A.w + (B.w - A.w) * ((i - a) / (b - a))));
      const score = Math.max(dist, dw * 0.8);
      if (score > fd) { fd = score; far = i; }
    }
    if (far > 0 && fd > eps) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export function bbox(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, wm = 0;
  for (const s of strokes) for (const p of s) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); wm = Math.max(wm, p.w); }
  return { x0: x0 - wm, y0: y0 - wm, x1: x1 + wm, y1: y1 + wm };
}
