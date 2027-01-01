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
  const want = (out.method || '').replace(/pdf/gi, '메일');
  out.methods = METHODS.filter((m) => want.includes(m.replace('이메일', '메일')));
  if (!out.methods.length && out.email) out.methods = ['이메일'];
  if (out.name) out.name = out.name.replace(/\s*(?:담임|부|원로|은퇴)?\s*(?:목사|장로|전도사|강도사|선교사|집사|권사)님?$/, '');
  if (out.rrn) {
    const d = out.rrn.match(/^\s*(?:19|20)?(\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})(?!\d)/); // 생년월일
    out.rrn = d ? d[1] + d[2].padStart(2, '0') + d[3].padStart(2, '0') : out.rrn.replace(/\D/g, '').slice(0, 7);
  }
  out.count = Object.keys(found).length;
  return { text, ...out };
}

/**
 * 북마크 안에서 도는 함수. 글을 연 화면이면 그 글 하나를, 목록 화면이면 그 쪽의 글을 모두 읽어 보냅니다.
 * 읽기만 하며, 로그인한 사람이 볼 수 있는 글만 읽힙니다. 글자로 바꿔 북마크에 넣으므로 이 함수 밖의 것을 쓰면 안 됩니다.
 */
/* eslint-disable */
function collect(O, U) {
  const w = window.open(U + '#receive-' + Date.now(), 'kosinCert');
  const text = (n) => {
    if (n.nodeType === 3) return n.data.replace(/\s+/g, ' ');
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE|BUTTON|SELECT|TEXTAREA)$/.test(n.tagName)) return '';
    if (n.tagName === 'BR') return '\n';
    const t = [...n.childNodes].map(text).join('');
    if (/^(TD|TH|DT)$/.test(n.tagName)) return (t.length < 200 ? t.replace(/\s+/g, ' ').trim() : t) + '\t';
    return /^(TR|P|DIV|LI|DD|TABLE|H[1-6])$/.test(n.tagName) ? t + '\n' : t;
  };
  const read = (d) => {
    const all = [...d.querySelectorAll('.et_vars,.extraVars,.xe_content,.document_content,.read_body')].filter((e) => !e.closest('.fdb_lst,.feedback,.comment,#comment,[class*=comment_]'));
    return all.filter((e) => !all.some((o) => o !== e && o.contains(e))).map(text).join('\n').replace(/[ \t]*\n\s*/g, '\n').trim();
  };
  const srl = (h) => { const u = new URL(h, location.href); return u.origin === location.origin ? u.searchParams.get('document_srl') || (u.pathname.match(/\/(\d+)\/?$/) || [])[1] : 0; };
  const mid = new URL(location.href).searchParams.get('mid') || location.pathname.split('/')[1];
  const link = (n) => location.origin + '/' + mid + '/' + n;
  const here = srl(location.href);
  const work = async () => {
    const sel = String(getSelection());
    const single = () => ({ type: 'kosin-apply', text: (sel.length > 20 ? sel : read(document) || document.body.innerText).slice(0, 20000), url: here ? link(here) : location.origin + location.pathname });
    if (here || sel.length > 20) return single();
    const rows = new Map();
    for (const a of document.querySelectorAll('.bd_lst a[href], .board_list a[href], .bd a[href], table a[href]')) {
      const n = srl(a.href); const r = a.closest('tr,li'); const t = a.textContent.trim();
      if (!n || !r || r.matches('.notice') || a.hash || !t || rows.has(n)) continue;
      rows.set(n, { url: link(n), title: t, when: (r.querySelector('.time,.date,.regdate') || { textContent: '' }).textContent.trim(), replied: !!r.querySelector('.replyNum,.replyAndTrackback,.cmt,.comment') });
    }
    if (!rows.size) return single();
    const todo = [...rows.values()].slice(0, 100); const items = []; let failed = 0;
    const one = async () => {
      for (let x; (x = todo.shift());) {
        try {
          const q = await fetch(x.url, { credentials: 'same-origin' }); if (!q.ok) throw 0;
          x.text = read(new DOMParser().parseFromString(await q.text(), 'text/html')); if (!x.text) throw 0;
          items.push(x);
        } catch (e) { failed += 1; }
      }
    };
    const order = todo.map((x) => x.url);
    await Promise.all([one(), one(), one()]);
    return { type: 'kosin-list', failed, items: items.sort((a, b) => order.indexOf(a.url) - order.indexOf(b.url)) };
  };
  const data = work();
  addEventListener('message', function h(e) {
    if (e.origin !== O || e.source !== w || e.data !== 'kosin-ready') return;
    removeEventListener('message', h);
    data.then((m) => w.postMessage(m, O));
  });
}
/* eslint-enable */
export function bookmarklet(appUrl) {
  const code = collect.toString().replace(/\n\s*/g, '\n');
  return `javascript:${encodeURIComponent(`(${code})(${JSON.stringify(new URL(appUrl).origin)},${JSON.stringify(appUrl)})`)}`;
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
      onList(e.data.items.slice(0, 100).map((x) => ({ kind: '게시판', text: hideRrn(s(x?.text, 20000)), source: s(x?.url, 300), title: s(x?.title, 100), when: s(x?.when, 40), replied: Boolean(x?.replied) })).filter((x) => x.text && CONFIG.boardOrigins.some((o) => x.source.startsWith(`${o}/`))), Number(e.data.failed) || 0);
      return;
    }
    if (e.data?.type !== 'kosin-apply' || typeof e.data.text !== 'string') return;
    onApply(e.data.text.slice(0, 20000), String(e.data.url || '').slice(0, 300));
  });
  window.addEventListener('hashchange', ready);
  ready();
}
