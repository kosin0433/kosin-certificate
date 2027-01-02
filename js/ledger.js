// 발급대장(구글 시트)과 발급번호.
//
// 번호가 겹치지 않게 하는 방법
//  1) 번호마다 시트 안에 고유한 표식(metadataId = 연도*10000 + 번호)을 만듭니다. 이미 있는 표식은 구글이 거절합니다.
//  2) 표식 만들기와 대장 한 줄 추가를 한 번의 요청으로 보냅니다. 하나라도 거절되면 둘 다 기록되지 않습니다.
//  3) 거절되면 다음 번호로 다시 합니다. 쓴 뒤에 대장을 다시 읽어 같은 번호가 있는지 한 번 더 봅니다.
//  대장에서 줄을 지워도 표식은 남으므로 쓴 번호가 다시 나오지 않습니다.
import { api, findByRole, rootFolder } from './google.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
export const COLUMNS = ['발급번호', '발급일', '종류', '교회명', '노회', '성명', '주민등록번호(가림)', '용도', '부수', '받는방법', '받는곳', '상태', 'PDF', '발송기록', '승인일시', '승인자', '신청글', '비고', '처리ID'];
const LAST = String.fromCharCode(64 + COLUMNS.length);
const LEDGER = 1;
const SETTINGS = 2;
export const DEFAULTS = {
  총회장: '', 발행처: '대한예수교장로회 고신총회 행정지원실',
  메일제목: '[고신총회] {교회명} {종류} 보내드립니다',
  메일본문: '안녕하세요. 대한예수교장로회 고신총회 행정지원실입니다.\n\n신청하신 {종류}를 첨부해 보내드립니다.\n발급번호: {번호}\n\n감사합니다.',
};

const cell = (v) => ({ userEnteredValue: { stringValue: String(v ?? '') } });
const row = (vals) => ({ values: vals.map(cell) });
export const pad = (year, n) => `${year}-${String(n).padStart(4, '0')}`;
/** '2027-12', '2027 - 0012호' 를 { year, n } 으로 읽습니다. 번호가 아니면 null. */
export function parseNumber(s) {
  const m = String(s).trim().match(/^(20\d\d)\s*-\s*(\d{1,4})\s*호?$/);
  return m && Number(m[2]) > 0 ? { year: Number(m[1]), n: Number(m[2]) } : null;
}

/** 다시 발급해서 더는 쓰지 않는 앞의 기록 */
export const REDONE = '다시 발급함';
const live = (r) => r && !['취소', REDONE, '작성중'].includes(r.상태);
export class GoneError extends Error {
  constructor(number) { super(`${number}호는 이미 취소했거나 다시 발급한 기록입니다. 발급대장을 새로 고쳐 확인해 주세요.`); }
}
export class TakenError extends Error {
  constructor(number) { super(`${number}호는 이미 쓴 번호입니다.`); }
}

export class Ledger {
  constructor(id) { this.id = id; this.url = `https://docs.google.com/spreadsheets/d/${id}/edit`; }

  static async open() {
    const f = await findByRole('ledger');
    return f ? new Ledger(f.id) : null;
  }

  static async create() {
    const parent = await rootFolder();
    const f = await api('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST',
      json: { name: '증명서 발급대장(웹)', mimeType: 'application/vnd.google-apps.spreadsheet', parents: [parent], appProperties: { kosinCert: 'ledger-new' } } });
    const l = new Ledger(f.id);
    const first = (await api(`${SHEETS}/${f.id}?fields=sheets.properties.sheetId`)).sheets[0].properties.sheetId;
    const sheet = (sheetId, title, columnCount) => ({ addSheet: { properties: { sheetId, title, gridProperties: { rowCount: 200, columnCount, frozenRowCount: 1 } } } });
    await l.batch([
      sheet(LEDGER, '발급대장', COLUMNS.length), sheet(SETTINGS, '설정', 2), { deleteSheet: { sheetId: first } },
      { appendCells: { sheetId: LEDGER, rows: [row(COLUMNS)], fields: 'userEnteredValue' } },
      { appendCells: { sheetId: SETTINGS, rows: [row(['항목', '값']), ...Object.entries(DEFAULTS).map(row)], fields: 'userEnteredValue' } },
    ]);
    await l.selfTest();
    // 점검까지 끝난 대장만 정식 대장으로 표시합니다.
    await api(`https://www.googleapis.com/drive/v3/files/${f.id}`, { method: 'PATCH', json: { appProperties: { kosinCert: 'ledger' } } });
    return l;
  }

  batch(requests) { return api(`${SHEETS}/${this.id}:batchUpdate`, { method: 'POST', json: { requests } }); }
  mark(metadataId) { return { createDeveloperMetadata: { developerMetadata: { metadataId, metadataKey: 'n', metadataValue: '1', location: { spreadsheet: true }, visibility: 'DOCUMENT' } } }; }

  /** 같은 표식을 두 번 만들어 보고, 구글이 두 번째를 정말 거절하는지 확인합니다. */
  async selfTest() {
    await this.batch([this.mark(1)]);
    try { await this.batch([this.mark(1)]); } catch (e) { if (e.status === 400) return; throw e; }
    throw new Error('번호 중복 방지 점검에 실패했습니다. 이 상태로는 발급할 수 없습니다.');
  }

  async used(year) {
    const r = await api(`${SHEETS}/${this.id}?fields=developerMetadata.metadataId`);
    return new Set((r.developerMetadata || []).map((m) => m.metadataId).filter((i) => Math.floor(i / 10000) === year).map((i) => i % 10000));
  }

  async next(year) { return Math.max(0, ...await this.used(year)) + 1; }

  async rows() {
    const r = await api(`${SHEETS}/${this.id}/values/${encodeURIComponent(`발급대장!A2:${LAST}`)}`);
    return (r.values || []).map((v, i) => ({ row: i + 2, ...Object.fromEntries(COLUMNS.map((c, j) => [c, v[j] || ''])) }));
  }

  /**
   * 번호를 하나 잡고 대장에 '작성중' 줄을 넣습니다. 번호(예: 2027-0001)를 돌려줍니다.
   * want 를 주면 꼭 그 번호만 씁니다. 이미 쓴 번호면 다른 번호로 바꾸지 않고 멈춥니다.
   */
  async claim(year, record, want = 0) {
    const uid = record.처리ID;
    const before = (await this.rows()).find((r) => r.처리ID === uid);
    if (before) return before.발급번호; // 지난 요청의 답만 못 받은 경우
    let floor = 0;
    for (let i = 0; i < 30; i += 1) {
      const used = await this.used(year);
      const n = want || Math.max(floor, ...used) + 1;
      if (want && used.has(want)) throw new TakenError(pad(year, want));
      if (n > 9999) throw new Error('다음 번호가 9999를 넘습니다. 증명서 번호 칸에 쓸 번호를 직접 적어 주세요.');
      const number = pad(year, n);
      try {
        await this.batch([this.mark(year * 10000 + n),
          { appendCells: { sheetId: LEDGER, rows: [row(COLUMNS.map((c) => (c === '발급번호' ? number : c === '상태' ? '작성중' : record[c])))], fields: 'userEnteredValue' } }]);
      } catch (e) {
        if (e.status === 400 && (await this.used(year)).has(n)) { floor = n; continue; }
        throw e;
      }
      const same = (await this.rows()).filter((r) => r.발급번호 === number).map((r) => r.처리ID);
      if (same.length > 1 && [...same].sort()[0] !== uid) {
        await this.update(uid, { 상태: '취소', 비고: '번호가 겹쳐 자동 취소', 처리ID: `${uid}-x` });
        if (want) throw new TakenError(number);
        floor = n; continue;
      }
      return number;
    }
    throw new Error('번호를 받지 못했습니다. 잠시 뒤 다시 해 주세요.');
  }

  /** 다시 발급하려는 앞의 기록이 아직 쓸 수 있는지 봅니다. */
  async checkOld(old) { if (!live((await this.rows()).find((r) => r.처리ID === old.처리ID))) throw new GoneError(old.발급번호); }
  /** 원래 번호 그대로 다시 발급할 줄을 더합니다. 앞의 줄은 지우지 않습니다. */
  async again(old, record) {
    const uid = record.처리ID; const number = old.발급번호; const rows = await this.rows();
    if (rows.some((r) => r.처리ID === uid)) return number; // 지난 요청의 답만 못 받은 경우
    if (!live(rows.find((r) => r.처리ID === old.처리ID))) throw new GoneError(number);
    await this.batch([{ appendCells: { sheetId: LEDGER, rows: [row(COLUMNS.map((c) => (c === '발급번호' ? number : c === '상태' ? '작성중' : record[c])))], fields: 'userEnteredValue' } }]);
    const after = (await this.rows()).filter((r) => r.발급번호 === number && !['취소', REDONE].includes(r.상태) && r.처리ID !== old.처리ID).map((r) => r.처리ID).sort();
    if (after[0] !== uid) { await this.update(uid, { 상태: '취소', 비고: '다른 창에서 먼저 다시 발급해 자동 취소', 처리ID: `${uid}-x` }); throw new GoneError(number); }
    return number;
  }
  /** 같은 번호로 고쳐 발급한 것이 다 만들어진 뒤 앞의 줄을 쓰지 않는 기록으로 바꿉니다. */
  async retire(old, number, day) {
    const r = (await this.rows()).find((x) => x.처리ID === old.처리ID);
    if (r && r.상태 !== REDONE) await this.update(old.처리ID, { 상태: REDONE, 비고: [`${day}에 ${number}호로 다시 발급`, r.비고].filter(Boolean).join(' / ') });
  }
  /** 새 번호로 하나 더 발급한 경우: 앞의 증명서도 그대로 쓰는 것이므로 상태는 두고 새 번호만 적어 둡니다. */
  async noteNew(old, number, day) {
    const r = (await this.rows()).find((x) => x.처리ID === old.처리ID); const text = `${number}호로 다시 발급`;
    if (r && !r.비고.includes(text)) await this.update(old.처리ID, { 비고: [`${day}에 ${text}`, r.비고].filter(Boolean).join(' / ') });
  }

  /** 줄 순서가 바뀌어도 맞는 줄을 고치도록 처리ID로 찾습니다. */
  async update(uid, changes) {
    const r = (await this.rows()).find((x) => x.처리ID === uid);
    if (!r) throw new Error('발급대장에서 해당 줄을 찾지 못했습니다.');
    const next = typeof changes === 'function' ? changes(r) : changes;
    await api(`${SHEETS}/${this.id}/values:batchUpdate`, { method: 'POST', json: { valueInputOption: 'RAW',
      data: Object.entries(next).map(([k, v]) => ({ range: `발급대장!${String.fromCharCode(65 + COLUMNS.indexOf(k))}${r.row}`, values: [[String(v)]] })) } });
  }

  async settings() {
    const r = await api(`${SHEETS}/${this.id}/values/${encodeURIComponent('설정!A2:B')}`);
    return { ...DEFAULTS, ...Object.fromEntries((r.values || []).filter((v) => v[0] in DEFAULTS).map((v) => [v[0], v[1] || ''])) };
  }
  saveSettings(s) {
    return api(`${SHEETS}/${this.id}/values/${encodeURIComponent(`설정!A2:B${1 + Object.keys(DEFAULTS).length}`)}?valueInputOption=RAW`,
      { method: 'PUT', json: { values: Object.keys(DEFAULTS).map((k) => [k, s[k] ?? '']) } });
  }
}
