// 게시판 북마크가 부르는 프로그램. kosin.org 화면 안에서 돕니다.
// 글을 연 화면이면 그 글 하나를, 목록 화면이면 지금 보이는 한 쪽에서 신청함에 아직 없는 글만 읽어 증명서 창으로 보냅니다.
// 홈페이지에 부담을 주지 않게 한 번에 하나씩 사이를 두고 읽고, 막히거나 오류가 나면 바로 멈춥니다.
// 읽기만 하며, 로그인한 사람이 볼 수 있는 글만 읽힙니다. 이 파일을 고치면 북마크를 다시 만들지 않아도 바로 반영됩니다.
const PAUSE = 1500; // 글과 글 사이에 쉬는 시간(밀리초)
const LIST_OPEN = false; // 홈페이지가 접속을 막아 목록에서 한꺼번에 읽기를 멈춰 둠. 글을 연 화면에서는 새로 접속하지 않으므로 그대로 됩니다.
let running = null; // 읽는 중인 증명서 창. 북마크를 거듭 눌러도 겹쳐 읽지 않습니다.
/** w: 증명서 창, O: 그 창의 주소, asked: 그 창이 준비되면 끝나는 약속 */
export function collect(w, O, asked, pause = PAUSE) {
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
    if (!LIST_OPEN) return send({ type: 'kosin-list', start: true, more: false, failed: 0, paused: true, items: [] });
    if (running && !running.closed) return;
    running = w;
    try {
      const known = new Set(await ask()); const fresh = list.filter((x) => !known.has(String(srl(x.url))));
      const old = list.filter((x) => !fresh.includes(x)).map((x) => ({ url: x.url, no: x.no })); // 이미 있는 글은 다시 읽지 않고 번호만 알림
      let items = []; let failed = 0; let blank = 0; let stopped = ''; let start = true;
      const flush = (more) => { send({ type: 'kosin-list', start, more, failed, stopped, old: start ? old : [], left: more ? 0 : fresh.length - done, items }); items = []; failed = 0; start = false; };
      let done = 0;
      for (const x of fresh) {
        if (w.closed) return;
        if (done) await new Promise((k) => { setTimeout(k, pause); });
        try { x.text = read(await get(x.url)); } catch (e) { stopped = e.message; failed += 1; break; }
        done += 1;
        if (x.text) { items.push(x); blank = 0; } else { failed += 1; blank += 1; if (blank > 1) { stopped = '빈 화면'; break; } } // 막는 화면일 수 있음
        if (items.length === 5 && done < fresh.length) flush(true);
      }
      flush(false);
    } finally { running = null; }
  };
  const get = async (u) => {
    const q = await fetch(u, { credentials: 'same-origin', signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error('연결 안 됨'); });
    if (!q.ok) throw new Error(`오류 ${q.status}`);
    return new DOMParser().parseFromString(await q.text(), 'text/html');
  };
  /** 신청함에 이미 있거나 지운 글의 번호를 증명서 창에 물어봅니다. */
  const ask = () => new Promise((k) => {
    addEventListener('message', (e) => { if (e.origin === O && e.source === w && e.data?.type === 'kosin-known') k(e.data.ids); });
    asked.then(() => { w.postMessage({ type: 'kosin-ask' }, O); setTimeout(() => k([]), 25000); });
  });
  const box = []; let ready = false;
  const send = (m) => { if (ready) w.postMessage(m, O); else box.push(m); };
  asked.then(() => { ready = true; box.splice(0).forEach(send); });
  work();
}
