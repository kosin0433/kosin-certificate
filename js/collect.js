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
  /** 글 머리에 적힌 작성 날짜와 시각. 댓글이나 아래 목록의 날짜는 보지 않습니다. 없으면 빈 값 */
  const moment = (t) => { const m = t.match(/(?<!\d)((?:20)?\d{2})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})[.일]?(?:\s*\([^)]{1,5}\)\s*|\s+|T)(오전|오후|AM|PM)?\s*(\d{1,2})(?::|시\s*)(\d{2})/i); if (!m) return ''; const two = (v) => String(v).padStart(2, '0'); const h = m[4] ? (Number(m[5]) % 12) + (/오후|PM/i.test(m[4]) ? 12 : 0) : m[5]; return `${m[1].length === 2 ? '20' : ''}${m[1]}.${two(m[2])}.${two(m[3])} ${two(h)}:${m[6]}`; };
  const heads = (d) => [...d.querySelectorAll('.rd_hd,.read_header,.board_read,.board_read_header')].filter((e) => !e.closest('.fdb_lst,.feedback,.comment,#comment'));
  const tidy = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  /** 글 제목과 작성자. 작성자는 별명일 수 있어 본문의 신청인과 따로 둡니다. */
  const about = (d) => {
    const out = { title: '', writer: '' };
    for (const h of heads(d)) {
      const mine = (q) => [...h.querySelectorAll(q)].filter((e) => !e.closest('.fdb_lst,.feedback,.comment,#comment,.bd_lst,.board_list,.xe_content,.et_vars'));
      out.title ||= tidy(mine('h1,.title')[0]?.textContent);
      out.writer ||= tidy(mine('.nick_name,.nick,.author,.writer,[class*="member_"]')[0]?.textContent)
        || tidy([...(mine('.btm_area .side')[0]?.childNodes || [])].find((n) => n.nodeType === 3 && n.data.trim())?.data)
        || tidy(mine('small').find((e) => /^by$/i.test(e.textContent.trim()))?.parentElement.querySelector('b')?.textContent);
    }
    return out;
  };
  const ASIDE = '.fdb_lst,.feedback,.comment,#comment,.bd_lst,.board_list,nav,aside,footer';
  const posted = (d) => {
    for (const h of heads(d)) for (const e of h.querySelectorAll('.date,.regdate,.time,[title]')) { if (e.closest('.fdb_lst,.feedback,.comment,#comment,.bd_lst,.board_list,.xe_content,.et_vars')) continue; const v = moment(e.textContent) || moment(e.getAttribute('title') || ''); if (v) return v; }
    // 아는 모양의 글 머리가 아니면, 글 내용 바로 앞에서 날짜와 시각이 함께 적힌 짧은 글자를 찾습니다.
    const body = [...d.querySelectorAll('.et_vars,.extraVars,.xe_content,.document_content,.read_body')].find((e) => !e.closest(ASIDE)); let near = '';
    if (body) for (const e of d.querySelectorAll('span,time,li,p,b,em,dd,td,div')) {
      if (!(e.compareDocumentPosition(body) & 4) || e.contains(body)) continue;
      if (e.textContent.length > 80 || e.closest(ASIDE)) continue;
      near = moment(e.textContent) || moment(e.getAttribute('title') || '') || near;
    }
    return near;
  };
  const srl = (h) => { const u = new URL(h, location.href); return u.origin === location.origin ? u.searchParams.get('document_srl') || (u.pathname.match(/\/(\d+)\/?$/) || [])[1] : 0; };
  const mid = new URL(location.href).searchParams.get('mid') || location.pathname.split('/')[1];
  const link = (n) => location.origin + '/' + mid + '/' + n;
  const here = srl(location.href);
  const work = async () => {
    const sel = String(getSelection());
    const single = () => ({ type: 'kosin-apply', text: (sel.length > 20 ? sel : read(document) || document.body.innerText).slice(0, 20000), url: here ? link(here) : location.origin + location.pathname, when: here ? posted(document) : '', ...(here ? about(document) : {}) });
    if (here || sel.length > 20) return send(single());
    const seen = new Set(); const d = document;
    const day = (e) => { const t = e ? e.textContent.trim() : ''; const c = e?.getAttribute('title')?.trim() || ''; return moment(t) || moment(c) || moment(`${t} ${c}`) || (/^\d{1,2}:\d{2}$/.test(t) ? moment(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })} ${t}`) : '') || t; }; // 목록에는 날짜만 보이고 시각은 숨은 설명에 있기도 함
    const rows = () => {
      const out = new Map();
      for (const a of d.querySelectorAll('.bd_lst a[href], .board_list a[href], .bd a[href], table a[href]')) {
        const n = srl(a.getAttribute('href')); const r = a.closest('tr,li'); const t = a.textContent.trim();
        if (!n || !r || r.matches('.notice') || /#/.test(a.getAttribute('href')) || !t || seen.has(n)) continue;
        seen.add(n);
        const under = (re) => r.children[[...(r.closest('table') || r).querySelectorAll('thead th, tr:first-child th')].findIndex((h) => re.test(h.textContent.trim()))];
        const who = r.querySelector('.author, .writer, .nick_name, .nick, [class*="member_"]') || under(/^(글쓴이|작성자|닉네임|이름)$/);
        const no = r.querySelector('td.no, .no, .num, .number') || under(/^(번호|no\.?)$/i) || [...r.children].find((c) => /^\s*\d{1,7}\s*$/.test(c.textContent) && !c.contains(a));
        out.set(n, { url: link(n), title: t, writer: who && !who.contains(a) ? tidy(who.textContent) : '', no: (no ? no.textContent : '').replace(/\D/g, '').slice(0, 7), when: day(r.querySelector('.time,.date,.regdate')), replied: !!r.querySelector('.replyNum,.replyAndTrackback,.cmt,.comment') });
      }
      return [...out.values()];
    };
    const list = rows();
    if (!list.length) return send(single());
    send({ type: 'kosin-list', items: list });
    off?.(); let on = true; let job = null; let turn = Promise.resolve();
    const order = (e) => {
      if (e.origin !== O || e.source !== w) return;
      // 증명서 창이 1초마다 보내는 신호. 이 창이 뒤에 있으면 브라우저가 시계를 늦추므로 이 신호로도 쉬는 시간을 잽니다.
      if (e.data?.type === 'kosin-tick') { wake(); send({ type: 'kosin-alive', id: job?.id }); return; }
      if (e.data?.type === 'kosin-stop') { job?.halt.abort(); wake(); return; }
      if (e.data?.type !== 'kosin-read') return;
      job?.halt.abort(); wake(); // 새로 읽으라고 하면 앞의 것은 그만둡니다.
      const want = new Set(e.data.urls); const me = { id: e.data.id, halt: new AbortController() }; job = me;
      turn = turn.then(() => fetchSome(list.filter((x) => want.has(x.url)).slice(0, MOST), me, () => on && !w.closed && !me.halt.signal.aborted)).catch(() => {}).then(() => { if (job === me) job = null; });
    };
    const hold = (e) => { if (job && !w.closed && !job.halt.signal.aborted) e.preventDefault(); }; // 읽는 도중에 이 창을 닫거나 다른 글을 열면 브라우저가 한 번 더 물어봄
    addEventListener('message', order); addEventListener('beforeunload', hold);
    off = () => { on = false; job?.halt.abort(); removeEventListener('message', order); removeEventListener('beforeunload', hold); };
  };
  let wake = () => {};
  const rest = (until, alive) => new Promise((k) => {
    const see = () => { if (alive() && Date.now() < until) return; clearTimeout(t); wake = () => {}; k(); };
    const t = setTimeout(k, Math.max(0, until - Date.now())); wake = see;
  });
  const fetchSome = async (todo, { id, halt }, alive) => {
    let blank = 0; let stopped = ''; const tell = (items, left) => send({ type: 'kosin-posts', id, items, left, stopped });
    if (!todo.length) { tell([], 0); return; }
    for (const [i, x] of todo.entries()) {
      if (last + PAUSE > Date.now()) await rest(last + PAUSE, alive);
      if (!alive()) return;
      let t = ''; let at = ''; let who = {};
      try { const d = await get(x.url, halt.signal); t = read(d); at = posted(d); who = about(d); } catch (e) { stopped = e.message; } finally { last = Date.now(); }
      if (!alive()) return;
      blank = t ? 0 : blank + 1; if (!stopped && blank > 1) stopped = '빈 화면'; // 막는 화면일 수 있음
      tell([{ ...x, text: t, when: at || x.when, title: who.title || x.title, writer: who.writer || x.writer }], todo.length - i - 1);
      if (stopped) return;
    }
  };
  const get = async (u, halt) => {
    const q = await fetch(u, { credentials: 'same-origin', signal: AbortSignal.any([halt, AbortSignal.timeout(20000)]) }).catch(() => { throw new Error('연결 안 됨'); });
    if (!q.ok) throw new Error(`오류 ${q.status}`);
    return new DOMParser().parseFromString(await q.text(), 'text/html');
  };
  const box = []; let ready = false;
  const send = (m) => { if (ready) w.postMessage(m, O); else box.push(m); };
  asked.then(() => { ready = true; box.splice(0).forEach(send); });
  work();
}
