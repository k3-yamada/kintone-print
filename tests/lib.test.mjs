import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const KP = require('../lib.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

/* escapeHtml */
test('escape: 特殊文字をエスケープする', () => {
  assert.equal(KP.escapeHtml('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  assert.equal(KP.escapeHtml(null), '');
  assert.equal(KP.escapeHtml('通常テキスト'), '通常テキスト');
});

/* 数値整形 */
test('number: 桁区切り', () => {
  assert.equal(KP.formatNumber('1234567'), '1,234,567');
  assert.equal(KP.formatNumber('1234.5'), '1,234.5');
  assert.equal(KP.formatNumber('-987654'), '-987,654');
  assert.equal(KP.formatNumber('100'), '100');
  assert.equal(KP.formatNumber('0'), '0');
});

test('number: 数値でないものはそのまま、空は空', () => {
  assert.equal(KP.formatNumber(''), '');
  assert.equal(KP.formatNumber(null), '');
  assert.equal(KP.formatNumber('abc'), 'abc');
});

/* 日時整形 */
test('datetime: ISOをJST表示にする', () => {
  assert.equal(KP.formatDateTime('2026-11-29T01:00:00Z'), '2026/11/29 10:00');
  assert.equal(KP.formatDateTime('2026-01-01T15:30:00Z'), '2026/01/02 00:30');
});

test('datetime: オフセット指定と不正値', () => {
  assert.equal(KP.formatDateTime('2026-11-29T01:00:00Z', 0), '2026/11/29 01:00');
  assert.equal(KP.formatDateTime(''), '');
  assert.equal(KP.formatDateTime('not-a-date'), 'not-a-date');
});

test('date/time: 整形', () => {
  assert.equal(KP.formatDate('2026-11-29'), '2026/11/29');
  assert.equal(KP.formatDate(''), '');
  assert.equal(KP.formatTime('09:05:30'), '09:05');
  assert.equal(KP.formatTime('9:05'), '09:05');
});

/* 項目整形 */
test('field: 文字列と数値', () => {
  assert.equal(KP.formatFieldValue({ type: 'SINGLE_LINE_TEXT', value: 'abc' }).text, 'abc');
  assert.equal(KP.formatFieldValue({ type: 'NUMBER', value: '2500000' }).text, '2,500,000');
  assert.equal(KP.formatFieldValue({ type: 'CALC', value: '3000' }).text, '3,000');
});

test('field: 複数選択は連結', () => {
  assert.equal(KP.formatFieldValue({ type: 'CHECK_BOX', value: ['A', 'B'] }).text, 'A、B');
  assert.equal(KP.formatFieldValue({ type: 'MULTI_SELECT', value: [] }).text, '');
});

test('field: ユーザー選択は名前を連結', () => {
  const f = { type: 'USER_SELECT', value: [{ code: 'a', name: '山田' }, { code: 'b', name: '佐藤' }] };
  assert.equal(KP.formatFieldValue(f).text, '山田、佐藤');
  assert.equal(KP.formatFieldValue({ type: 'CREATOR', value: { code: 'a', name: '山田' } }).text, '山田');
});

test('field: 添付はファイル名のみ', () => {
  const f = { type: 'FILE', value: [{ name: '請求書.pdf', size: '100' }, { name: '見積書.xlsx' }] };
  const r = KP.formatFieldValue(f);
  assert.equal(r.kind, 'files');
  assert.deepEqual(r.files, ['請求書.pdf', '見積書.xlsx']);
});

test('field: サブテーブルは要約モデルになる', () => {
  const f = {
    type: 'SUBTABLE',
    value: [
      { id: '1', value: { '品目': { type: 'SINGLE_LINE_TEXT', value: 'りんご' }, '単価': { type: 'NUMBER', value: '1500' } } },
      { id: '2', value: { '品目': { type: 'SINGLE_LINE_TEXT', value: 'みかん' }, '単価': { type: 'NUMBER', value: '800' } } }
    ]
  };
  const r = KP.formatFieldValue(f);
  assert.equal(r.kind, 'subtable');
  assert.deepEqual(r.subtable.headers, ['品目', '単価']);
  assert.deepEqual(r.subtable.rows, [['りんご', '1,500'], ['みかん', '800']]);
  assert.equal(r.subtable.truncated, 0);
});

test('field: 空値と未知の型', () => {
  assert.equal(KP.formatFieldValue({ type: 'SINGLE_LINE_TEXT', value: '' }).text, '');
  assert.equal(KP.formatFieldValue(null).text, '');
  assert.equal(KP.formatFieldValue({ type: 'LOOKUP', value: 'X社' }).text, 'X社');
});

/* URL / ドメイン */
test('host: kintone標準ドメイン判定', () => {
  assert.equal(KP.isKintoneHost('example.cybozu.com'), true);
  assert.equal(KP.isKintoneHost('example.kintone.com'), true);
  assert.equal(KP.isKintoneHost('cybozu.com.evil.example'), false);
  assert.equal(KP.isKintoneHost('example.com'), false);
  assert.equal(KP.isKintoneHost(''), false);
});

test('url: アプリIDの抽出', () => {
  assert.equal(KP.parseAppIdFromUrl('https://x.cybozu.com/k/123/'), 123);
  assert.equal(KP.parseAppIdFromUrl('https://x.cybozu.com/k/45/?view=20'), 45);
  assert.equal(KP.parseAppIdFromUrl('https://x.cybozu.com/k/guest/7/89/'), 89);
  assert.equal(KP.parseAppIdFromUrl('https://x.cybozu.com/portal/'), null);
});

test('url: レコードIDの抽出', () => {
  assert.equal(KP.extractRecordIdFromHref('/k/123/show#record=42'), '42');
  assert.equal(KP.extractRecordIdFromHref('https://x.cybozu.com/k/1/show?record=7'), '7');
  assert.equal(KP.extractRecordIdFromHref('/k/123/'), null);
});

test('domain: カスタムドメインの検証とパターン化', () => {
  const ok = KP.originPatternForDomain('kintone.example.co.jp');
  assert.equal(ok.ok, true);
  assert.equal(ok.pattern, 'https://kintone.example.co.jp/*');
  assert.equal(KP.originPatternForDomain('https://kintone.example.co.jp/path').domain, 'kintone.example.co.jp');
  assert.equal(KP.originPatternForDomain('x.cybozu.com').ok, false);
  assert.equal(KP.originPatternForDomain('not a domain').ok, false);
  assert.equal(KP.originPatternForDomain('').ok, false);
});

/* クエリ */
test('query: 分割とクエリ文字列', () => {
  assert.deepEqual(KP.chunkIds([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(KP.chunkIds([], 100), []);
  assert.equal(KP.buildRecordsQuery(['1', '2']), '$id in ("1","2")');
  assert.equal(KP.buildRecordsQuery([]), '$id in ()');
});

/* 設定正規化 */
test('settings: 正規化と不正値の除去', () => {
  const s = KP.normalizeSettings({
    companyName: '株式会社テスト',
    customDomains: ['kintone.example.co.jp', 'x.cybozu.com', 'kintone.example.co.jp'],
    apps: { '12': { order: [' a ', 'a', 'b'], hidden: ['c'], hideOthers: 1 }, 'x': { order: [] } }
  });
  assert.equal(s.companyName, '株式会社テスト');
  assert.deepEqual(s.customDomains, ['kintone.example.co.jp']);
  assert.deepEqual(s.apps['12'], { order: ['a', 'b'], hidden: ['c'], hideOthers: true });
  assert.equal(s.apps.x, undefined);
});

/* 帳票モデル */
const fieldsProps = {
  '会社名': { label: '会社名', type: 'SINGLE_LINE_TEXT' },
  '金額': { label: '金額', type: 'NUMBER' },
  '内部メモ': { label: '内部メモ', type: 'SINGLE_LINE_TEXT' },
  'レコード番号': { label: 'レコード番号', type: 'RECORD_NUMBER' }
};
function sampleRecord(id, company, amount) {
  return {
    $id: { type: '__ID__', value: String(id) },
    $revision: { type: '__REVISION__', value: '1' },
    'レコード番号': { type: 'RECORD_NUMBER', value: String(100 + id) },
    '会社名': { type: 'SINGLE_LINE_TEXT', value: company },
    '金額': { type: 'NUMBER', value: String(amount) },
    '内部メモ': { type: 'SINGLE_LINE_TEXT', value: '秘' }
  };
}

test('model: 基本構築 (システム項目は既定で除外)', () => {
  const m = KP.buildPrintModel({
    records: [sampleRecord(1, 'A社', 12000)],
    fieldsProps,
    settings: { companyName: '自社', reportTitle: '' },
    now: new Date(2026, 10, 29, 13, 45)
  });
  assert.equal(m.blocks.length, 1);
  assert.equal(m.blocks[0].recordId, '1');
  assert.equal(m.blocks[0].recordNumber, '101');
  const codes = m.blocks[0].rows.map((r) => r.code);
  assert.ok(!codes.includes('$id'));
  assert.ok(!codes.includes('$revision'));
  assert.equal(m.blocks[0].rows.find((r) => r.code === '金額').formatted.text, '12,000');
  assert.equal(m.companyName, '自社');
  assert.equal(m.title, 'レコード帳票');
  assert.equal(m.printedAt, '2026/11/29 13:45');
});

test('model: アプリ設定の非表示と順序が効く', () => {
  const m = KP.buildPrintModel({
    records: [sampleRecord(2, 'B社', 500)],
    fieldsProps,
    appSettings: { order: ['金額', '会社名'], hidden: ['内部メモ'] }
  });
  const codes = m.blocks[0].rows.map((r) => r.code);
  assert.deepEqual(codes.slice(0, 2), ['金額', '会社名']);
  assert.ok(!codes.includes('内部メモ'));
});

test('model: hideOthers は表示順だけにする', () => {
  const m = KP.buildPrintModel({
    records: [sampleRecord(3, 'C社', 700)],
    fieldsProps,
    appSettings: { order: ['会社名'], hideOthers: true }
  });
  assert.deepEqual(m.blocks[0].rows.map((r) => r.code), ['会社名']);
});

test('model: 項目定義なしでもレコードのキーで作れる', () => {
  const m = KP.buildPrintModel({ records: [sampleRecord(4, 'D社', 900)] });
  assert.equal(m.blocks[0].rows.find((r) => r.code === '会社名').label, '会社名');
  assert.equal(m.blocks[0].rows.find((r) => r.code === '会社名').formatted.text, 'D社');
});

/* 印刷HTML */
test('html: ブロックと改ページクラス', () => {
  const m = KP.buildPrintModel({
    records: [sampleRecord(1, 'A社', 100), sampleRecord(2, 'B社', 200)],
    fieldsProps,
    settings: { companyName: '自社', reportTitle: '請求一覧' },
    now: new Date(2026, 10, 29, 9, 0)
  });
  const html = KP.renderPrintHtml(m);
  assert.ok(html.includes('請求一覧'));
  assert.ok(html.includes('自社'));
  assert.ok(html.includes('2026/11/29 09:00'));
  assert.equal((html.match(/<section class="pp-block/g) || []).length, 2);
  assert.equal((html.match(/pp-page-break/g) || []).length, 1);
  assert.ok(html.includes('No. 101'));
});

test('html: 特殊文字はエスケープされる', () => {
  const m = KP.buildPrintModel({
    records: [sampleRecord(1, '<script>alert(1)</script>', 100)],
    fieldsProps
  });
  const html = KP.renderPrintHtml(m);
  assert.ok(!html.includes('<script>alert(1)'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('chunks: 印刷分割計画', () => {
  assert.deepEqual(KP.planChunks(250, 100), [
    { start: 0, count: 100 }, { start: 100, count: 100 }, { start: 200, count: 50 }
  ]);
  assert.deepEqual(KP.planChunks(0), []);
});

console.log('\nAll ' + passed + ' tests passed.');
