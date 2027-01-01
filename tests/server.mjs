// 시험용: 파일 서버와 가짜 구글. 실제 구글에는 연결하지 않습니다.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf' };
export function serve() {
  const s = http.createServer(async (q, r) => {
    const p = normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    try {
      let b = await readFile(join(ROOT, p));
      if (p === '/js/config.js') b = b.toString().replace(/clientId: '[^']*'/, `clientId: '${s.clientId || ''}'`).replace("['https://kosin.org'", "['http://127.0.0.1:' + location.port, 'https://kosin.org'");
      r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(b);
    } catch { r.writeHead(404); r.end(); }
  });
  return new Promise((ok) => s.listen(0, () => ok(s)));
}

export class FakeGoogle {
  files = []; marks = new Set(); ledger = []; settings = []; mails = []; n = 0; failUpload = 0; onClaim = null; scopes = [];
  async attach(ctx) {
    await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body:
      `window.google={accounts:{oauth2:{revoke(){},initTokenClient:(c)=>({requestAccessToken(){window.__scopes=(window.__scopes||[]).concat(c.scope);setTimeout(()=>c.callback({access_token:'T',expires_in:3600,scope:c.scope}),5)}})}}}` }));
    await ctx.route(/googleapis\.com/, (r) => this.handle(r));
  }
  async handle(route) {
    const q = route.request(); const u = new URL(q.url()); const p = decodeURIComponent(u.pathname); const m = q.method();
    const ok = (json) => route.fulfill({ json });
    const bad = (status, message) => route.fulfill({ status, json: { error: { message } } });
    if (q.headers().authorization !== 'Bearer T') return bad(403, 'no token');
    if (p === '/drive/v3/about') return ok({ user: { emailAddress: 'office@example.com' } });
    // 실제 구글처럼: /upload/gmail 은 메일이 나가도 브라우저가 답을 읽지 못합니다.
    if (p.startsWith('/upload/gmail/')) { this.mails.push(q.postData()); return route.abort(); }
    if (p === '/gmail/v1/users/me/messages/send') { this.mails.push(Buffer.from(q.postDataJSON().raw, 'base64url').toString()); return ok({ id: 'm1' }); }
    if (p.startsWith('/upload/drive/v3/files')) {
      if (this.failUpload > 0) { this.failUpload -= 1; return bad(500, '일부러 낸 오류'); }
      const raw = q.postDataBuffer(); const s = raw.toString('latin1'); const b = s.match(/^--(\S+)/)[1];
      const [, a, c] = s.split(`--${b}`); const cut = (x) => x.slice(x.indexOf('\r\n\r\n') + 4, -2);
      const meta = JSON.parse(Buffer.from(cut(a), 'latin1').toString()); const data = Buffer.from(cut(c), 'latin1');
      const id = p.split('/')[5]; let f = this.files.find((x) => x.id === id);
      if (f) Object.assign(f, meta, { data }); else { f = { id: `f${++this.n}`, ...meta, data }; f.webViewLink = `https://drive.google.com/file/d/${f.id}/view`; this.files.push(f); }
      return ok({ id: f.id, name: f.name, webViewLink: f.webViewLink });
    }
    if (p === '/v1/forms') { const f = { id: `f${++this.n}`, form: { info: q.postDataJSON().info, items: [] }, answers: [] }; this.files.push(f); return ok({ formId: f.id }); }
    if (p.startsWith('/v1/forms/')) {
      const [id, verb] = p.split('/')[3].split(':'); const f = this.files.find((x) => x.id === id);
      if (verb === 'batchUpdate') { for (const r of q.postDataJSON().requests) if (r.createItem) { const { item } = r.createItem; f.form.items.push({ ...item, questionItem: { question: { ...item.questionItem.question, questionId: `q${f.form.items.length}` } } }); } return ok({}); }
      if (verb) { Object.assign(f, q.postDataJSON().publishSettings); return ok({}); }
      return p.endsWith('/responses') ? ok({ responses: f.answers }) : ok({ ...f.form, responderUri: `https://docs.google.com/forms/d/e/${id}/viewform` });
    }
    if (p.endsWith('/permissions')) { const f = this.files.find((x) => x.id === p.split('/')[4]); f.permission = q.postDataJSON(); return ok({ id: 'anyone' }); }
    if (p === '/drive/v3/files' && m === 'GET') { const role = u.searchParams.get('q').match(/value='([^']*)'/)[1]; return ok({ files: this.files.filter((f) => f.appProperties?.kosinCert === role).map(({ data, ...f }) => f) }); }
    if (p === '/drive/v3/files') { const f = { id: `f${++this.n}`, ...q.postDataJSON() }; this.files.push(f); return ok({ id: f.id }); }
    if (p.startsWith('/drive/v3/files/')) {
      const f = this.files.find((x) => x.id === p.split('/')[4]);
      if (m === 'PATCH') { Object.assign(f, q.postDataJSON()); return ok({ id: f.id }); }
      return route.fulfill({ body: f.data, contentType: 'application/octet-stream' });
    }
    if (p.endsWith(':batchUpdate') && !p.includes('/values')) {
      const reqs = q.postDataJSON().requests;
      const marks = reqs.filter((r) => r.createDeveloperMetadata).map((r) => r.createDeveloperMetadata.developerMetadata.metadataId);
      if (marks[0] > 1 && this.onClaim) { const f = this.onClaim; this.onClaim = null; f(marks[0]); }
      if (marks.some((i) => this.marks.has(i))) return bad(400, 'metadata id already exists');
      marks.forEach((i) => this.marks.add(i));
      for (const r of reqs) if (r.appendCells) (r.appendCells.sheetId === 1 ? this.ledger : this.settings).push(...r.appendCells.rows.map((x) => x.values.map((v) => v.userEnteredValue.stringValue)));
      return ok({});
    }
    if (p.endsWith('/values:batchUpdate')) {
      for (const d of q.postDataJSON().data) { const [, c, n] = d.range.match(/!([A-Z])(\d+)/); [[this.ledger[n - 1][c.charCodeAt(0) - 65]]] = d.values; }
      return ok({});
    }
    if (p.includes('/values/발급대장')) return ok({ values: this.ledger.slice(1) });
    if (p.includes('/values/설정')) { if (m === 'PUT') this.settings = [this.settings[0], ...q.postDataJSON().values]; return ok({ values: this.settings.slice(1) }); }
    if (u.searchParams.get('fields')?.startsWith('sheets')) return ok({ sheets: [{ properties: { sheetId: 0 } }] });
    return ok({ developerMetadata: [...this.marks].map((metadataId) => ({ metadataId })) });
  }
}
