// 증명서 한 장을 '그리기 목록'으로 만듭니다. 화면 미리보기와 PDF가 같은 목록을 씁니다.
// 좌표 단위는 pt, 왼쪽 위가 (0,0) 입니다.
import { CERTS } from './certs.js';

export const PAGE = { w: 595.28, h: 841.89 };
const ROW = 21;
const y = (row) => 256 + (row - 10) * ROW;
// 레터지 아래쪽의 무늬 없는 흰 띠. 총회장 직인은 이 안에 들어가야 합니다.
// (레터지에서 잰 자리: 위 678, 아래 780)
const X = { left: 57.5, right: 537.5, top: 88, rule: 163, bottom: 773, label: 114.9, value: 185.9, label2: 380, value2: 453 };
const SIZE = 10.34;

/** 글을 폭에 맞춰 나눕니다. 띄어쓰기에서 먼저 나누고, 너무 긴 낱말은 글자에서 나눕니다. */
export function wrap(text, width, size, bold, measure) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(?<= )/)) {
      if (measure(line + word.trimEnd(), size, bold) <= width) { line += word; continue; }
      if (line.trim()) out.push(line.trimEnd());
      line = '';
      for (const ch of word) {
        if (line && measure(line + ch, size, bold) > width) { out.push(line); line = ''; }
        line += ch;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** 직인 한 개. 실제 크기(mm)를 알면 그 크기로, 모르면 정해 둔 크기로 찍습니다. 칸보다 크면 칸에 맞춥니다. */
function stamped(name, asset, { cx, cy, size, maxW, maxH }) {
  const pt = 72 / 25.4; let [w, h] = asset.mm ? [asset.mm.w * pt, asset.mm.h * pt] : [size, size];
  const k = Math.min(1, maxW / w, maxH / h); w *= k; h *= k;
  return { t: 'image', name, x: cx - w / 2, y: cy - h / 2, w, h, fit: true, multiply: true };
}
/**
 * @param type 종류, @param d prepare() 결과
 * @param o {number, date: Date, president, measure, images:{letterhead,seal,churchSeal}}
 */
export function layout(type, d, o) {
  const c = CERTS[type];
  const ops = [];
  const overflow = [];
  const text = (s, x, yy, opt = {}) => s && ops.push({ t: 'text', s, x, y: yy, size: SIZE, bold: false, align: 'left', ...opt });
  const line = (x1, y1, x2, y2) => ops.push({ t: 'line', x1, y1, x2, y2 });
  const mid = PAGE.w / 2;

  if (o.images.letterhead) ops.push({ t: 'image', name: 'letterhead', x: 0, y: 0, w: PAGE.w, h: PAGE.h });
  line(X.left, X.top, X.right, X.top); line(X.left, X.bottom, X.right, X.bottom);
  line(X.left, X.top, X.left, X.bottom); line(X.right, X.top, X.right, X.bottom);
  line(X.left, X.rule, X.right, X.rule);

  text(c.title, mid, 133, { size: 21.6, bold: true, align: 'center' });
  text('증  제', 71.2, 197, { bold: true });
  text(`${o.number ? o.number.replace('-', ' - ') : '(승인하면 번호가 붙습니다)'}${o.number ? ' 호' : ''}`, X.label, 197);

  const put = (s, x, yy, right, maxLines = 1) => {
    let size = SIZE;
    let lines = wrap(s, right - x, size, false, o.measure);
    while (lines.length > maxLines && size > 7.5) { size -= 0.25; lines = wrap(s, right - x, size, false, o.measure); }
    if (lines.length > maxLines) overflow.push(s);
    lines.slice(0, maxLines).forEach((l, i) => text(l, x, yy + i * size * 1.6, { size }));
  };
  for (const r of c.rows(d)) {
    const yy = y(r.row);
    if (r.full) { text(r.full, X.label, yy, { bold: true }); continue; }
    if (r.career) {
      text(r.career.from, X.label, yy); text('~', 190, yy, { align: 'center' }); text(r.career.to, 203, yy);
      text('/', 285, yy, { align: 'center' }); put(r.career.what, 300, yy, X.right - 12);
      continue;
    }
    text(r.label, X.label, yy, { bold: true });
    if (r.value) put(r.value, X.value, yy, r.label2 ? (r.x2 || X.label2) - 8 : X.right - 12, r.maxLines);
    if (r.label2) text(r.label2, r.x2 || X.label2, yy, { bold: true });
    if (r.value2) text(r.value2, X.value2, yy);
  }

  if (c.churchSeal) {
    const b = { x1: 235, x2: 396, y1: 222, y2: 331 };
    line(b.x1, b.y1, b.x2, b.y1); line(b.x1, b.y2, b.x2, b.y2); line(b.x1, b.y1, b.x1, b.y2); line(b.x2, b.y1, b.x2, b.y2);
    if (o.images.churchSeal) ops.push(stamped('churchSeal', o.images.churchSeal, { cx: 315.5, cy: 276.5, size: 100, maxW: b.x2 - b.x1 - 2, maxH: b.y2 - b.y1 - 2 }));
  }

  const st = c.statement(d);
  const lines = wrap(st.text, 400, 12.23, true, o.measure);
  lines.forEach((l, i) => text(l, mid, y(st.row) + 10.4 + i * 20, { size: 12.23, bold: true, align: 'center' }));

  const dy = y(c.dateRow || 28);
  const t = o.date;
  text(`${t.getFullYear()}   년       ${t.getMonth() + 1}   월       ${t.getDate()}   일`, mid, dy, { bold: true, align: 'center' });
  text(`대 한 예 수 교 장 로 회 고 신 총 회   총 회 장   ${[...(o.president || '').replace(/\s/g, '')].join('  ')}   인`, 462, 730, { size: 14.1, bold: true, align: 'right' });
  if (o.images.seal) ops.push(stamped('seal', o.images.seal, { cx: 479, cy: 726, size: 84, maxW: 92, maxH: 92 }));
  return { ops, overflow };
}
