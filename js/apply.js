// 게시판 신청 글 읽기와 북마클릿으로 받기.
import { CONFIG } from './config.js';
import { TYPES } from './certs.js';
import { METHODS } from './delivery.js';

/** 주민등록번호로 보이는 숫자는 앞 7자리만 남기고 가립니다. */
export const hideRrn = (s) => String(s).replace(/(?<!\d)(\d{6})\s*[-–—]?\s*([1-8])\s*\d{6}(?!\d)/g, '$1-$2******');

const LABELS = {
  church: ['교회명', '교회이름', '교회'], presbytery: ['노회명', '소속노회', '노회'], name: ['대상자성명', '대표자성명', '대표자', '담임목사', '성명', '이름'],
  churchAddr: ['교회소재지', '소재지', '교회주소'], addr: ['본인주소', '자택주소', '주소'], role: ['직위', '직분'], rrn: ['주민등록번호', '주민번호', '생년월일'],
  types: ['신청증명서', '증명서종류', '증명종류', '신청종류', '종류'], purpose: ['용도', '제출처', '사용용도'], copies: ['부수', '통수'],
  method: ['수신방법', '받는방법', '수령방법', '발급방법', '발송방법', '수신형태', '발급형태'], postAddr: ['우편주소', '우편물주소', '받을주소', '받는주소', '배송지', '수령주소', '우편받을주소'], zip: ['우편번호'],
  to: ['받는사람', '받는분', '수령인', '수신인', '신청인', '신청자'], tel: ['연락처', '휴대전화', '휴대폰', '핸드폰', '전화번호', '전화'], email: ['이메일', '메일', 'email', 'e-mail'], fax: ['팩스', '팩스번호', 'fax'], sex: ['성별'],
};

/** 'PDF파일(사본)'과 'PDF파일(게시판댓글)(사본)'은 게시판, 'PDF파일(이메일)(사본)'은 이메일로 보냅니다. */
function methodsIn(value) {
  const got = new Set();
  for (const part of value.split(/[,/·;+\n]|\s및\s/)) {
    for (const m of METHODS) if (part.includes(m.replace('이메일', '메일'))) got.add(m);
    if (/댓글/.test(part) || (/pdf/i.test(part) && !/메일/.test(part))) got.add('게시판');
  }
  return METHODS.filter((m) => got.has(m));
}

export function parseApplication(raw) {
  const text = hideRrn(raw);
  const found = {};
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\u00a0/g, ' '));
  const keyOf = (l) => l.replace(/^\s*(?:\d+[.)]|[①-⑳\-·*▶■○●])\s*/, '').replace(/[\s()*:：]/g, '').toLowerCase();
  const isLabel = (l) => Object.values(LABELS).some((names) => names.includes(keyOf(l)));
  lines.forEach((l, i) => {
    // '교회명 : 값', 표를 긁은 '교회명<탭>값', '교회명   값', 이름과 값이 다른 줄에 있는 모양을 모두 읽는다.
    let m = l.match(/^(.{1,24}?)\s*[:：]\s*(.+?)\s*$/) || l.trimStart().match(/^(.{1,24}?)(?:\s*\t\s*|\s{2,})(.+?)\s*$/);
    if (!m || !isLabel(m[1])) m = l.trim().match(/^(\S{3,12})\s+(.+)$/);
    if ((!m || !isLabel(m[1])) && isLabel(l)) {
      const next = lines.slice(i + 1).find((x) => x.trim()) || '';
      const type = LABELS.types.includes(keyOf(l)) && TYPES.some((t) => next.trim().startsWith(t)); // '대표자'는 칸 이름이면서 증명서 이름
      m = type ? [l, l, next.trim()] : next && !isLabel(next) && !isLabel(next.split(/[:：\t]|\s{2,}/)[0]) ? [l, l, next.replace(/^\s*[:：]/, '').trim()] : null;
    }
    if (!m) return;
    const label = keyOf(m[1]);
    for (const [k, names] of Object.entries(LABELS)) {
      const rank = names.indexOf(label);
      if (rank >= 0 && (!found[k] || rank < found[k].rank)) found[k] = { rank, v: m[2].replace(/\s+/g, ' ').trim() };
    }
  });
  const out = Object.fromEntries(Object.entries(found).map(([k, f]) => [k, f.v]));
  const src = out.types || text.split('\n').filter((l) => /증명서/.test(l)).join(' ');
  out.types = TYPES.filter((t) => (out.types ? src.includes(t) : new RegExp(`${t}\\s*증명`).test(src)));
  out.email = out.email?.match(/[^\s<>,;]+@[^\s<>,;]+/)?.[0] || '';
  out.methods = methodsIn(out.method || text.split('\n').filter((l) => /pdf\s*파일/i.test(l)).join(','));
  if (!out.methods.length && out.email) out.methods = ['이메일'];
  if (out.name) out.name = out.name.replace(/\s*(?:담임|부|원로|은퇴)?\s*(?:목사|장로|전도사|강도사|선교사|집사|권사)님?$/, '');
  if (out.rrn) {
    const d = out.rrn.match(/^\s*(?:19|20)?(\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})(?!\d)/); // 생년월일
    out.rrn = d ? d[1] + d[2].padStart(2, '0') + d[3].padStart(2, '0') : out.rrn.replace(/\D/g, '').slice(0, 7);
  }
  out.count = Object.keys(found).length;
  return { text, ...out };
}

/** 카톡이나 메모처럼 칸 이름 없이 쓴 글에서 알아볼 수 있는 것만 뽑습니다. 사람이 확인하고 고치는 것을 전제로 합니다. */
export function guess(raw) {
  const a = parseApplication(raw); const t = a.text; const pick = (re) => t.match(re)?.[1] || '';
  const who = [...t.matchAll(/([가-힣]{2,4})\s*((?:담임|부|원로|은퇴)?\s*(?:목사|강도사|전도사|선교사|장로))/g)].find((m) => !/^(담임|위임|원로|은퇴|임시|소속|교회)$|교회|노회/.test(m[1]))
    || [...t.matchAll(/(?:목사|강도사|전도사|선교사)\s+([가-힣]{2,4})(?![가-힣])/g)].map((m) => [m[0], m[1], ''])[0];
  const six = [...t.matchAll(/(?<!\d)(\d\d(\d\d)(\d\d))(?:\s*[-–]\s*([1-8])(?:\*+)?)?(?!\d)/g)].find((m) => Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31);
  return { ...a, church: a.church || pick(/([가-힣A-Za-z0-9]+교회)/), presbytery: a.presbytery || pick(/([가-힣]+노회)/), name: a.name || who?.[1] || '', role: a.role || (who?.[2] || '').replace(/\s/g, '').replace(/^목사$/, ''),
    types: TYPES.filter((x) => a.types.includes(x) || (/증명/.test(t) && new RegExp(`${x}\\s*(?=증명|[,·/+]|와|과|및|하고|랑)`).test(t))),
    copies: (a.copies || pick(/(\d+)\s*[부통](?![가-힣])/)).replace(/\D/g, ''), tel: a.tel || pick(/(?<!\d)(0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4})(?!\d)/), email: a.email || pick(/([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/),
    rrn: a.rrn || (six ? six[1] + (six[4] || '') : ''), methods: a.method ? a.methods : methodsIn(t) };
}

/** 북마크에는 창을 열고 js/collect.js 를 부르는 일만 담습니다. 창은 누른 순간에 열어야 막히지 않으므로 먼저 엽니다. */
export function bookmarklet(appUrl) {
  const code = `(()=>{const o=${JSON.stringify(new URL(appUrl).origin)},w=window.open(${JSON.stringify(appUrl)}+'#receive-'+Date.now(),'kosinCert');`
    + `const r=new Promise(k=>addEventListener('message',e=>{if(e.origin===o&&e.source===w&&e.data==='kosin-ready')k()}));`
    + `import(${JSON.stringify(new URL('js/collect.js', appUrl).href)}).then(m=>m.collect(w,o,r)).catch(()=>alert('증명서 프로그램을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.'))})()`;
  return `javascript:${encodeURIComponent(code)}`;
}

/** 내용은 주소(URL)에 싣지 않고 창 사이로만 받습니다. 보낸 곳이 등록된 홈페이지일 때만 씁니다. */
export function listen(onApply, onList) {
  const ready = () => {
    if (!location.hash.startsWith('#receive') || !window.opener) return;
    history.replaceState(null, '', location.pathname);
    for (const o of CONFIG.boardOrigins) window.opener.postMessage('kosin-ready', o);
  };
  window.addEventListener('message', (e) => {
    if (!CONFIG.boardOrigins.includes(e.origin) || e.source !== window.opener) return;
    if (e.data?.type === 'kosin-list' && Array.isArray(e.data.items)) {
      const s = (v, n) => String(v || '').slice(0, n);
      onList(e.data.items.slice(0, 100).map((x) => ({ kind: '게시판', text: hideRrn(s(x?.text, 20000)), source: s(x?.url, 300), title: s(x?.title, 100), no: s(x?.no, 7).replace(/\D/g, ''), when: s(x?.when, 40), replied: Boolean(x?.replied) })).filter((x) => x.text && CONFIG.boardOrigins.some((o) => x.source.startsWith(`${o}/`))), { failed: Number(e.data.failed) || 0, start: e.data.start !== false, more: Boolean(e.data.more) });
      return;
    }
    if (e.data?.type !== 'kosin-apply' || typeof e.data.text !== 'string') return;
    onApply(e.data.text.slice(0, 20000), String(e.data.url || '').slice(0, 300));
  });
  window.addEventListener('hashchange', ready);
  ready();
}
