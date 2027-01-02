// 카톡이나 메모처럼 칸 이름 없이 쓴 글에서 신청 내용을 알아냅니다. 글은 이 창 안에서만 읽고 밖으로 보내지 않습니다.
// 글에 없어서 주소록이나 짐작으로 채운 칸은 why 에 까닭을 적어, 사람이 보고 확인할 수 있게 합니다.
import { TYPES, roleName } from './certs.js';
import { METHODS } from './delivery.js';
import { parseApplication } from './apply.js';
import { churchKey, presbyteryKey } from './keys.js';

const TITLE = '(?:담임|부|원로|은퇴|위임|전임|임시|협동|교육|기관|선교)?\\s*(?:목사|강도사|전도사|선교사)';
const OTHER = '장로|집사|권사|사모|간사|사무장|사무원|성도|청년|실장|국장|과장|직원';
const SURNAME = '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용라나봉사부태피';
// 이름처럼 보이지만 이름이 아닌 말
const NOT_NAME = /^(안녕|감사|부탁|신청|소속|재직|대표|직인|경력|안수|사례|사실|증명|발급|전화|우편|팩스|이메일|메일|기부|은행|연말|주소|주민|서류|제출|필요|보내|원본|사본|오늘|내일|이번|지난|주세요|전도|강도|선교|담임|위임|전임|원로|은퇴|임시|교회|노회|총회|고신|생년|성함|성명|이름|연락|용도|부수|한부|한통|두부|두통|세부|세통|하나|이고|이며|입니|인데|인터|정도|고맙|수고|양식|문의|여기|저희|우리|기타|조회|등기|전체|번호|방법|급하|급히|성도|사모|간사|장로|집사|권사|하나|소득|세무|구청|시청|학교|법원|공단|보험|대출|비자|여권|차량|장학|제가|제출|이상|아래|위의|사무|남편|아내|모두|각각|주일|주중|우체국|월요|화요|수요|목요|금요|토요|일요)/;
const isName = (w) => !NOT_NAME.test(w) && !new RegExp(`(?:${OTHER}|목사|강도사|전도사|선교사)$`).test(w);
const COUNT = { 한: 1, 하나: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 석: 3, 네: 4, 넷: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
const NUM = '(\\d{1,2}|한|하나|두|둘|세|셋|석|네|넷|넉|다섯|여섯|일곱|여덟|아홉|열)';
const num = (v) => String(COUNT[v] || Number(v));
const PURPOSE = ['연말정산', '기부금영수증', '기부금 영수증', '기부금납입증명서', '기부금', '고유번호증', '건강보험', '국민연금', '대출', '비자', '여권', '장학금', '세무서', '주택청약', '청약', '통장 개설', '통장개설', '통장', '은행', '등기소', '법원', '학교', '유치원', '어린이집', '시청', '구청', '군청', '주민센터', '보험', '차량', '취업', '이직', '유학', '해외선교', '선교비', '병원', '소득공제', '세금', '임대', '부동산', '소방', '전기요금', '인터넷'];
const REGION = '서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|충청|전북|전남|전라|경북|경남|경상|제주';
const squash = (s) => String(s || '').replace(/\s/g, '');
const withChurch = (n) => (/교회$/.test(n) ? n : `${n}교회`);

function phones(t) {
  const out = { tel: '', fax: '' };
  const all = [...t.matchAll(/(?<![\d-])(0\d{1,2})[-.\s)]{0,2}(\d{3,4})[-.\s]?(\d{4})(?!\d)/g)];
  for (const m of all) {
    const before = t.slice(Math.max(0, m.index - 12), m.index).split(/[\n,/]/).pop(); const after = t.slice(m.index + m[0].length, m.index + m[0].length + 8);
    const v = `${m[1]}-${m[2]}-${m[3]}`;
    const isFax = /(팩스|fax|F\s*[.:)]?\s*$)/i.test(before) || /^\s*[([]?\s*(?:으로|로)?\s*(팩스|fax)/i.test(after);
    if (isFax) out.fax ||= v; else if (/^01/.test(m[1]) || !/팩스|fax/i.test(t) || all.length > 1) out.tel ||= v; else out.fax ||= v;
  }
  return out;
}
function birth(t, year) {
  const ok = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= year - 110 && y <= year - 15;
  const two = (n) => String(n).padStart(2, '0');
  const give = (y, m, d, g) => two(y % 100) + two(m) + two(d) + (g || '');
  for (const m of t.matchAll(/(?<!\d)(\d\d)(\d\d)(\d\d)\s*[-–—]\s*([1-8])(?:[\d*xX●]*)?(?!\d)/g)) if (Number(m[2]) <= 12 && Number(m[3]) <= 31 && Number(m[2]) && Number(m[3])) return m[1] + m[2] + m[3] + m[4];
  for (const m of t.matchAll(/(?<!\d)(19\d\d|20\d\d)\s*[-.\/년]?\s*(\d{1,2})\s*[-.\/월]?\s*(\d{1,2})(?!\d)/g)) if (ok(+m[1], +m[2], +m[3])) return give(+m[1], +m[2], +m[3], +m[1] >= 2000 ? '3' : '');
  for (const m of t.matchAll(/(?<![\d.\-/])(\d\d)\s*(?:[-.\/년]\s*(\d{1,2})\s*[-.\/월]\s*(\d{1,2})|(\d\d)(\d\d))(?![\d-])/g)) {
    const [a, b, c] = [+m[1], +(m[2] || m[4]), +(m[3] || m[5])];
    if (ok(a > year % 100 ? 1900 + a : 2000 + a, b, c)) return give(a, b, c, a > year % 100 ? '' : '3');
  }
  return '';
}
function typesIn(t) {
  const end = `\\s*(?:[,·/+&.)]|와|과|및|하고|이랑|랑|\\d|각|${NUM}\\s*(?:부|통|장|매)|부탁|요청|신청|발급|필요|떼|해\\s*주|보내|$)`;
  return TYPES.filter((x) => new RegExp(`${x}\\s*(?:납입|지급)?\\s*(?:증명|확인서)`).test(t) || (x !== '사실' && new RegExp(`(?<![가-힣])${x}(?=${end})`, 'm').test(t)));
}
function copiesIn(t, types) {
  const unit = '\\s*(?:부|통|장|매)(?=씩|만|을|를|로|이|요|정|$|[^가-힣])';
  const each = types.map((x) => [x, t.match(new RegExp(`${x}[가-힣]*\\s*(?:각\\s*)?${NUM}${unit}`))?.[1] || t.match(new RegExp(`${x}(?:증명서?)?\\s*(\\d{1,2})(?=\\s*(?:,|와|과|그리고|\\n|$|메일|이메일|팩스|우편))`))?.[1]]).filter(([, n]) => n);
  if (each.length === 1 && types.length === 1) return num(each[0][1]);
  if (each.length > 1 && new Set(each.map(([, n]) => num(n))).size > 1) return each.map(([x, n]) => `${x} ${num(n)}`).join(', ');
  const m = t.match(new RegExp(`(?<![\\d가-힣])${NUM}${unit}`)) || t.match(new RegExp(`(?:증명서?|각|총|소속|재직|대표자|직인)\\s*${NUM}${unit}`));
  return m ? num(m[1]) : '';
}
function purposeIn(t) {
  const bad = /^(사|내|비|이|적|인|허|활|유|무|공|전|개인|일반|이메일|메일|팩스|우편|보관|인쇄|PDF|증명서|서류|언제|발급|신청|제출|구입|사용|확인|개설|빨리|급하게)$/i;
  const tidy = (s) => s.trim().replace(/^(?:그리고|이번에|혹시|용도는|용도|제출처는?|저희|우리|이|그|저)\s+/, '').replace(/(?:에서|에다|에게|에|으로|로|을|를|은|는|이|가)$/, '').trim();
  let m = t.match(/(?:용도|제출처|사용처|제출할 곳)\s*(?:는|은|:|：|-)?\s*([^\n,.]{2,20}?)(?:\s*(?:입니다|이에요|예요|이고|이며|임|용|제출|요))?\s*(?=[\n,.]|$)/);
  if (m && !/^(?:로|으로)/.test(m[1])) return tidy(m[1]);
  m = t.match(/(?<![가-힣])([가-힣]{2,})\s?(신청|발급|구입|개설|가입|등록|갱신|연장|변경|이전)용/); if (m && !/증명서?$/.test(m[1])) return `${m[1]} ${m[2]}`;
  m = t.match(/([가-힣A-Za-z]+)\s*(?:제출용|제출|용도)/); if (m && !bad.test(tidy(m[1])) && tidy(m[1]).length > 1) return tidy(m[1]);
  m = [...t.matchAll(/(?<![가-힣])([가-힣]{2,})용(?=\s|[,.)]|으로|입|이|$)/g)].find((x) => !bad.test(x[1]) && !/[사내비적인허]$/.test(x[1])); if (m) return m[1];
  return PURPOSE.filter((p) => t.includes(p)).sort((a, b) => b.length - a.length)[0] || '';
}
function methodsFrom(t, { email, fax, addr }) {
  const not = (w) => new RegExp(`(?:${w})\\S{0,2}\\s*(?:말고|아니|안\\s*되|안\\s*됩|없)`, 'i').test(t);
  const has = { 이메일: '이메일|메일|이멜|e-?mail', 팩스: '팩스|fax', 우편: '우편(?!번호)|우체국|택배|등기(?!소|용|부|를 위)', 게시판: '게시판|댓글' };
  const got = new Set(Object.entries(has).filter(([, w]) => new RegExp(w, 'i').test(t) && !not(w)).map(([k]) => k));
  if (email && !not(has.이메일)) got.add('이메일');
  if (fax) got.add('팩스');
  if (!got.size && addr) got.add('우편');
  return METHODS.filter((m) => got.has(m));
}

/**
 * book: 주소록 교회 목록, records: 전에 발급한 사람 [{n, c, p, h(앞 7자리), r(직위), from}] 새것부터. 둘 다 없어도 됩니다.
 * 나온 값은 사람이 확인하고 고치는 것을 전제로 합니다.
 */
export function guess(raw, { book = [], records = [], year = new Date().getFullYear() } = {}) {
  const a = parseApplication(raw); const why = {};
  // 글 한 줄이 칸처럼 잘못 읽힌 것은 버리고 아래에서 다시 찾습니다.
  const good = { name: /^[가-힣]{2,5}$/, church: /^\S{2,20}$/, presbytery: /^\S{2,10}$/, role: /^[가-힣 ]{2,8}$/, purpose: /^[^,.]{1,24}$/, rrn: /^\d{6,7}$/, zip: /^\d{5}$/, to: /^[가-힣 ]{2,14}$/, copies: /^\D{0,3}\d{1,2}\D{0,3}$/ };
  for (const [k, re] of Object.entries(good)) if (a[k] && !re.test(k === 'name' ? (a[k] = squash(a[k])) : a[k])) a[k] = '';
  const t = a.text.replace(/\u00a0/g, ' ').replace(/[“”"'`]/g, '');
  const email = a.email || t.match(/[\w.+-]+\s?@\s?[\w-]+(?:\.[\w-]+)+/)?.[0].replace(/\s/g, '') || '';
  const plain = t.replace(/[\w.+-]+\s?@\s?[\w-]+(?:\.[\w-]+)+/g, ' ');
  const ph = phones(plain);
  const noPhone = plain.replace(/(?<![\d-])0\d{1,2}[-.\s)]{0,2}\d{3,4}[-.\s]?\d{4}(?!\d)/g, ' ');
  const addr = a.postAddr || noPhone.match(new RegExp(`(?:${REGION})[가-힣]*\\s+(?:[가-힣]+(?:시|군|구|읍|면|동|리)\\s+)*[가-힣0-9]+(?:로|길|동|리)\\s*\\d*(?:번?길)?\\s*\\d+(?:-\\d+)?(?:\\s*\\([^)\\n]*\\))?(?:[ ,]*[가-힣A-Za-z0-9]+(?:아파트|빌딩|빌라|타워|상가))?(?:[ ,]*\\d+동)?(?:[ ,]*\\d+[호층])*(?:\\s*\\([^)\\n]*\\))?`))?.[0].trim() || '';
  const zip = a.zip || (addr || /우편/.test(t) ? noPhone.match(/(?<!\d)\d{5}(?!\d)/)?.[0] : '') || '';
  const body = addr ? noPhone.replace(addr, ' ') : noPhone; // 주소 속의 동네 이름을 교회나 사람으로 읽지 않게

  // 노회
  const pKeys = [...new Set([...book.map((x) => x.presbytery), ...records.map((x) => x.p)].map(presbyteryKey).filter((k) => k.length > 1))].sort((x, y) => y.length - x.length);
  const flat = squash(body);
  let presbytery = a.presbytery || '';
  if (!presbytery) { const k = pKeys.find((x) => flat.includes(`${x}노회`)); presbytery = k ? `${k}노회` : (body.match(/([가-힣]{2,6})\s?노회/)?.[1] || '').replace(/^(소속|우리|저희)$/, ''); if (presbytery && !/노회$/.test(presbytery)) presbytery += '노회'; }
  const pk = presbyteryKey(presbytery);

  // 이름과 직위
  const clean = (n) => n.replace(/^(?:교회|노회)/, '');
  const titled = [...body.matchAll(new RegExp(`(?<![가-힣])([${SURNAME}][가-힣]{1,3}|[가-힣]\\s[가-힣]\\s[가-힣]|[가-힣]\\s[가-힣]{1,2})\\s*(${TITLE})(?![가-힣]*(?:노회|교회|증명))`, 'g')), ...[...body.matchAll(new RegExp(`(${TITLE})\\s*[:：]?\\s+([${SURNAME}][가-힣]{1,3}?)(?=님|입니다|이고|의|,|\\s|$)`, 'g'))].map((m) => [m[0], m[2], m[1]])]
    .map((m) => ({ name: clean(squash(m[1])), role: squash(m[2]) })).filter((x) => x.name.length > 1 && isName(x.name));
  const others = [...body.matchAll(new RegExp(`(?<![가-힣])([${SURNAME}][가-힣]{1,2})\\s*(${OTHER})`, 'g'))].map((m) => ({ name: m[1], role: m[2] })).filter((x) => isName(x.name));
  const receiver = body.match(/(?:받는\s*(?:분|사람)|받으실\s*분|수령인|수신인|신청인|신청자)\s*(?:은|는|[:：])?\s*([가-힣]{2,4})/)?.[1] || ''; // 증명서에 들어갈 분이 아님
  const tokens = body.split(/[\s,./()[\]:：]+/).map((w) => w.replace(/(?:님|입니다|이고요|이고|이며|인데요|이에요|예요|씨|의|은|는)$/, '')).filter(Boolean);

  // 교회: '○○교회'라고 썼으면 그것, 아니면 주소록 이름과 같은 낱말이면서 노회나 사람이 함께 맞는 곳
  const stop = /^(우리|저희|본|그|이|해당|소속|총회|고신|타|각|개|모|지|원하는|다른|담임|저희는|파송|후원|시무|섬기는)$/;
  let church = a.church || '';
  if (!church) {
    const found = [...body.matchAll(/([가-힣A-Za-z0-9]+)\s?교회/g)].map((m) => m[1].replace(/^.*노회(?=.)/, '').replace(/^대한예수교장로회/, '')).filter((n) => n && !stop.test(n) && !/노회$/.test(n));
    if (found.length) church = withChurch(found[0]);
  }
  const people = (x) => [x.pastor, ...(x.people || []).map((p) => p.name)].filter(Boolean).map((n) => squash(n));
  const pOk = (x) => !pk || presbyteryKey(x.presbytery) === pk;
  let at = church ? book.filter((x) => churchKey(x.name) === churchKey(church) && pOk(x)) : [];
  if (!church) {
    const hit = book.filter((x) => { const k = churchKey(x.name); return k.length > 1 && tokens.includes(k) && pOk(x) && (pk || people(x).some((n) => flat.includes(n))); });
    if (new Set(hit.map((x) => churchKey(x.name))).size === 1) { church = withChurch(hit[0].name); at = hit; why.church = '교회라는 말은 없지만 주소록 이름과 같습니다'; }
  }
  const inText = (x) => people(x).filter((n) => n.length > 1 && flat.includes(n));

  let name = a.name || titled[0]?.name || '';
  let role = a.role || titled[0]?.role || '';
  if (!name) { // 직위 없이 이름만 쓴 경우
    const known = [...new Set(at.flatMap(inText))].filter((n) => n.length > 2 || tokens.includes(n));
    const look = new RegExp(`^[${SURNAME}][가-힣]{2}$`);
    const word = tokens.find((w) => look.test(w) && w !== receiver && isName(w) && !/(교회|노회|증명|총회)/.test(w) && w !== churchKey(church) && presbyteryKey(w) !== pk && !others.some((o) => o.name === w));
    if (known.length) [name] = known;
    else if (word) { name = word; why.name = '이름으로 보이는 낱말입니다'; }
  }
  if (new Set(titled.map((x) => x.name)).size > 1 && !a.name) why.name = `여러 분이 적혀 있습니다 (${[...new Set(titled.map((x) => x.name))].join(', ')}). 한 분씩 넣어 주세요`;

  // 교회를 안 썼으면 이름으로 주소록과 전에 발급한 기록에서 찾음. 한 곳일 때만.
  if (!church && name) {
    const spots = [...book.filter((x) => pOk(x) && people(x).includes(name)).map((x) => ({ c: x.name, p: x.presbytery, from: '주소록' })), ...records.filter((r) => squash(r.n) === name && r.c && (!pk || presbyteryKey(r.p) === pk)).map((r) => ({ c: r.c, p: r.p, from: '전에 발급한 기록' }))];
    if (new Set(spots.map((s) => churchKey(s.c))).size === 1) { church = withChurch(spots[0].c); why.church = `${spots[0].from}에서 ${name} 님으로 찾았습니다`; at = book.filter((x) => churchKey(x.name) === churchKey(church) && pOk(x)); if (!presbytery && spots[0].p) { presbytery = spots[0].p; why.presbytery = `${spots[0].from}에서 가져왔습니다`; } }
  }
  if (at.length > 1 && name && at.some((x) => people(x).includes(name))) at = at.filter((x) => people(x).includes(name)); // 이름이 같은 교회가 여럿이면 그 사람이 있는 곳
  const spot = at.length === 1 ? at[0] : null;
  if (!presbytery && spot?.presbytery) { presbytery = spot.presbytery; why.presbytery = '주소록에서 가져왔습니다'; }
  if (!presbytery && church && name) { const r = [...new Set(records.filter((x) => squash(x.n) === name && churchKey(x.c) === churchKey(church) && x.p).map((x) => x.p))]; if (r.length === 1) { [presbytery] = r; why.presbytery = '전에 발급한 기록에서 가져왔습니다'; } }
  if (!presbytery && at.length > 1) why.presbytery = '이름이 같은 교회가 여럿입니다. 노회를 적어 주세요';
  if (!name && spot?.pastor) { name = squash(spot.pastor); role = role || '담임목사'; why.name = '이름이 없어 주소록의 담임목사를 넣었습니다'; why.role = why.name; }
  const mineOld = name && church ? records.filter((x) => squash(x.n) === name && churchKey(x.c) === churchKey(church) && (!presbyteryKey(x.p) || !presbyteryKey(presbytery) || presbyteryKey(x.p) === presbyteryKey(presbytery))) : [];
  if (/^목사$/.test(role) || !role) {
    const old = mineOld.find((x) => x.r)?.r; if (old && old !== role) { role = old; why.role ||= '전에 발급한 증명서에서 가져왔습니다'; }
  }
  if (/^목사$/.test(role) || !role) {
    const mine = spot?.people?.find((p) => squash(p.name) === name); const r = spot && squash(spot.pastor) === name ? '담임목사' : mine?.role || '';
    if (r && r !== role) { role = r; why.role ||= '주소록에서 가져왔습니다'; }
  }

  let rrn = a.rrn || birth(noPhone, year);
  if (name && rrn.length < 7) {
    const old = mineOld.filter((x) => x.h && x.h.startsWith(rrn)); const heads = new Set(old.map((x) => x.h.slice(0, 6)));
    if (heads.size === 1) { rrn = old[0].h; why.rrn = `${old[0].from || '전에 발급한 기록'}에서 가져왔습니다`; } else if (heads.size > 1) why.rrn = '이름과 교회가 같은 분이 둘 이상 있습니다. 증명서를 만들 때 고르실 수 있습니다';
  }
  const types = TYPES.filter((x) => a.types.includes(x) || typesIn(body).includes(x));
  const fax = phones(`팩스 ${a.fax || ''}`).fax || ph.fax; const method = a.method ? a.methods : methodsFrom(t, { email, fax, addr });
  let purpose = a.purpose || purposeIn(body); if (!purpose) { purpose = '기타'; why.purpose = '용도가 없어 기타로 넣었습니다'; }
  let copies = a.copies ? a.copies.replace(/^\D*(\d+)\D*$/, '$1') : copiesIn(body, types); if (!copies) { copies = '1'; why.copies = '부수가 없어 1부로 넣었습니다'; }
  const memo = t.split(/[\n.!~]+/).map((s) => s.trim()).filter((s) => /급(?:해|하|히|함|합|건)|까지|전체\s*번호|뒷자리|번호\s*다\s*나오/.test(s)).join(' / ').slice(0, 200);
  return { ...a, church, presbytery, name, role: roleName(role), types, methods: method, purpose, copies, email, fax, tel: phones(a.tel || '').tel || ph.tel, zip, postAddr: addr, memo, to: a.to || receiver || others.find((o) => o.name !== name)?.name || '', rrn, why };
}

/**
 * 신청 글에 교회나 성명이 없을 때 주소록과 전에 발급한 기록에서 찾습니다. 대표자 성명이 적혀 있으면 그것부터, 다음은 글의 신청인, 끝으로 게시판 작성자를 봅니다.
 * 한 곳뿐이면 found, 여럿이면 picks. by 는 무엇으로 찾았는지. 글에 적힌 것은 바꾸지 않습니다. 모자란 것이 없으면 null.
 */
export function inferWho(a, { title = '', writer = '', book = [], records = [] } = {}) {
  if (a.church && a.name) return null;
  const asker = (a.asker || a.to || '').trim(); const mine = squash(a.name);
  const first = (re) => [asker, title, writer].map((t) => t.match(re)?.[1]).find(Boolean) || '';
  const church = a.church || first(/([가-힣A-Za-z0-9]{1,15}?\s?교회)/); const ck = churchKey(church);
  const pk = presbyteryKey(a.presbytery || first(/([가-힣]{2,6}\s?노회)/));
  const okP = (p) => !pk || !presbyteryKey(p) || presbyteryKey(p) === pk; const okC = (c) => !ck || churchKey(c) === ck;
  const bare = (who) => { const t = squash(who.replace(/[가-힣A-Za-z0-9]+\s?(?:교회|노회)/g, ' ').replace(new RegExp(`\\s*(?:${TITLE}|${OTHER})\\s*님?\\s*$`), '').replace(/[()[\]]/g, ' ')); return /^[가-힣]{2,4}$/.test(t) ? t : ''; };
  const search = (name) => {
    const spots = new Map(); const other = mine && name !== mine; // 대표자가 따로 적혀 있으면 교회만 씀
    const add = (x) => { const k = [churchKey(x.church), presbyteryKey(x.presbytery)].join('|'); if (!spots.has(k)) spots.set(k, other ? { ...x, name: mine, role: '', addr: '' } : x); };
    for (const b of book) if (okP(b.presbytery) && okC(b.name)) {
      const p = (b.people || []).find((x) => squash(x.name) === name);
      if (p || squash(b.pastor) === name) add({ church: withChurch(b.name), presbytery: b.presbytery, name, role: squash(b.pastor) === name ? '담임목사' : roleName(p.role), book: b, addr: p?.addr || '', from: '주소록' });
    }
    const here = (r) => [...spots.values()].some((x) => churchKey(x.church) === churchKey(r.c) && okSame(x.presbytery, r.p));
    for (const r of records) if (squash(r.n) === name && r.c && okP(r.p) && okC(r.c) && !here(r)) add({ church: withChurch(r.c.replace(/^대한예수교장로회\s*(?:\([^)]*\))?\s*/, '')), presbytery: r.p, name, role: roleName(r.r || ''), from: '전에 발급한 기록' });
    return [...spots.values()];
  };
  const whos = [['대표자 성명', a.name || '', mine], ['신청인', asker, bare(asker)], ['작성자', writer.trim(), bare(writer)]].filter(([, t]) => t);
  const give = (list, by) => ({ by, tried, church: ck && !a.church ? withChurch(church) : '', found: list.length === 1 ? list[0] : null, picks: list.length > 1 ? list.slice(0, 10) : [] });
  const tried = whos.map(([k, t]) => `${k} 「${t}」`).join(', ') || '제목'; let many = null;
  for (const [k, t, name] of whos) {
    const list = name ? search(name) : []; const by = `${k} 「${t}」`;
    if (list.length === 1) return give(list, by);
    if (list.length && !many) many = give(list, by);
  }
  if (many) return many;
  const led = ck && !mine ? book.filter((b) => okC(b.name) && okP(b.presbytery) && b.pastor) : []; // 교회만 알면 담임목사
  return give(led.map((b) => ({ church: withChurch(b.name), presbytery: b.presbytery, name: squash(b.pastor), role: '담임목사', book: b, addr: (b.people || []).find((x) => squash(x.name) === squash(b.pastor))?.addr || '', from: '주소록', pastor: true })), '신청 글의 교회 이름');
}
const okSame = (p, q) => !presbyteryKey(p) || !presbyteryKey(q) || presbyteryKey(p) === presbyteryKey(q);
