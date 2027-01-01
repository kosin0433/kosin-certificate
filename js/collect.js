// 게시판 북마크가 부르는 프로그램. kosin.org 화면 안에서 돕니다.
// 글을 연 화면이면 그 글 하나를, 목록 화면이면 그 쪽부터 다섯 쪽까지의 글을 읽어 한 쪽씩 증명서 창으로 보냅니다.
// 읽기만 하며, 로그인한 사람이 볼 수 있는 글만 읽힙니다. 이 파일을 고치면 북마크를 다시 만들지 않아도 바로 반영됩니다.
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
    const seen = new Set(); let d = document;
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
    const get = async (u) => { const q = await fetch(u, { credentials: 'same-origin' }); if (!q.ok) throw 0; return new DOMParser().parseFromString(await q.text(), 'text/html'); };
    const first = Number(new URL(location.href).searchParams.get('page')) || 1;
    let list = rows();
    if (!list.length) return send(single());
    for (let p = first; list.length; p += 1) {
      const todo = [...list]; let failed = 0;
      const one = async () => { for (let x; (x = todo.shift());) try { x.text = read(await get(x.url)); if (!x.text) throw 0; } catch (e) { x.text = ''; failed += 1; } };
      await Promise.all([one(), one(), one(), one()]);
      const items = list.filter((x) => x.text); list = [];
      if (p - first < 4) { // 다음 쪽. 마지막 쪽을 지나면 새 글이 없어 멈춤
        const a = [...d.querySelectorAll('a[href*="page="]')].map((x) => new URL(x.getAttribute('href'), location.href)).find((u) => u.origin === location.origin && u.searchParams.get('page') === String(p + 1) && !u.searchParams.get('document_srl'));
        const u = a || new URL(location.href); u.searchParams.set('page', p + 1); u.hash = '';
        try { d = await get(u.href); list = rows(); } catch (e) { list = []; }
      }
      send({ type: 'kosin-list', start: p === first, more: list.length > 0, failed, items });
    }
  };
  const box = []; let ready = false;
  const send = (m) => { if (ready) w.postMessage(m, O); else box.push(m); };
  asked.then(() => { ready = true; box.splice(0).forEach(send); });
  work();
}
