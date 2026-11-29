/**
 * PrintPack E2E: Chromium (headless) に拡張を読み込み、kintone 一覧を模した
 * モックページで「チェック追加 → 選択 → API取得 (モック) → 印刷ビュー生成」
 * の一連の流れを実際に検証する。
 *
 * モックドメインへの注入のため、拡張のコピーを作り manifest の
 * content_scripts / host_permissions に http://127.0.0.1 を追加して使う。
 * 出荷用 manifest は変更しない。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { startMockServer } from './mock-server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const PORT = 9347;
const WEB_PORT = 8931;
const LIST_URL = `http://127.0.0.1:${WEB_PORT}/k/123/`;

function findChrome() {
  const candidates = [process.env.CHROME_BIN].filter(Boolean);
  const pwRoot = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    for (const d of fs.readdirSync(pwRoot).sort().reverse()) {
      if (/^chromium-\d+$/.test(d)) candidates.push(path.join(pwRoot, d, 'chrome-linux', 'chrome'));
    }
  }
  candidates.push('/opt/meta-chromium/chrome', 'google-chrome', 'chromium');
  for (const c of candidates) {
    if (c.includes('/') && fs.existsSync(c)) return c;
  }
  return 'chromium';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitJson(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { /* 起動待ち */ }
    await sleep(200);
  }
  throw new Error('DevTools エンドポイントに接続できません: ' + url);
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error('ページ内評価エラー: ' + JSON.stringify(r.exceptionDetails).slice(0, 500));
    }
    return r.result.value;
  }
}

async function connectTo(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const cdp = new CDP(ws);
  await cdp.send('Runtime.enable');
  return cdp;
}

async function waitFor(fn, tries = 50, label = '') {
  for (let i = 0; i < tries; i++) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(200);
  }
  throw new Error('タイムアウト: ' + label);
}

/* テスト用コピーを作る */
function makeTestExtension() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'printpack-ext-'));
  fs.cpSync(root, dir, {
    recursive: true,
    filter: (src) => !src.includes(`${path.sep}tests`) && !src.endsWith('.zip')
  });
  const mPath = path.join(dir, 'manifest.json');
  const m = JSON.parse(fs.readFileSync(mPath, 'utf-8'));
  m.host_permissions.push('http://127.0.0.1/*');
  m.content_scripts[0].matches.push('http://127.0.0.1/k/*');
  fs.writeFileSync(mPath, JSON.stringify(m, null, 2));
  return dir;
}

let passed = 0;
function ok(name) { passed++; console.log('ok -', name); }

const server = await startMockServer(WEB_PORT);
const extDir = makeTestExtension();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'printpack-prof-'));
const chrome = spawn(findChrome(), [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  `--disable-extensions-except=${extDir}`,
  `--load-extension=${extDir}`,
  'about:blank',
], { stdio: 'ignore' });

try {
  await waitJson(`http://127.0.0.1:${PORT}/json/version`);

  /* 拡張のIDを特定 */
  const extId = await waitFor(async () => {
    const targets = await waitJson(`http://127.0.0.1:${PORT}/json/list`);
    const sw = targets.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'));
    return sw ? sw.url.split('/')[2] : null;
  }, 50, 'service worker');
  ok('拡張が読み込まれた');

  /* モック一覧ページを開く */
  const created = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(LIST_URL)}`, { method: 'PUT' }).then((r) => r.json());
  const page = await connectTo(created);

  await waitFor(() => page.evaluate(`!!document.getElementById('printpack-toolbar')`), 50, 'ツールバー');
  ok('一覧にツールバーが追加された');

  const checkCount = await page.evaluate(`document.querySelectorAll('.pp-check').length`);
  assert.equal(checkCount, 3);
  ok('3行すべてにチェックボックスが付いた');

  /* 2件選択 */
  await page.evaluate(`{
    for (const id of ['1', '2']) {
      const cb = document.querySelector('.pp-check[data-record-id="' + id + '"]');
      cb.click();
    }
    document.querySelector('#printpack-toolbar .pp-count').textContent;
  }`);
  const countText = await page.evaluate(`document.querySelector('#printpack-toolbar .pp-count').textContent`);
  assert.equal(countText, '2 件選択中');
  ok('選択件数が表示される');

  /* 全選択 → 解除 */
  await page.evaluate(`document.querySelector('#printpack-toolbar .pp-all').click()`);
  assert.equal(await page.evaluate(`document.querySelector('#printpack-toolbar .pp-count').textContent`), '3 件選択中');
  await page.evaluate(`document.querySelector('#printpack-toolbar .pp-none').click()`);
  assert.equal(await page.evaluate(`document.querySelector('#printpack-toolbar .pp-count').textContent`), '0 件選択中');
  ok('全選択と解除が動く');

  /* 未選択で印刷ボタンを押すとエラー表示 */
  await page.evaluate(`document.querySelector('#printpack-toolbar .pp-print').click()`);
  await sleep(300);
  const errText = await page.evaluate(`document.querySelector('#printpack-toolbar .pp-status').textContent`);
  assert.ok(errText.includes('選択されていません'));
  ok('未選択ではエラーを表示する');

  /* 1と2を選んで印刷ビューを開く */
  await page.evaluate(`{
    for (const id of ['1', '2']) document.querySelector('.pp-check[data-record-id="' + id + '"]').click();
    document.querySelector('#printpack-toolbar .pp-print').click();
  }`);
  const printTarget = await waitFor(async () => {
    const targets = await waitJson(`http://127.0.0.1:${PORT}/json/list`);
    return targets.find((t) => t.type === 'page' && t.url.includes('print.html')) || null;
  }, 50, '印刷ビューのタブ');
  ok('印刷ビューのタブが開いた');

  const print = await connectTo(printTarget);
  await waitFor(() => print.evaluate(`document.querySelectorAll('#sheet .pp-block').length === 2`), 50, '帳票ブロック');
  ok('選択した2件分の帳票ブロックが生成された');

  const sheetText = await print.evaluate(`document.getElementById('sheet').innerText`);
  assert.ok(sheetText.includes('株式会社アルファ<商会>'), '会社名 (特殊文字) が表示される');
  assert.ok(sheetText.includes('1,250,000'), '金額が桁区切りで表示される');
  assert.ok(sheetText.includes('2026/11/01'), '日付が整形される');
  assert.ok(sheetText.includes('2026/11/29 10:00'), '日時がJSTで表示される');
  assert.ok(sheetText.includes('山田、佐藤'), '担当者が連結表示される');
  assert.ok(sheetText.includes('請求書.pdf'), '添付はファイル名が表示される');
  assert.ok(sheetText.includes('作業費') && sheetText.includes('800,000'), 'サブテーブルの中身が表示される');
  assert.ok(sheetText.includes('No. 101') && sheetText.includes('No. 102'), 'レコード番号が見出しになる');
  assert.ok(!sheetText.includes('ガンマ商店'), '選択していないレコードは含まれない');
  ok('項目整形 (金額・日付・日時・ユーザー・添付・サブテーブル) が正しい');

  const breakCount = await print.evaluate(`document.querySelectorAll('#sheet .pp-page-break').length`);
  assert.equal(breakCount, 1);
  ok('2ブロック目は改ページになる');

  const hasPrintBtn = await print.evaluate(`!!document.getElementById('printBtn')`);
  assert.equal(hasPrintBtn, true);
  ok('印刷ボタンがある');

  /* ジョブは使用後に消える: リロードすると空表示になる */
  await print.evaluate(`location.reload()`);
  await waitFor(() => print.evaluate(`!document.getElementById('empty').hidden`), 50, '空表示');
  ok('印刷ジョブは使用後に削除される');

  console.log('\nAll ' + passed + ' E2E checks passed.');
} finally {
  chrome.kill('SIGKILL');
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
  fs.rmSync(extDir, { recursive: true, force: true });
}
