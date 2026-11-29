/**
 * PrintPack 追加検証セット (改善ループ用)
 * 仕様の端: 項目型の多様性、空値、大量データ、特殊文字、設定の不正値などを狙う。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const KP = require('../lib.js');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok -', name);
  } catch (e) {
    failed++;
    console.log('FAIL -', name, '\n  ', String(e.message).split('\n').join('\n   '));
  }
}

/* 数値の端 */
test('number: 巨大数・小数・負数', () => {
  assert.equal(KP.formatNumber('1234567890123'), '1,234,567,890,123');
  assert.equal(KP.formatNumber('0.5'), '0.5');
  assert.equal(KP.formatNumber('-1234.56'), '-1,234.56');
  assert.equal(KP.formatNumber('1000000.100'), '1,000,000.100');
});

test('number: カンマ入り・符号付きは壊さずそのまま', () => {
  assert.equal(KP.formatNumber('1,000'), '1,000');
  assert.equal(KP.formatNumber('+100'), '+100');
  assert.equal(KP.formatNumber('  2500 '), '2,500');
});

/* 日時の端 */
test('datetime: タイムゾーン付きISOはJST表示に直る', () => {
  assert.equal(KP.formatDateTime('2026-11-29T10:00:00+09:00'), '2026/11/29 10:00');
  assert.equal(KP.formatDateTime('2026-11-29T10:00:00.123Z'), '2026/11/29 19:00');
});

test('datetime: CREATED_TIME / UPDATED_TIME 型も整形される', () => {
  assert.equal(KP.formatFieldValue({ type: 'CREATED_TIME', value: '2026-01-01T00:00:00Z' }).text, '2026/01/01 09:00');
  assert.equal(KP.formatFieldValue({ type: 'UPDATED_TIME', value: '2026-01-01T00:00:00Z' }).text, '2026/01/01 09:00');
});

test('date: ゼロ埋めなしは壊さずそのまま返す', () => {
  assert.equal(KP.formatDate('2026-1-5'), '2026-1-5');
  assert.equal(KP.formatDate(null), '');
});

/* 項目型の多様性 */
test('field: 単一選択の null / 組織・グループ選択', () => {
  assert.equal(KP.formatFieldValue({ type: 'DROP_DOWN', value: null }).text, '');
  assert.equal(KP.formatFieldValue({ type: 'ORGANIZATION_SELECT', value: [{ code: 'x', name: '営業部' }] }).text, '営業部');
  assert.equal(KP.formatFieldValue({ type: 'GROUP_SELECT', value: [{ code: 'g', name: '管理者' }] }).text, '管理者');
});

test('field: 名前のないユーザー要素は飛ばす', () => {
  const f = { type: 'USER_SELECT', value: [{ code: 'a' }, { code: 'b', name: '佐藤' }] };
  assert.equal(KP.formatFieldValue(f).text, '佐藤');
});

test('field: 添付の欠けた要素と null', () => {
  const r = KP.formatFieldValue({ type: 'FILE', value: [{ size: '10' }, { name: 'a.pdf' }] });
  assert.deepEqual(r.files, ['a.pdf']);
  assert.deepEqual(KP.formatFieldValue({ type: 'FILE', value: null }).files, []);
});

test('field: リッチテキストはタグを除去して改行を残す', () => {
  const f = { type: 'RICH_TEXT', value: '<p>一行目</p><p>二行目<br>三行目</p>' };
  assert.equal(KP.formatFieldValue(f).text, '一行目\n二行目\n三行目');
  const g = { type: 'RICH_TEXT', value: '<p>a &amp; b</p>' };
  assert.equal(KP.formatFieldValue(g).text, 'a & b');
});

test('field: リンクとステータスとカテゴリ', () => {
  assert.equal(KP.formatFieldValue({ type: 'LINK', value: 'https://example.com' }).text, 'https://example.com');
  assert.equal(KP.formatFieldValue({ type: 'STATUS', value: '完了' }).text, '完了');
  assert.equal(KP.formatFieldValue({ type: 'CATEGORY', value: ['A', 'B'] }).text, 'A、B');
});

test('field: 計算フィールドの文字列数値と非数値', () => {
  assert.equal(KP.formatFieldValue({ type: 'CALC', value: '1234567.89' }).text, '1,234,567.89');
  assert.equal(KP.formatFieldValue({ type: 'CALC', value: 'エラー' }).text, 'エラー');
});

/* サブテーブルの端 */
test('subtable: 行数上限で切り捨てて超過数を返す', () => {
  const rows = [];
  for (let i = 0; i < 25; i++) {
    rows.push({ id: String(i), value: { '品目': { type: 'SINGLE_LINE_TEXT', value: '品' + i } } });
  }
  const st = KP.summarizeSubtable({ type: 'SUBTABLE', value: rows });
  assert.equal(st.rows.length, 20);
  assert.equal(st.totalRows, 25);
  assert.equal(st.truncated, 5);
});

test('subtable: 行ごとに違う項目コードをヘッダーに集める', () => {
  const f = {
    type: 'SUBTABLE',
    value: [
      { id: '1', value: { 'A': { type: 'SINGLE_LINE_TEXT', value: 'a' } } },
      { id: '2', value: { 'B': { type: 'SINGLE_LINE_TEXT', value: 'b' } } }
    ]
  };
  const st = KP.summarizeSubtable(f);
  assert.deepEqual(st.headers, ['A', 'B']);
  assert.deepEqual(st.rows, [['a', ''], ['', 'b']]);
});

test('subtable: 空とnullは空モデル', () => {
  assert.deepEqual(KP.summarizeSubtable({ type: 'SUBTABLE', value: [] }), { headers: [], rows: [], totalRows: 0, truncated: 0 });
  assert.equal(KP.summarizeSubtable(null).totalRows, 0);
});

/* モデル構築の端 */
test('model: 定義にない項目は後ろ、定義だけの項目は出ない', () => {
  const rec = {
    $id: { type: '__ID__', value: '9' },
    '定義外': { type: 'SINGLE_LINE_TEXT', value: 'x' },
    '会社名': { type: 'SINGLE_LINE_TEXT', value: 'E社' }
  };
  const m = KP.buildPrintModel({
    records: [rec],
    fieldsProps: {
      '会社名': { label: '会社名', type: 'SINGLE_LINE_TEXT' },
      '未使用': { label: '未使用', type: 'SINGLE_LINE_TEXT' }
    }
  });
  const codes = m.blocks[0].rows.map((r) => r.code);
  assert.deepEqual(codes, ['会社名', '定義外']);
});

test('model: order に存在しないコードがあっても壊れない', () => {
  const rec = { $id: { type: '__ID__', value: '1' }, '会社名': { type: 'SINGLE_LINE_TEXT', value: 'F社' } };
  const m = KP.buildPrintModel({ records: [rec], appSettings: { order: ['存在しない', '会社名'] } });
  assert.deepEqual(m.blocks[0].rows.map((r) => r.code), ['会社名']);
});

test('model: 空のレコード配列と null 値の項目', () => {
  assert.deepEqual(KP.buildPrintModel({ records: [] }).blocks, []);
  const rec = { $id: { type: '__ID__', value: '1' }, '会社名': { type: 'SINGLE_LINE_TEXT', value: null } };
  const m = KP.buildPrintModel({ records: [rec] });
  assert.equal(m.blocks[0].rows[0].formatted.text, '');
});

test('model: レコード番号がない場合は ID 見出しになる', () => {
  const rec = { $id: { type: '__ID__', value: '77' }, '会社名': { type: 'SINGLE_LINE_TEXT', value: 'G社' } };
  const html = KP.renderPrintHtml(KP.buildPrintModel({ records: [rec] }));
  assert.ok(html.includes('ID 77'));
});

/* HTML生成の端 */
test('html: ラベルと会社名の特殊文字もエスケープする', () => {
  const rec = { $id: { type: '__ID__', value: '1' }, 'x': { type: 'SINGLE_LINE_TEXT', value: 'v' } };
  const m = KP.buildPrintModel({
    records: [rec],
    fieldsProps: { 'x': { label: '<b>太字</b>', type: 'SINGLE_LINE_TEXT' } },
    settings: { companyName: 'A&B 商会', reportTitle: '<タイトル>' }
  });
  const html = KP.renderPrintHtml(m);
  assert.ok(!html.includes('<b>太字</b>'));
  assert.ok(html.includes('A&amp;B 商会'));
  assert.ok(html.includes('&lt;タイトル&gt;'));
});

test('html: 複数行テキストは br になる', () => {
  const rec = { $id: { type: '__ID__', value: '1' }, '備考': { type: 'MULTI_LINE_TEXT', value: '一行目\n二行目' } };
  const html = KP.renderPrintHtml(KP.buildPrintModel({ records: [rec] }));
  assert.ok(html.includes('一行目<br>二行目'));
});

test('html: 空値は (未入力)、空サブテーブルは (なし)', () => {
  const rec = {
    $id: { type: '__ID__', value: '1' },
    '備考': { type: 'MULTI_LINE_TEXT', value: '' },
    '明細': { type: 'SUBTABLE', value: [] }
  };
  const html = KP.renderPrintHtml(KP.buildPrintModel({ records: [rec] }));
  assert.ok(html.includes('(未入力)'));
  assert.ok(html.includes('(なし)'));
});

test('html: サブテーブルの超過分は注記が出る', () => {
  const rows = [];
  for (let i = 0; i < 23; i++) rows.push({ id: String(i), value: { '品目': { type: 'SINGLE_LINE_TEXT', value: '品' } } });
  const rec = { $id: { type: '__ID__', value: '1' }, '明細': { type: 'SUBTABLE', value: rows } };
  const html = KP.renderPrintHtml(KP.buildPrintModel({ records: [rec] }));
  assert.ok(html.includes('他 3 行 (全 23 行)'));
});

test('html: 長い文字列でもそのまま出力できる', () => {
  const long = 'あ'.repeat(10000);
  const rec = { $id: { type: '__ID__', value: '1' }, '備考': { type: 'MULTI_LINE_TEXT', value: long } };
  const html = KP.renderPrintHtml(KP.buildPrintModel({ records: [rec] }));
  assert.ok(html.includes(long));
});

/* URL・ドメインの端 */
test('url: アプリIDの不正パターン', () => {
  assert.equal(KP.parseAppIdFromUrl('https://x.cybozu.com/k/123/show#record=1'), 123);
  assert.equal(KP.parseAppIdFromUrl('https://x.cybozu.com/k/0/'), null);
  assert.equal(KP.parseAppIdFromUrl('https://x.cybozu.com/k/abc/'), null);
  assert.equal(KP.parseAppIdFromUrl(''), null);
  assert.equal(KP.parseGuestSpaceId('https://x.cybozu.com/k/guest/5/123/'), 5);
  assert.equal(KP.parseGuestSpaceId('https://x.cybozu.com/k/123/'), null);
});

test('domain: 大文字・不正形式', () => {
  assert.equal(KP.originPatternForDomain('KINTONE.Example.CO.JP').domain, 'kintone.example.co.jp');
  assert.equal(KP.originPatternForDomain('example').ok, false);
  assert.equal(KP.originPatternForDomain('-bad.example.com').ok, false);
  assert.equal(KP.originPatternForDomain('bad..com').ok, false);
});

/* クエリ・設定の端 */
test('query: 引用符混じりのIDは除去される', () => {
  assert.equal(KP.buildRecordsQuery(['1"2']), '$id in ("12")');
});

test('settings: 長すぎる会社名は切り詰める', () => {
  const s = KP.normalizeSettings({ companyName: 'あ'.repeat(150) });
  assert.equal(s.companyName.length, 100);
});

test('chunks: 異常な件数でも壊れない', () => {
  assert.deepEqual(KP.planChunks(-5), []);
  assert.deepEqual(KP.planChunks(10, 0), [{ start: 0, count: 10 }]);
  assert.deepEqual(KP.chunkIds([1, 2], 0), [[1], [2]].length === 2 ? [[1, 2]] : []);
});

/* 改善ループ第2ラウンドで追加した端 */
test('datetime: 日付のみの文字列は時刻を付けず日付表示にする', () => {
  assert.equal(KP.formatDateTime('2026-11-29'), '2026/11/29');
  assert.equal(KP.formatFieldValue({ type: 'DATETIME', value: '2026-11-29' }).text, '2026/11/29');
});

test('html: CRLF の複数行も br になる', () => {
  const rec = { $id: { type: '__ID__', value: '1' }, '備考': { type: 'MULTI_LINE_TEXT', value: '一行目\r\n二行目\r三行目' } };
  const html = KP.renderPrintHtml(KP.buildPrintModel({ records: [rec] }));
  assert.ok(html.includes('一行目<br>二行目<br>三行目'), 'CRLF/CR が改行として扱われる: ' + html.slice(0, 200));
  assert.ok(!html.includes('\r'));
});

test('html: サブテーブルセルと添付名の特殊文字をエスケープする', () => {
  const rec = {
    $id: { type: '__ID__', value: '1' },
    '明細': { type: 'SUBTABLE', value: [{ id: '1', value: { '品目': { type: 'SINGLE_LINE_TEXT', value: '<img src=x>' } } }] },
    '添付': { type: 'FILE', value: [{ name: 'a<b>.pdf' }] }
  };
  const html = KP.renderPrintHtml(KP.buildPrintModel({ records: [rec] }));
  assert.ok(!html.includes('<img src=x>'));
  assert.ok(html.includes('&lt;img src=x&gt;'));
  assert.ok(html.includes('a&lt;b&gt;.pdf'));
});

test('html: サブテーブルセルの複数行も br になる', () => {
  const rec = {
    $id: { type: '__ID__', value: '1' },
    '明細': { type: 'SUBTABLE', value: [{ id: '1', value: { '品目': { type: 'MULTI_LINE_TEXT', value: '上\n下' } } }] }
  };
  const html = KP.renderPrintHtml(KP.buildPrintModel({ records: [rec] }));
  assert.ok(html.includes('上<br>下'));
});

console.log('\nedge-lib: ' + passed + ' passed, ' + failed + ' failed.');
if (failed > 0) process.exit(1);
