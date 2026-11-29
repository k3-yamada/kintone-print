/**
 * PrintPack E2E 用モックサーバー
 * kintone 一覧画面を模したHTMLと、REST API (records.json /
 * app/form/fields.json) のモック応答を返す。
 * 実 kintone の応答形式に合わせた架空データのみを使う。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const FIELDS_PROPS = {
  'レコード番号': { label: 'レコード番号', type: 'RECORD_NUMBER', code: 'レコード番号' },
  '会社名': { label: '会社名', type: 'SINGLE_LINE_TEXT', code: '会社名' },
  '金額': { label: '金額', type: 'NUMBER', code: '金額' },
  '契約日': { label: '契約日', type: 'DATE', code: '契約日' },
  '更新日時': { label: '更新日時', type: 'DATETIME', code: '更新日時' },
  '担当者': { label: '担当者', type: 'USER_SELECT', code: '担当者' },
  '添付': { label: '添付', type: 'FILE', code: '添付' },
  '明細': { label: '明細', type: 'SUBTABLE', code: '明細' },
  '備考': { label: '備考', type: 'MULTI_LINE_TEXT', code: '備考' }
};

export const RECORDS = {
  '1': {
    $id: { type: '__ID__', value: '1' },
    $revision: { type: '__REVISION__', value: '3' },
    'レコード番号': { type: 'RECORD_NUMBER', value: '101' },
    '会社名': { type: 'SINGLE_LINE_TEXT', value: '株式会社アルファ<商会>' },
    '金額': { type: 'NUMBER', value: '1250000' },
    '契約日': { type: 'DATE', value: '2026-11-01' },
    '更新日時': { type: 'DATETIME', value: '2026-11-29T01:00:00Z' },
    '担当者': { type: 'USER_SELECT', value: [{ code: 'yamada', name: '山田' }, { code: 'sato', name: '佐藤' }] },
    '添付': { type: 'FILE', value: [{ name: '請求書.pdf', size: '1024' }, { name: '見積書.xlsx', size: '2048' }] },
    '明細': {
      type: 'SUBTABLE',
      value: [
        { id: '11', value: { '品目': { type: 'SINGLE_LINE_TEXT', value: '作業費' }, '単価': { type: 'NUMBER', value: '800000' } } },
        { id: '12', value: { '品目': { type: 'SINGLE_LINE_TEXT', value: '材料費' }, '単価': { type: 'NUMBER', value: '450000' } } }
      ]
    },
    '備考': { type: 'MULTI_LINE_TEXT', value: '初回取引\n支払いは月末締め' }
  },
  '2': {
    $id: { type: '__ID__', value: '2' },
    $revision: { type: '__REVISION__', value: '1' },
    'レコード番号': { type: 'RECORD_NUMBER', value: '102' },
    '会社名': { type: 'SINGLE_LINE_TEXT', value: 'ベータ工業' },
    '金額': { type: 'NUMBER', value: '48000' },
    '契約日': { type: 'DATE', value: '2026-10-15' },
    '更新日時': { type: 'DATETIME', value: '2026-11-20T06:30:00Z' },
    '担当者': { type: 'USER_SELECT', value: [{ code: 'suzuki', name: '鈴木' }] },
    '添付': { type: 'FILE', value: [] },
    '明細': { type: 'SUBTABLE', value: [] },
    '備考': { type: 'MULTI_LINE_TEXT', value: '' }
  },
  '3': {
    $id: { type: '__ID__', value: '3' },
    $revision: { type: '__REVISION__', value: '2' },
    'レコード番号': { type: 'RECORD_NUMBER', value: '103' },
    '会社名': { type: 'SINGLE_LINE_TEXT', value: 'ガンマ商店' },
    '金額': { type: 'NUMBER', value: '9800' },
    '契約日': { type: 'DATE', value: '2026-09-30' },
    '更新日時': { type: 'DATETIME', value: '2026-11-01T00:00:00Z' },
    '担当者': { type: 'USER_SELECT', value: [] },
    '添付': { type: 'FILE', value: [] },
    '明細': { type: 'SUBTABLE', value: [] },
    '備考': { type: 'MULTI_LINE_TEXT', value: '対象外レコード' }
  }
};

/** edge テスト用: 行を動的生成する一覧HTML */
function generatedListHtml(appId, ids) {
  const rows = ids.map((id) =>
    `<tr><td>${100 + Number(id)}</td><td>テスト会社${id}</td><td>${Number(id) * 1000}</td>` +
    `<td><a href="/k/${appId}/show#record=${id}">詳細</a></td></tr>`
  ).join('\n');
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><title>一覧 (生成モック)</title></head>
<body><h1>アプリ ${appId}</h1>
<table><thead><tr><th>レコード番号</th><th>会社名</th><th>金額</th><th></th></tr></thead>
<tbody>${rows}</tbody></table>
</body></html>`;
}

function generatedRecord(id) {
  return {
    $id: { type: '__ID__', value: String(id) },
    $revision: { type: '__REVISION__', value: '1' },
    'レコード番号': { type: 'RECORD_NUMBER', value: String(100 + Number(id)) },
    '会社名': { type: 'SINGLE_LINE_TEXT', value: 'テスト会社' + id },
    '金額': { type: 'NUMBER', value: String(Number(id) * 1000) }
  };
}

export function startMockServer(port) {
  const counts = { records: 0, fields: 0 };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/k/123/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(path.join(here, 'mock-list.html'), 'utf-8'));
      return;
    }
    if (u.pathname === '/k/124/') {
      // 大量選択用: 105行
      const ids = Array.from({ length: 105 }, (_, i) => String(i + 1));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(generatedListHtml(124, ids));
      return;
    }
    if (u.pathname === '/k/125/' || u.pathname === '/k/126/') {
      // 125: records API が 500 を返す / 126: fields API が 404 を返す
      const appId = u.pathname.split('/')[2];
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(generatedListHtml(appId, ['1', '2', '3']));
      return;
    }
    if (u.pathname === '/k/v1/records.json') {
      counts.records++;
      const app = u.searchParams.get('app');
      if (app === '125') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'GAIA_XX', message: 'mock error' }));
        return;
      }
      const query = u.searchParams.get('query') || '';
      const ids = [...query.matchAll(/"(\d+)"/g)].map((m) => m[1]);
      const records = app === '124'
        ? ids.map(generatedRecord)
        : ids.map((id) => RECORDS[id]).filter(Boolean);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ records }));
      return;
    }
    if (u.pathname === '/k/v1/app/form/fields.json') {
      counts.fields++;
      if (u.searchParams.get('app') === '126') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'mock' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ properties: FIELDS_PROPS }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  server.requestCounts = counts;
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
