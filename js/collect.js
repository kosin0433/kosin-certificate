// 게시판 북마크가 부르는 프로그램. kosin.org 화면 안에서 돕니다.
// 글을 연 화면이면 그 글 하나를 보냅니다. 목록 화면이면 보이는 제목만 보냅니다. 둘 다 이미 열린 화면에서 읽으므로 홈페이지에 새로 접속하지 않습니다.
// 글 내용은 증명서 창에서 사람이 고른 것만, 하나씩 쉬어 가며 읽습니다. 막히거나 오류가 나면 바로 멈춥니다.
// 읽기만 하며, 로그인한 사람이 볼 수 있는 글만 읽힙니다. 이 파일을 고치면 북마크를 다시 만들지 않아도 바로 반영됩니다.
const PAUSE = 3000; // 글과 글 사이에 쉬는 시간(밀리초)
const MOST = 10; // 한 번에 읽는 글 수. 홈페이지가 짧은 시간에 많이 읽는 것을 막은 일이 있음(2027-01-02)
let off = null; // 북마크를 거듭 누르면 앞의 것은 더 읽지 않습니다.
let last = 0; // 마지막으로 읽은 때
/** w: 증명서 창, O: 그 창의 주소, asked: 그 창이 준비되면 끝나는 약속 */
export function collect(w, O, asked) {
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
    if (here || sel.length > 20) return send(single());
    const seen = new Set(); const d = document;
    const rows = () => {
      const out = new Map();
      for (const a of d.querySelectorAll('.bd_lst a[href], .board_list a[href], .bd a[href], table a[href]')) {
        const n = srl(a.getAttribute('href')); const r = a.closest('tr,li'); const t = a.textContent.trim();
        if (!n || !r || r.matches('.notice') || /#/.test(a.getAttribute('href')) || !t || seen.has(n)) continue;
        seen.add(n);
        const no = r.querySelector('td.no, .no, .num, .number') || r.children[[...(r.closest('table') || r).querySelectorAll('thead th, tr:first-child th')].findIndex((h) => /^(번호|no\.?)$/i.test(h.textContent.trim()))] || [...r.children].find((c) => /^\s*\d{1,7}\s*$/.test(c.textContent) && !c.contains(a));
        out.set(n, { url: link(n), title: t, no: (no ? no.textContent : '').replace(/\D/g, '').slice(0, 7), when: (r.querySelector('.time,.date,.regdate') || { textContent: '' }).textContent.trim(), replied: !!r.querySelector('.replyNum,.replyAndTrackback,.cmt,.comment') });
      }
      return [...out.values()];
    };
    const list = rows();
    if (!list.length) return send(single());
    send({ type: 'kosin-list', items: list });
    off?.(); let on = true; let busy = false;
    const order = (e) => {
      if (e.origin !== O || e.source !== w || e.data?.type !== 'kosin-read' || busy) return;
      const want = new Set(e.data.urls); busy = true;
      fetchSome(list.filter((x) => want.has(x.url)).slice(0, MOST), () => on && !w.closed).finally(() => { busy = false; });
    };
    addEventListener('message', order); off = () => { on = false; removeEventListener('message', order); };
  };
  const fetchSome = async (todo, alive) => {
    let blank = 0; let stopped = ''; const tell = (items, left) => send({ type: 'kosin-posts', items, left, stopped });
    if (!todo.length) { tell([], 0); return; }
    for (const [i, x] of todo.entries()) {
      const rest = last + PAUSE - Date.now(); if (rest > 0) await new Promise((k) => { setTimeout(k, rest); });
      if (!alive()) return;
      let t = '';
      try { t = read(await get(x.url)); } catch (e) { stopped = e.message; } finally { last = Date.now(); }
      blank = t ? 0 : blank + 1; if (!stopped && blank > 1) stopped = '빈 화면'; // 막는 화면일 수 있음
      tell([{ ...x, text: t }], todo.length - i - 1);
      if (stopped) return;
    }
  };
  const get = async (u) => {
    const q = await fetch(u, { credentials: 'same-origin', signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error('연결 안 됨'); });
    if (!q.ok) throw new Error(`오류 ${q.status}`);
    return new DOMParser().parseFromString(await q.text(), 'text/html');
  };
  const box = []; let ready = false;
  const send = (m) => { if (ready) w.postMessage(m, O); else box.push(m); };
  asked.then(() => { ready = true; box.splice(0).forEach(send); });
  work();
}
