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
  method: ['수신방법', '받는방법', '수령방법'], postAddr: ['우편주소', '우편물주소', '받을주소', '받는주소', '배송지', '수령주소', '우편받을주소'], zip: ['우편번호'],
  to: ['받는사람', '받는분', '수령인', '수신인', '신청인', '신청자'], tel: ['연락처', '휴대전화', '휴대폰', '핸드폰', '전화번호', '전화'], email: ['이메일', '메일', 'email', 'e-mail'], fax: ['팩스', '팩스번호', 'fax'], sex: ['성별'],
};

export function parseApplication(raw) {
  const text = hideRrn(raw);
  const found = {};
  for (const l of text.split(/\r?\n/)) {
    const m = l.match(/^\s*(?:[\d①-⑳]+[.)]?\s*|[-·*▶■○●]\s*)?([^:：]{1,20}?)\s*[:：]\s*(.+?)\s*$/);
    if (!m) continue;
    const label = m[1].replace(/[\s()]/g, '').toLowerCase();
    for (const [k, names] of Object.entries(LABELS)) {
      const rank = names.indexOf(label);
      if (rank >= 0 && (!found[k] || rank < found[k].rank)) found[k] = { rank, v: m[2] };
    }
  }
  const out = Object.fromEntries(Object.entries(found).map(([k, f]) => [k, f.v]));
  const src = out.types || text.split('\n').filter((l) => /증명서/.test(l)).join(' ');
  out.types = TYPES.filter((t) => (out.types ? src.includes(t) : new RegExp(`${t}\\s*증명`).test(src)));
  out.email = out.email?.match(/[^\s<>,;]+@[^\s<>,;]+/)?.[0] || '';
  const want = (out.method || '').replace(/pdf/gi, '메일');
  out.methods = METHODS.filter((m) => want.includes(m.replace('이메일', '메일')));
  if (!out.methods.length && out.email) out.methods = ['이메일'];
  if (out.rrn) out.rrn = out.rrn.replace(/\D/g, '').slice(0, 7);
  return { text, ...out };
}

export function bookmarklet(appUrl) {
  const origin = new URL(appUrl).origin;
  const f = `(()=>{const O=${JSON.stringify(origin)},s=String(getSelection()),b=document.querySelector('.xe_content,.document_content,.rd_body,.read_body')||document.body,x=(s.length>20?s:b.innerText).slice(0,20000),w=window.open(${JSON.stringify(appUrl)}+'#receive-'+Date.now(),'kosinCert'),h=e=>{if(e.origin===O&&e.source===w&&e.data==='kosin-ready'){removeEventListener('message',h);w.postMessage({type:'kosin-apply',text:x,url:location.origin+location.pathname},O)}};addEventListener('message',h)})()`;
  return `javascript:${encodeURIComponent(f)}`;
}

/** 내용은 주소(URL)에 싣지 않고 창 사이로만 받습니다. 보낸 곳이 등록된 홈페이지일 때만 씁니다. */
export function listen(onApply) {
  const ready = () => {
    if (!location.hash.startsWith('#receive') || !window.opener) return;
    history.replaceState(null, '', location.pathname);
    for (const o of CONFIG.boardOrigins) window.opener.postMessage('kosin-ready', o);
  };
  window.addEventListener('message', (e) => {
    if (!CONFIG.boardOrigins.includes(e.origin) || e.source !== window.opener) return;
    if (e.data?.type !== 'kosin-apply' || typeof e.data.text !== 'string') return;
    onApply(e.data.text.slice(0, 20000), String(e.data.url || '').slice(0, 300));
  });
  window.addEventListener('hashchange', ready);
  ready();
}
