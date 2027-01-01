// A4 용지에 찍어 스캔한 직인. 용지 크기를 알고 있으므로 직인의 실제 크기(mm)도 압니다.
// 직인 둘레만 잘라내어 쓰고, 나머지 쪽은 저장하지 않습니다.
const MARGIN = 3; // 잘라낼 때 둘레에 두는 여백(mm). 기울기를 바로잡을 자리
const LOOK = 3; // 직인을 찾을 때 1mm 를 몇 점으로 볼지
const JPG = 'JPG로 스캔해서 다시 넣어 주세요.';

// ---- 실제 크기를 PNG 안에 적어 두면 어디에 저장해도 따라다닙니다.
const TAG = 'kosinMm';
const crc = (b) => { let c = -1; for (const v of b) { c ^= v; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return (c ^ -1) >>> 0; };
export function writeMm(png, { w, h }) {
  const body = new TextEncoder().encode(`tEXt${TAG}\0${w.toFixed(3)}x${h.toFixed(3)}`); const out = new Uint8Array(png.length + body.length + 8); const v = new DataView(out.buffer);
  out.set(png.subarray(0, 33)); v.setUint32(33, body.length - 4); out.set(body, 37); v.setUint32(37 + body.length, crc(body)); out.set(png.subarray(33), 41 + body.length); // 첫 덩어리(IHDR) 바로 뒤
  return out;
}
export function readMm(png) {
  const m = new TextDecoder('latin1').decode(png.subarray(33, 120)).match(/tEXtkosinMm\0([\d.]+)x([\d.]+)/);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}
/** 둘레 여백과 기울어서 커 보이는 몫을 뺀 직인의 크기 */
export function sealSize(mm, deg) {
  const w = mm.w - 2 * MARGIN; const h = mm.h - 2 * MARGIN; const t = (Math.abs(deg) * Math.PI) / 180; const k = Math.cos(2 * t);
  return { w: (w * Math.cos(t) - h * Math.sin(t)) / k, h: (h * Math.cos(t) - w * Math.sin(t)) / k };
}

const canvas = (w, h) => { const c = Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) }); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; return [c, g]; };

/** 스캔한 PDF 첫 쪽의 그림. 스캐너 PDF는 쪽 전체가 그림 하나입니다. */
async function pageOfPdf(bytes) {
  const { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } = window.PDFLib;
  let doc; try { doc = await PDFDocument.load(bytes); } catch { throw new Error(`이 PDF는 열 수 없습니다. ${JPG}`); }
  const page = doc.getPage(0); const { width, height } = page.getSize(); const get = (s, k) => s.dict.lookup(PDFName.of(k)); const num = (s, k) => get(s, k)?.asNumber?.() || 0;
  const found = []; const res = page.node.Resources()?.lookup(PDFName.of('XObject'));
  for (const k of res?.keys() || []) { const s = res.lookup(k); if (s instanceof PDFRawStream && String(get(s, 'Subtype')) === '/Image') found.push(s); }
  const s = found.sort((a, b) => num(b, 'Width') * num(b, 'Height') - num(a, 'Width') * num(a, 'Height'))[0];
  const w = s && num(s, 'Width'); const h = s && num(s, 'Height');
  if (!s || Math.abs(w / h / (width / height) - 1) > 0.05) throw new Error(`PDF에서 스캔한 쪽 그림을 찾지 못했습니다. ${JPG}`);
  const filter = String(get(s, 'Filter') || '').replace(/[[\] ]/g, ''); let bitmap;
  if (filter === '/DCTDecode') bitmap = await createImageBitmap(new Blob([s.contents], { type: 'image/jpeg' }));
  else {
    const data = filter === '/FlateDecode' && num(s, 'BitsPerComponent') === 8 && !get(s, 'DecodeParms') ? decodePDFRawStream(s).decode() : null; const n = data && data.length / (w * h);
    if (n !== 1 && n !== 3) throw new Error(`이 PDF의 그림 형식은 읽을 수 없습니다. ${JPG}`);
    const px = new ImageData(w, h); for (let i = 0; i < w * h; i += 1) { for (let c = 0; c < 3; c += 1) px.data[i * 4 + c] = data[i * n + (n === 3 ? c : 0)]; px.data[i * 4 + 3] = 255; }
    bitmap = await createImageBitmap(px);
  }
  const turn = ((page.getRotation().angle % 360) + 360) % 360; const mm = { w: (width * 25.4) / 72, h: (height * 25.4) / 72 };
  if (!turn) return { bitmap, mm };
  const side = turn % 180 !== 0; const [c, g] = canvas(side ? h : w, side ? w : h);
  g.translate(c.width / 2, c.height / 2); g.rotate((turn * Math.PI) / 180); g.drawImage(bitmap, -w / 2, -h / 2);
  return { bitmap: await createImageBitmap(c), mm: side ? { w: mm.h, h: mm.w } : mm };
}

/** 쪽에서 직인이 찍힌 자리(mm). 붉은 인주를 먼저 찾고, 흑백이면 짙은 자국을 찾습니다. */
function locate(bitmap, mm) {
  const [c, g] = canvas(mm.w * LOOK, mm.h * LOOK); g.drawImage(bitmap, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data;
  const W = Math.ceil(c.width / LOOK); const H = Math.ceil(c.height / LOOK);
  const search = (ink, fits) => {
    const cell = new Uint16Array(W * H); // 1mm 칸마다 인주 점의 수
    for (let y = 0; y < c.height; y += 1) for (let x = 0; x < c.width; x += 1) if (ink((y * c.width + x) * 4)) cell[Math.floor(y / LOOK) * W + Math.floor(x / LOOK)] += 1;
    const seen = new Uint8Array(W * H); const out = [];
    for (let s = 0; s < W * H; s += 1) {
      if (!cell[s] || seen[s]) continue;
      const q = [s]; seen[s] = 1; const b = { x0: W, y0: H, x1: 0, y1: 0, n: 0 };
      while (q.length) {
        const i = q.pop(); const x = i % W; const y = (i - x) / W; b.n += cell[i]; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
        for (let dy = -3; dy <= 3; dy += 1) for (let dx = -3; dx <= 3; dx += 1) { const X = x + dx; const Y = y + dy; const j = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && cell[j] && !seen[j]) { seen[j] = 1; q.push(j); } } // 3mm 안의 자국은 한 직인
      }
      const w = b.x1 - b.x0 + 1; const h = b.y1 - b.y0 + 1; if (fits(w, h, b.n / (w * h * LOOK * LOOK))) out.push(b);
    }
    return out.sort((a, b) => b.n - a.n).map((b) => { // 칸 안에서 점까지 좁힘
      let [x0, y0, x1, y1] = [c.width, c.height, 0, 0];
      for (let y = b.y0 * LOOK; y < Math.min(c.height, (b.y1 + 1) * LOOK); y += 1) for (let x = b.x0 * LOOK; x < Math.min(c.width, (b.x1 + 1) * LOOK); x += 1) if (ink((y * c.width + x) * 4)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      return { x: x0 / LOOK, y: y0 / LOOK, w: (x1 - x0 + 1) / LOOK, h: (y1 - y0 + 1) / LOOK, n: b.n };
    });
  };
  const size = (w, h) => Math.min(w, h) >= 7 && Math.max(w, h) <= 80;
  const red = search((i) => d[i] - Math.max(d[i + 1], d[i + 2]) > 45, (w, h, k) => size(w, h) && k > 0.03);
  return red.length ? red : search((i) => Math.max(d[i], d[i + 1], d[i + 2]) < 120, (w, h, k) => size(w, h) && k > 0.08 && w / h > 0.6 && w / h < 1.7);
}

/**
 * 직인 파일을 읽습니다. A4 스캔이면 직인만 잘라 실제 크기를 적은 PNG 로 돌려주고, 직인만 든 그림이면 null 을 돌려줍니다.
 * @returns {{bytes, mime, mm, several}|null}
 */
export async function readScan({ bytes, mime }) {
  let page;
  if (mime === 'application/pdf') page = await pageOfPdf(bytes);
  else {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: mime })); const long = Math.max(bitmap.width, bitmap.height); const ratio = long / Math.min(bitmap.width, bitmap.height);
    if (long < 800 || Math.abs(ratio / (297 / 210) - 1) > 0.03) return null;
    const k = 297 / long; page = { bitmap, mm: { w: bitmap.width * k, h: bitmap.height * k } };
  }
  const all = locate(page.bitmap, page.mm); const at = all[0];
  if (!at) throw new Error('스캔한 쪽에서 직인을 찾지 못했습니다. 흰 A4 용지에 직인을 또렷하게 찍어 컬러로 스캔해 주세요.');
  const dot = page.bitmap.width / page.mm.w; const k = Math.min(1, 24 / dot); // 너무 촘촘하면 600dpi 로
  const mm = { w: at.w + 2 * MARGIN, h: at.h + 2 * MARGIN }; const [c, g] = canvas(mm.w * dot * k, mm.h * dot * k);
  g.drawImage(page.bitmap, (at.x - MARGIN) * dot, (at.y - MARGIN) * dot, mm.w * dot, mm.h * dot, 0, 0, c.width, c.height);
  // 종이 빛깔을 흰색으로. 그대로 두면 증명서에 네모난 얼룩이 생깁니다.
  const px = g.getImageData(0, 0, c.width, c.height); const edge = Math.round(1.5 * dot * k); const tone = [[], [], []];
  for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (x < edge || y < edge || x >= c.width - edge || y >= c.height - edge) for (let n = 0; n < 3; n += 1) tone[n].push(px.data[(y * c.width + x) * 4 + n]);
  const white = tone.map((t) => Math.max(150, t.sort((a, b) => a - b)[Math.floor(t.length / 2)] * 0.95));
  for (let i = 0; i < px.data.length; i += 4) for (let n = 0; n < 3; n += 1) px.data[i + n] = Math.min(255, (px.data[i + n] * 255) / white[n]);
  g.putImageData(px, 0, 0);
  const png = new Uint8Array(await (await new Promise((ok) => { c.toBlob(ok, 'image/png'); })).arrayBuffer());
  return { mime: 'image/png', bytes: writeMm(png, mm), mm, several: all.filter((x) => x.n > at.n / 2).length > 1 };
}
