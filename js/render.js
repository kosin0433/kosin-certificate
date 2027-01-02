import { readMm } from './scan.js';
import { PAGE, layout } from './layout.js';

/** 그림 파일 묶음: {bytes: Uint8Array, mime} */
const isPdf = (a) => a?.mime === 'application/pdf';
const SVG = 'http://www.w3.org/2000/svg';
const FAMILY = 'NanumGothicCert';

let fontBytes;
async function fonts() {
  fontBytes ||= Promise.all(['fonts/NanumGothic.ttf', 'fonts/NanumGothicBold.ttf'].map(async (u) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error('글꼴을 불러오지 못했습니다.');
    // 파일 맨 끝에 있는 빈 글자(띄어쓰기)를 fontkit이 읽다가 멈추지 않도록 끝에 여백을 둡니다.
    const src = new Uint8Array(await r.arrayBuffer());
    const padded = new Uint8Array(src.length + 64);
    padded.set(src);
    return padded;
  })).catch((e) => { fontBytes = null; throw e; });
  return fontBytes;
}

let measurer;
export async function getMeasure() {
  if (measurer) return measurer;
  await Promise.all([document.fonts.load(`10px ${FAMILY}`, '가'), document.fonts.load(`bold 10px ${FAMILY}`, '가')]);
  const ctx = document.createElement('canvas').getContext('2d');
  measurer = (s, size, bold) => { ctx.font = `${bold ? 'bold ' : ''}100px ${FAMILY}`; return ctx.measureText(s).width * size / 100; };
  return measurer;
}

const urls = new WeakMap();
const urlOf = (a) => { if (!urls.has(a)) urls.set(a, URL.createObjectURL(new Blob([a.bytes], { type: a.mime }))); return urls.get(a); };

/** 화면 미리보기(SVG). */
export async function preview(type, d, o) {
  const { ops, overflow } = layout(type, d, { ...o, measure: await getMeasure() });
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${PAGE.w} ${PAGE.h}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${type} 증명서 미리보기`);
  const add = (tag, attrs, s) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (s) e.textContent = s;
    svg.append(e);
  };
  for (const p of ops) {
    if (p.t === 'line') add('line', { x1: p.x1, y1: p.y1, x2: p.x2, y2: p.y2, stroke: '#000', 'stroke-width': 1 });
    else if (p.t === 'text') {
      add('text', { x: p.x, y: p.y, 'font-size': p.size, 'font-family': FAMILY, 'font-weight': p.bold ? 700 : 400,
        'text-anchor': { left: 'start', center: 'middle', right: 'end' }[p.align], 'xml:space': 'preserve' }, p.s);
    } else if (isPdf(o.images[p.name])) {
      add('text', { x: PAGE.w / 2, y: 40, 'font-size': 9, 'text-anchor': 'middle', fill: '#777' }, '레터지(PDF)는 완성된 파일에 들어갑니다');
    } else {
      add('image', { href: urlOf(o.images[p.name]), x: p.x, y: p.y, width: p.w, height: p.h,
        preserveAspectRatio: p.fit ? 'xMidYMid meet' : 'none', ...(p.multiply ? { class: 'multiply' } : {}) });
    }
  }
  return { svg, overflow };
}

/** PDF 만들기. Uint8Array 를 돌려줍니다. */
export async function makePdf(type, d, o) {
  const { PDFDocument, rgb, BlendMode } = window.PDFLib;
  const { ops, overflow } = layout(type, d, { ...o, measure: await getMeasure() });
  if (overflow.length) throw new Error(`글이 칸보다 깁니다: ${overflow[0].slice(0, 30)}…`);
  const doc = await PDFDocument.create();
  doc.registerFontkit(window.fontkit);
  const [reg, bold] = await fonts();
  const F = { false: await doc.embedFont(reg, { subset: true }), true: await doc.embedFont(bold, { subset: true }) };
  const page = doc.addPage([PAGE.w, PAGE.h]);
  for (const p of ops) {
    if (p.t === 'line') page.drawLine({ start: { x: p.x1, y: PAGE.h - p.y1 }, end: { x: p.x2, y: PAGE.h - p.y2 }, thickness: 1, color: rgb(0, 0, 0) });
    else if (p.t === 'text') {
      const f = F[p.bold];
      const w = p.align === 'left' ? 0 : f.widthOfTextAtSize(p.s, p.size);
      page.drawText(p.s, { x: p.x - (p.align === 'center' ? w / 2 : w), y: PAGE.h - p.y, size: p.size, font: f });
    } else {
      const a = o.images[p.name];
      if (isPdf(a)) {
        const [e] = await doc.embedPdf(a.bytes, [0]);
        page.drawPage(e, { x: p.x, y: PAGE.h - p.y - p.h, width: p.w, height: p.h });
        continue;
      }
      const img = a.mime === 'image/png' ? await doc.embedPng(a.bytes) : await doc.embedJpg(a.bytes);
      let { w, h, x, y } = p;
      if (p.fit) {
        const k = Math.min(w / img.width, h / img.height);
        x += (w - img.width * k) / 2; y += (h - img.height * k) / 2; w = img.width * k; h = img.height * k;
      }
      page.drawImage(img, { x, y: PAGE.h - y - h, width: w, height: h, ...(p.multiply ? { blendMode: BlendMode.Multiply } : {}) });
    }
  }
  doc.setTitle(`${type} 증명서${o.number ? ` ${o.number}호` : ' (초안)'}`);
  doc.setProducer('kosin-certificate'); doc.setCreator('kosin-certificate');
  return doc.save();
}

/**
 * 이 프로그램이 만든 PDF에서 레터지 그림만 뺍니다. 레터지는 늘 맨 먼저, 종이 전체에 그립니다(layout.js).
 * 글자와 직인은 처음 발급한 것 그대로이므로, 게시판이나 이메일로 발급한 것도 레터지 종이에 인쇄할 수 있습니다.
 */
export async function withoutLetterhead(bytes) {
  const { PDFDocument, PDFName, PDFArray, decodePDFRawStream } = window.PDFLib;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }); const { node } = doc.getPage(0);
  const c = node.Contents(); const parts = c instanceof PDFArray ? c.asArray().map((x) => doc.context.lookup(x)) : [c];
  const code = parts.map((x) => new TextDecoder('latin1').decode(decodePDFRawStream(x).decode())).join('\n');
  const at = code.search(/\/\S+\s+Do\b/); const name = code.slice(at).match(/^\/(\S+)/)?.[1]; const before = code.slice(0, Math.max(0, at));
  const ref = name && node.Resources().lookup(PDFName.of('XObject'))?.get(PDFName.of(name));
  if (!ref || /\bBT\b|\bre\b|\sl\s/.test(before) || !isLetterhead(before)) throw new Error('이 파일에서 레터지를 떼어 내지 못했습니다.');
  doc.context.assign(ref, doc.context.stream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] }));
  return doc.save();
}
/** 여러 장을 한 번에 인쇄할 수 있게 한 파일로 묶습니다. */
export async function joinPdf(list) {
  const { PDFDocument } = window.PDFLib; const out = await PDFDocument.create();
  for (const b of list) { const d = await PDFDocument.load(b); for (const p of await out.copyPages(d, d.getPageIndices())) out.addPage(p); }
  return out.save();
}
/** 종이 전체 크기로 그리는지. PDF 레터지는 배율로 그리므로 1배입니다. */
const isLetterhead = (code) => [...code.matchAll(/([\d.]+) 0 0 ([\d.]+) [-\d.]+ [-\d.]+ cm/g)].some(([, w, h]) => (Math.abs(w - PAGE.w) < 1 && Math.abs(h - PAGE.h) < 1) || (Number(w) !== 1 && Math.abs(w - 1) < 0.1 && Math.abs(h - 1) < 0.1)) || /^[^]*\b1 0 0 1 0 0 cm[^]*\b1 0 0 1 0 0 cm/.test(code);

/** 파일 앞부분을 보고 실제 형식을 정합니다. */
export async function readAsset(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const head = [...bytes.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const mime = head === '25504446' ? 'application/pdf' : head === '89504e47' ? 'image/png' : head.startsWith('ffd8ff') ? 'image/jpeg' : '';
  if (!mime) throw new Error('PNG, JPG, PDF 파일만 쓸 수 있습니다.');
  const mm = mime === 'image/png' ? readMm(bytes) : null; // A4 스캔에서 온 직인은 실제 크기가 적혀 있음
  return mm ? { bytes, mime, mm } : { bytes, mime };
}
