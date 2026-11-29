/**
 * PrintPack 追加検証 E2E (改善ループ用)
 * 端のシナリオを実 Chromium で検証する:
 *  1. 大量選択 (105件): API が 100件ずつに分割され、全件の帳票が生成される
 *  2. records API が 500 を返すと、理由が画面に表示される
 *  3. fields API が 404 でも、項目定義なしで印刷ビューが生成される
 * モックの仕組みは e2e.mjs と同じ (テスト用コピーにモック用オリジンを追加)。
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
const PORT = 9348;
const WEB_PORT = 8932;
const BASE = `http://127.0.0.1:${WEB_PORT}`;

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

async function waitFor(fn, tries = 60, label = '') {
  for (let i = 0; i < tries; i++) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(200);
  }
  throw new Error('タイムアウト: ' + label);
}

function makeTestExtension() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'printpack-edge-ext-'));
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
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log('ok -', name);
  } catch (e) {
    failed++;
    console.log('FAIL -', name, '\n  ', String(e.message).split('\n').join('\n   '));
  }
}

const server = await startMockServer(WEB_PORT);
const extDir = makeTestExtension();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'printpack-edge-prof-'));
const chrome = spawn(findChrome(), [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  `--disable-extensions-except=${extDir}`,
  `--load-extension=${extDir}`,
  'about:blank',
], { stdio: 'ignore' });

async function openPage(url) {
  const created = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json());
  const cdp = await connectTo(created);
  await waitFor(() => cdp.evaluate(`!!document.getElementById('printpack-toolbar')`), 60, 'ツールバー: ' + url);
  return cdp;
}

/** 現在の印刷タブのID集合 (新規タブの特定用) */
async function printTabIds() {
  const targets = await waitJson(`http://127.0.0.1:${PORT}/json/list`);
  return new Set(targets.filter((t) => t.type === 'page' && t.url.includes('print.html')).map((t) => t.id));
}

/** knownIds に含まれない新しい印刷タブを待つ (/json/list の順序に依存しない) */
async function waitPrintTab(knownIds) {
  return waitFor(async () => {
    const targets = await waitJson(`http://127.0.0.1:${PORT}/json/list`);
    return targets.find((t) => t.type === 'page' && t.url.includes('print.html') && !knownIds.has(t.id)) || null;
  }, 60, '印刷タブ');
}

try {
  await waitJson(`http://127.0.0.1:${PORT}/json/version`);
  await waitFor(async () => {
    const targets = await waitJson(`http://127.0.0.1:${PORT}/json/list`);
    return targets.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://')) || null;
  }, 50, 'service worker');

  /* シナリオ1: 大量選択 (105件) */
  await check('大量選択: 105件全件の帳票が生成され、APIは分割される', async () => {
    const page = await openPage(`${BASE}/k/124/`);
    const checks = await page.evaluate(`document.querySelectorAll('.pp-check').length`);
    assert.equal(checks, 105);
    const before = server.requestCounts.records;
    await page.evaluate(`document.querySelector('#printpack-toolbar .pp-all').click()`);
    assert.equal(
      await page.evaluate(`document.querySelector('#printpack-toolbar .pp-count').textContent`),
      '105 件選択中'
    );
    const knownTabs = await printTabIds();
    await page.evaluate(`document.querySelector('#printpack-toolbar .pp-print').click()`);
    const printTarget = await waitPrintTab(knownTabs);
    const print = await connectTo(printTarget);
    await waitFor(() => print.evaluate(`document.querySelectorAll('#sheet .pp-block').length === 105`), 80, '105ブロック');
    const breaks = await print.evaluate(`document.querySelectorAll('#sheet .pp-page-break').length`);
    assert.equal(breaks, 104);
    const calls = server.requestCounts.records - before;
    assert.equal(calls, 2, 'records API は 100件 + 5件 の2回に分割される (実際: ' + calls + '回)');
    const text = await print.evaluate(`document.getElementById('sheet').innerText`);
    assert.ok(text.includes('テスト会社105'));
    assert.ok(text.includes('105,000'), '金額が桁区切りになる');
  });

  /* シナリオ2: records API エラー */
  await check('APIエラー: 500 のとき理由が画面に出る', async () => {
    const page = await openPage(`${BASE}/k/125/`);
    await page.evaluate(`{
      document.querySelector('.pp-check[data-record-id="1"]').click();
      document.querySelector('#printpack-toolbar .pp-print').click();
    }`);
    await waitFor(() => page.evaluate(
      `document.querySelector('#printpack-toolbar .pp-status').textContent.includes('500')`
    ), 60, 'エラー表示');
    const status = await page.evaluate(`document.querySelector('#printpack-toolbar .pp-status').textContent`);
    assert.ok(status.includes('エラー'));
  });

  /* シナリオ3: fields API が 404 でも印刷できる */
  await check('項目定義なし: fields 404 でもレコード情報だけで印刷できる', async () => {
    const page = await openPage(`${BASE}/k/126/`);
    const knownTabs = await printTabIds();
    await page.evaluate(`{
      document.querySelector('.pp-check[data-record-id="1"]').click();
      document.querySelector('.pp-check[data-record-id="2"]').click();
      document.querySelector('#printpack-toolbar .pp-print').click();
    }`);
    const printTarget = await waitPrintTab(knownTabs);
    const print = await connectTo(printTarget);
    try {
      await waitFor(() => print.evaluate(`document.querySelectorAll('#sheet .pp-block').length === 2`), 60, '2ブロック');
    } catch (e) {
      const diag = {
        listStatus: await page.evaluate(`document.querySelector('#printpack-toolbar .pp-status').textContent`).catch(() => '?'),
        printUrl: printTarget.url,
        blocks: await print.evaluate(`document.querySelectorAll('#sheet .pp-block').length`).catch(() => '?'),
        emptyHidden: await print.evaluate(`document.getElementById('empty').hidden`).catch(() => '?'),
        tabs: (await printTabIds()).size
      };
      throw new Error(e.message + ' / 診断: ' + JSON.stringify(diag));
    }
    const text = await print.evaluate(`document.getElementById('sheet').innerText`);
    assert.ok(text.includes('株式会社アルファ<商会>'));
    assert.ok(text.includes('1,250,000'));
  });

  console.log('\nedge-e2e: ' + passed + ' passed, ' + failed + ' failed.');
  if (failed > 0) process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
  fs.rmSync(extDir, { recursive: true, force: true });
}
