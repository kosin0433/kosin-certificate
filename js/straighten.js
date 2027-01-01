// 기울어진 직인 그림 바로 세우기. 돌리기만 하고 모양과 크기는 바꾸지 않습니다.
import { writeMm } from './scan.js';

const SHARP = 900; // 작은 그림은 돌린 뒤에도 선이 뭉개지지 않게 이만큼(최대 세 배) 크게 그립니다.

/** 네모난 직인의 네 변이 기운 정도를 재어, 바로 세우려면 시계 방향으로 몇 도 돌릴지 알려 줍니다. 재기 어려우면 0 */
export function measureTilt(bitmap) {
  const k = Math.min(1, 400 / Math.max(bitmap.width, bitmap.height)); const w = Math.round(bitmap.width * k); const h = Math.round(bitmap.height * k);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bitmap, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const ink = (x, y) => { const i = (y * w + x) * 4; return Math.min(d[i], d[i + 1], d[i + 2]) < 150 || d[i] - Math.max(d[i + 1], d[i + 2]) > 60; };
  const span = (n, hit) => { const a = []; for (let i = 0; i < n; i += 1) if (hit(i)) a.push(i); return [a[0], a.at(-1)]; };
  const any = (n, f) => { for (let i = 0; i < n; i += 1) if (f(i)) return true; return false; };
  const [x0, x1] = span(w, (x) => any(h, (y) => ink(x, y))); const [y0, y1] = span(h, (y) => any(w, (x) => ink(x, y)));
  if (x0 === undefined || x1 - x0 < 20 || y1 - y0 < 20) return 0;
  // 모서리를 뺀 가운데 60%에서 변마다 가장 바깥의 점을 잇고, 튀는 점은 뺀다.
  const slope = (from, to, edge) => {
    let p = []; const pad = (to - from) * 0.2;
    for (let i = Math.round(from + pad); i <= to - pad; i += 1) { const v = edge(i); if (v !== undefined) p.push([i, v]); }
    let a = 0;
    for (let n = 0; n < 3; n += 1) {
      if (p.length < 10) return NaN;
      const mx = p.reduce((s, q) => s + q[0], 0) / p.length; const my = p.reduce((s, q) => s + q[1], 0) / p.length;
      a = p.reduce((s, q) => s + (q[0] - mx) * (q[1] - my), 0) / p.reduce((s, q) => s + (q[0] - mx) ** 2, 0);
      const off = (q) => Math.abs(q[1] - my - a * (q[0] - mx)); const lim = Math.max(1, 2 * Math.sqrt(p.reduce((s, q) => s + off(q) ** 2, 0) / p.length)); p = p.filter((q) => off(q) <= lim);
    }
    return (Math.atan(a) * 180) / Math.PI;
  };
  const first = (from, to, f) => { const s = from < to ? 1 : -1; for (let i = from; i !== to + s; i += s) if (f(i)) return i; return undefined; };
  const turns = [slope(y0, y1, (y) => first(x0, x1, (x) => ink(x, y))), slope(y0, y1, (y) => first(x1, x0, (x) => ink(x, y))), -slope(x0, x1, (x) => first(y0, y1, (y) => ink(x, y))), -slope(x0, x1, (x) => first(y1, y0, (y) => ink(x, y)))];
  const mean = turns.reduce((s, v) => s + v, 0) / 4;
  return turns.every((v) => Math.abs(v - mean) < 3) && Math.abs(mean) <= 10 ? Math.round(mean * 10) / 10 : 0; // 둥근 직인처럼 변이 없으면 재지 않음
}

/** 시계 방향으로 deg 도 돌린 새 그림 */
export async function rotate(bitmap, deg, mm) {
  const w = bitmap.width; const h = bitmap.height; const FINE = Math.min(3, Math.max(1, SHARP / Math.max(w, h))); const c = Object.assign(document.createElement('canvas'), { width: w * FINE, height: h * FINE }); const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2); g.rotate((deg * Math.PI) / 180); g.scale(FINE, FINE); g.drawImage(bitmap, -w / 2, -h / 2);
  const blob = await new Promise((k) => { c.toBlob(k, 'image/png'); });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return mm ? { mime: 'image/png', bytes: writeMm(bytes, mm), mm } : { mime: 'image/png', bytes };
}
