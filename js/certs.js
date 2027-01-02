// 증명서 8종의 내용. 줄 번호(row)는 '국문증명서(8종)' 엑셀의 행과 같습니다.

const CHURCH = { key: 'church', label: '교회명' };
const CHURCH_ADDR = { key: 'churchAddr', label: '교회 소재지' };
const NAME = { key: 'name', label: '성명(대표자)' };
const SEX = { key: 'sex', label: '성별', options: ['남', '여'] };
const ADDR = { key: 'addr', label: '본인 주소' };
const RRN = { key: 'rrn', label: '주민등록번호 앞 7자리' };
const ROLE = { key: 'role', label: '직위' };
const PRESBYTERY = { key: 'presbytery', label: '소속노회' };

const L = {
  name: '성         명 :', sex: '성         별 :', addr: '주         소 :',
  presbytery: '소 속 노 회 :', work: '시 무 교 회 :', role: '직         위 :',
};
const rrnRow = (row, d) => ({ row, full: `주 민 등 록 번 호 : ${d.rrnText}` });
const nameRow = (row, d) => ({ row, label: L.name, value: d.name, label2: L.sex, value2: d.sex });

export const CERTS = {
  소속: {
    title: '소  속  증  명  서', file: '소속증명서',
    fields: [CHURCH, CHURCH_ADDR, NAME, RRN, ROLE, PRESBYTERY],
    rows: (d) => [
      { row: 10, label: '교   회   명 :', value: d.churchFull },
      { row: 12, label: '소   재   지 :', value: d.churchAddr },
      { row: 14, label: '대   표   자 :', value: d.name },
      rrnRow(16, d),
      { row: 18, label: L.role, value: d.role },
      { row: 20, label: L.presbytery, value: d.presbyteryFull },
    ],
    statement: () => ({ row: 25, text: '위의 교회는 본 총회에 소속인 사실을 증명함.' }),
  },
  재직: {
    title: '재  직  증  명  서', file: '재직증명서',
    fields: [NAME, SEX, ADDR, RRN, PRESBYTERY, CHURCH, ROLE],
    rows: (d) => [
      nameRow(10, d),
      { row: 12, label: L.addr, value: d.addr },
      rrnRow(14, d),
      { row: 16, label: L.presbytery, value: d.presbyteryFull },
      { row: 18, label: L.work, value: d.churchFull },
      { row: 20, label: L.role, value: d.role },
    ],
    statement: () => ({ row: 25, text: '위의 사람은 위와 같이 재직 중인 사실을 증명함.' }),
  },
  대표자: {
    title: '대  표  자  증  명  서', file: '대표자증명서',
    fields: [NAME, SEX, ADDR, RRN, PRESBYTERY, CHURCH, ROLE],
    rows: (d) => CERTS.재직.rows(d),
    statement: () => ({ row: 25, text: '위 사람은 위 교회의 대표자인 사실을 증명함.' }),
  },
  직인: {
    title: '교  회  직  인  증  명  서', file: '직인증명서',
    fields: [CHURCH, CHURCH_ADDR, NAME, ROLE, PRESBYTERY, { key: 'churchSeal', label: '교회 직인 그림', type: 'image' }],
    churchSeal: true,
    rows: (d) => [
      { row: 17, label: '교   회   명 :', value: d.churchFull },
      { row: 19, label: '소   재   지 :', value: d.churchAddr },
      { row: 21, label: '대   표   자 :', value: d.name, label2: `직        위 : ${d.role}`, x2: 349.5 },
      { row: 23, label: L.presbytery, value: d.presbyteryFull },
    ],
    statement: () => ({ row: 26, text: '위의 날인된 직인은 위 교회에서 사용하는 직인임을 증명함.' }),
    dateRow: 29,
  },
  경력: {
    title: '목  회  경  력  증  명  서', file: '경력증명서',
    fields: [NAME, SEX, ADDR, RRN, { key: 'career', label: '경력', type: 'career' }],
    rows: (d) => [
      nameRow(10, d),
      { row: 12, label: L.addr, value: d.addr },
      rrnRow(14, d),
      { row: 16, label: '경         력 :', value: '' },
      ...d.career.map((c, i) => ({ row: 17.4 + i * careerStep(d.career.length), career: c })),
    ],
    statement: () => ({ row: 25, text: '위 경력 사항이 사실임을 증명함.' }),
  },
  안수: {
    title: '안  수  증  명  서', file: '안수증명서',
    fields: [NAME, { key: 'ordTitle', label: '안수 직위', default: '목사' }, RRN,
      { key: 'ordDate', label: '안수일', placeholder: '2001년 4월 10일' }, { key: 'ordPresbytery', label: '임직노회' }],
    rows: (d) => [
      { row: 10, label: L.name, value: d.name },
      { row: 12, label: L.role, value: d.ordTitle },
      rrnRow(14, d),
      { row: 16, label: '안   수   일 :', value: d.ordDate },
      { row: 18, label: '임 직 노 회 :', value: d.ordPresbyteryFull },
    ],
    statement: () => ({ row: 24, text: '위 사람은 위와 같이 안수 받았음을 증명함.' }),
  },
  사례비: {
    title: '사  례  비  증  명  서', file: '사례비증명서',
    fields: [NAME, SEX, ADDR, RRN, PRESBYTERY, CHURCH, ROLE,
      { key: 'payYear', label: '사례비 연도', placeholder: '2026' }, { key: 'payAmount', label: '사례비 금액(원)', placeholder: '30,000,000' }],
    rows: (d) => CERTS.재직.rows(d),
    statement: (d) => ({ row: 24, text: `위 사람은 위 교회의 ${d.role}로서 ${d.payYear}년 사례비로 ${d.payAmount}원을 지급 받았음을 증명함.` }),
  },
  사실: {
    title: '사  실  증  명  서', file: '사실증명서',
    fields: [NAME, RRN, CHURCH, ROLE, { key: 'fact', label: '증명 내용', type: 'textarea' }],
    rows: (d) => [
      { row: 10, label: L.name, value: d.name },
      rrnRow(12, d),
      { row: 14, label: '교   회   명 :', value: d.churchFull },
      { row: 16, label: L.role, value: d.role },
      { row: 18, label: '증 명 내 용 :', value: d.fact, maxLines: 5 },
    ],
    statement: () => ({ row: 25, text: '위의 내용이 사실임을 증명함.' }),
  },
};

export const MAX_CAREER = 10;
const careerStep = (n) => Math.min(1, 6.4 / Math.max(n, 1));

export const TYPES = Object.keys(CERTS);

/** 고른 종류에 필요한 칸을 겹치지 않게 모읍니다. */
export function fieldsFor(types) {
  const seen = new Map();
  for (const t of types) for (const f of CERTS[t].fields) if (!seen.has(f.key)) seen.set(f.key, f);
  return [...seen.values()];
}

const clean = (v) => String(v ?? '').trim();
export const churchFull = (v) => {
  let s = clean(v).replace(/^대한예수교장로회\s*/, '');
  if (!s) return '';
  if (!s.endsWith('교회')) s += '교회';
  return `${DENOM} ${s}`;
};
export const DENOM = '대한예수교장로회';
/** 앞의 「대한예수교장로회」와 바로 뒤의 「(고신)」을 뺍니다. */
export const withoutDenom = (v) => clean(v).replace(/^대한예수교장로회\s*(?:\([^)]*\)\s*)?/, '');
/** 증명서에 찍을 교회 이름. 직접 적은 이름(churchPrint)은 한 글자도 바꾸지 않습니다. */
export const printedChurch = (form) => clean(form.churchPrint) || (form.noDenom ? withoutDenom(churchFull(form.church)) : churchFull(form.church));
export const presbyteryFull = (v) => { const s = clean(v); return s && !s.endsWith('노회') ? `${s}노회` : s; };

/** 숫자만 뽑아 앞 7자리까지만 남깁니다. */
export const rrnHead = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 7);
/** 생년월일 여섯 자리만 있으면 일곱째 숫자는 1로 봅니다. */
export const rrnOrOne = (v) => { const d = rrnHead(v); return d.length === 6 ? `${d}1` : d; };
export const maskRrn = (v) => { const d = rrnHead(v); return d.length === 7 ? `${d.slice(0, 6)}-${d[6]}******` : d.length === 6 ? `${d}-*******` : ''; };
export const fullRrn = (v) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length === 13 ? `${d.slice(0, 6)}-${d.slice(6)}` : ''; };

/** 신청 글이나 주소록에서 가져온 위임목사와 전임목사는 담임목사로 바꿉니다. 부목사 등 다른 직위는 그대로 둡니다. 화면에서 직접 고친 직위에는 쓰지 않습니다. */
export const roleName = (v) => clean(v).replace(/(?<![가-힣])(?:위임|전임)\s*목사(?:님)?(?![가-힣])/g, '담임목사');

/** 화면에 적은 값을 증명서에 찍을 값으로 바꿉니다. 전체 번호는 rrnFull 을 줄 때만 씁니다. */
export function prepare(form, { rrnFull = '' } = {}) {
  const d = {};
  for (const k of ['church', 'churchAddr', 'name', 'sex', 'addr', 'role', 'presbytery', 'ordTitle', 'ordDate', 'ordPresbytery', 'payYear', 'payAmount', 'fact']) d[k] = clean(form[k]);
  d.churchFull = printedChurch(form);
  d.presbyteryFull = presbyteryFull(d.presbytery);
  d.ordPresbyteryFull = presbyteryFull(d.ordPresbytery);
  d.rrnMasked = maskRrn(form.rrn);
  d.rrnText = (rrnFull && fullRrn(rrnFull)) || d.rrnMasked;
  d.career = (form.career || []).filter((c) => c.from || c.to || c.what);
  return d;
}

/** 빠진 칸의 이름을 돌려줍니다. */
export function missing(type, form) {
  return CERTS[type].fields.filter((f) => {
    if (f.type === 'image') return !form[f.key];
    if (f.type === 'career') return !(form.career || []).some((c) => c.from && c.what);
    if (f.key === 'church') return !printedChurch(form);
    if (f.key === 'rrn') return rrnHead(form.rrn).length !== 7;
    return !clean(form[f.key]);
  }).map((f) => f.label);
}
