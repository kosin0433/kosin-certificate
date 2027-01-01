// 웹교회관리에서 내려받은 주소록을 읽어 꼭 필요한 칸만 남깁니다.
// 전화번호(개인), 장로·집사 등 증명서에 쓰지 않는 사람의 자료는 남기지 않습니다.
const clean = (v) => String(v ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

async function toRows(file) {
  const buf = await file.arrayBuffer();
  const head = new TextDecoder().decode(buf.slice(0, 600));
  if (/<(meta|table|html|style)/i.test(head)) { // .xls 이름이지만 속은 HTML 표
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(buf), 'text/html');
    return [...doc.querySelectorAll('tr')].map((tr) => [...tr.cells].map((c) => clean(c.textContent)));
  }
  const csv = /\.csv$/i.test(file.name);
  const wb = csv ? window.XLSX.read(new TextDecoder().decode(buf), { type: 'string', raw: true }) : window.XLSX.read(buf);
  return window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }).map((r) => r.map(clean));
}

export function parseRows(rows) {
  const at = rows.findIndex((r) => r.includes('교회명') && r.includes('노회'));
  if (at < 0) throw new Error("주소록에서 '노회', '교회명' 칸을 찾지 못했습니다.");
  const h = rows[at];
  const col = (n, from = 0) => h.indexOf(n, from);
  const person = col('섬기는 분');
  const c = { noh: col('노회'), name: col('교회명'), pastor: col('담임목사'), tel: col('전화번호'), fax: col('팩스'), zip: col('우편번호'), addr: col('주소'),
    person, duty1: col('직분1'), duty2: col('직분2'), home: person < 0 ? -1 : col('주소', person), homeZip: person < 0 ? -1 : col('우편번호', person) };
  const get = (r, i) => (i < 0 ? '' : r[i] || '');
  const map = new Map();
  for (const r of rows.slice(at + 1)) {
    const name = get(r, c.name);
    if (!name) continue;
    const key = `${get(r, c.noh)}|${name}|${get(r, c.addr)}`;
    if (!map.has(key)) {
      map.set(key, { name, presbytery: get(r, c.noh), pastor: get(r, c.pastor), tel: get(r, c.tel), fax: get(r, c.fax).replace(/\(F\)$/i, ''), zip: get(r, c.zip), addr: get(r, c.addr), people: [] });
    }
    const who = get(r, c.person);
    const duty = get(r, c.duty1);
    if (who && /목사|강도사|전도사/.test(duty)) {
      const p = { name: who, role: get(r, c.duty2) || duty, addr: get(r, c.home), zip: get(r, c.homeZip) };
      const list = map.get(key).people;
      if (!list.some((x) => x.name === p.name && x.role === p.role)) list.push(p);
    }
  }
  return [...map.values()];
}
export const parseAddressBook = async (file) => parseRows(await toRows(file));

const norm = (s) => clean(s).replace(/^대한예수교장로회/, '').replace(/\s/g, '').replace(/교회$/, '');
const normP = (s) => clean(s).replace(/\s/g, '').replace(/노회$/, '');
/** 교회명(필수)과 노회·대표자(있으면)로 찾습니다. 이름이 똑같은 교회를 앞에 둡니다. */
export function search(book, { church, presbytery = '', name = '' }) {
  const q = norm(church || '');
  if (!q) return [];
  const score = (b) => (norm(b.name) === q ? 4 : 0) + (presbytery && normP(b.presbytery) === normP(presbytery) ? 2 : 0) + (name && b.pastor === clean(name) ? 1 : 0);
  return book.filter((b) => norm(b.name).includes(q)).sort((a, b) => score(b) - score(a)).slice(0, 12);
}
