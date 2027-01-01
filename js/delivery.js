// 받는 방법(여러 개 가능), 우편 주소, 주소 라벨.
export const METHODS = ['우편', '팩스', '이메일', '게시판'];
/** 우편과 팩스는 레터지가 이미 찍힌 종이에 인쇄하므로 레터지 그림을 빼야 합니다. */
export const PAPER = ['우편', '팩스'];
export const onPaper = (methods) => methods.some((m) => PAPER.includes(m));
export const asPdf = (methods) => methods.some((m) => !PAPER.includes(m));
export const blankPost = () => ({ zip: '', addr: '', to: '', tel: '' });

const clean = (v) => String(v ?? '').replace(/[\s|]+/g, ' ').trim();
/** '(06593) 서울시 …' 에서 우편번호를 떼어 냅니다. */
export function splitZip(v) {
  const s = clean(v);
  const m = s.match(/^[([]?\s*(\d{5}|\d{3}-\d{3})\s*[)\]]?\s+(.*)$/) || s.match(/^(.*?)\s*[([]?(?:우편번호\s*:?\s*)?(\d{5})[)\]]?$/);
  if (!m) return { zip: '', addr: s };
  return /^\d/.test(m[1]) && m[1].length < 8 ? { zip: m[1], addr: m[2] } : { zip: m[2], addr: m[1] };
}

/** 발급대장 '받는곳' 칸: 방법마다 한 줄. 우편은 '우편: 우편번호 | 주소 | 받는 사람 | 전화번호' */
export const destText = (f) => f.methods.map((m) => ({
  우편: `우편: ${[f.post.zip, f.post.addr, f.post.to, f.post.tel].map(clean).join(' | ')}`,
  팩스: `팩스: ${clean(f.fax)}`, 이메일: `이메일: ${clean(f.email)}`, 게시판: '게시판' }[m])).join('\n');
export const methodsOf = (r) => METHODS.filter((m) => r.받는방법.includes(m));
export const emailOf = (r) => r.받는곳.match(/[^\s:<>,;|]+@[^\s<>,;|]+/)?.[0] || '';
export function postOf(r) {
  const l = r.받는곳.split('\n').find((x) => x.startsWith('우편: '));
  if (!l) return null;
  const [zip = '', addr = '', to = '', tel = ''] = l.slice(4).split('|').map(clean);
  return { zip, addr, to, tel };
}

/** 아직 보냈다고 적지 않은 방법. 발송기록은 '날짜 시각 방법 …' 이 ' / ' 로 이어집니다. */
export function remaining(r) {
  const sent = r.발송기록.split(' / ').map((x) => x.split(' ')[2]);
  return methodsOf(r).filter((m) => !sent.includes(m));
}
/** 한 가지 방법으로 보낸 것을 적습니다. 남은 방법이 있으면 '일부 발송' 입니다. */
export const sentChange = (stamp, method, to = '') => (r) => {
  const 발송기록 = [r.발송기록, [stamp, method, to].filter(Boolean).join(' ')].filter(Boolean).join(' / ');
  return { 상태: remaining({ ...r, 발송기록 }).length ? '일부 발송' : '발송', 발송기록 };
};

// ---------------------------------------------------------------- 라벨
/** A4 라벨 용지. 단위 mm: 칸 너비, 칸 높이, 가로 칸 수, 세로 칸 수, 왼쪽 여백, 위 여백, 가로 간격(칸 시작끼리) */
export const LABELS = {
  '8칸 (99.1 × 67.7mm)': [99.1, 67.7, 2, 4, 4.65, 13.1, 101.6],
  '14칸 (99.1 × 38.1mm)': [99.1, 38.1, 2, 7, 4.65, 15.15, 101.6],
  '16칸 (99.1 × 33.9mm)': [99.1, 33.9, 2, 8, 4.65, 12.9, 101.6],
  '18칸 (63.5 × 46.6mm)': [63.5, 46.6, 3, 6, 7.25, 8.7, 66],
  '21칸 (63.5 × 38.1mm)': [63.5, 38.1, 3, 7, 7.25, 15.15, 66],
};
export const perPage = (kind) => LABELS[kind][2] * LABELS[kind][3];

/** k 번째(0부터) 칸의 자리와 크기 */
export function place(kind, k) {
  const [w, h, cols, , left, top, step] = LABELS[kind];
  return { width: `${w}mm`, height: `${h}mm`, left: `${left + (k % cols) * step}mm`, top: `${top + Math.floor(k / cols) * h}mm` };
}
/** 라벨 쪽들을 만듭니다. start 는 첫 장에서 몇 번째 칸부터 찍을지(쓰던 라벨 용지를 이어 쓸 때). */
export function labelPages(list, kind, start = 1, withTel = false) {
  const [w, , cols, rows] = LABELS[kind];
  const size = cols * rows;
  const div = (cls, text) => { const e = document.createElement('div'); e.className = cls; if (text) e.textContent = text; return e; };
  const pages = [];
  list.forEach((p, i) => {
    const at = i + start - 1;
    while (pages.length <= Math.floor(at / size)) pages.push(div('labels'));
    const k = at % size;
    const box = div(`label${w < 80 ? ' small' : ''}`);
    Object.assign(box.style, place(kind, k));
    box.append(div('addr', p.addr), div('to', /(귀하|귀중|앞)$/.test(p.to) ? p.to : `${p.to} 귀하`), ...(withTel && p.tel ? [div('tel', p.tel)] : []), div('zip', p.zip));
    pages[Math.floor(at / size)].append(box);
  });
  return pages;
}
/** 우체국에 주는 엑셀의 칸: [이름, 값, 너비]. 우체국 양식이 따로 있으면 여기만 고칩니다. */
const POST_COLUMNS = [['받는 사람', 'to', 30], ['우편번호', 'zip', 10], ['주소', 'addr', 60], ['전화번호', 'tel', 16]];
export function addressSheet(list) {
  const ws = window.XLSX.utils.aoa_to_sheet([POST_COLUMNS.map(([t]) => t), ...list.map((p) => POST_COLUMNS.map(([, k]) => p[k]))]);
  ws['!cols'] = POST_COLUMNS.map(([, , wch]) => ({ wch }));
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, '우편 주소');
  return new Uint8Array(window.XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}
