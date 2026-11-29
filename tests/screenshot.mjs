/**
 * PrintPack ストア用スクリーンショット生成 (1280x800)
 * 実 Chromium に拡張を読み込み、モック一覧で2件選んで開いた印刷ビューを
 * 撮影して store-assets/screenshot-1.png に保存する。
 * データはすべてモック用の架空データ。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockServer } from './mock-server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const PORT = 9349;
const WEB_PORT = 8933;

function findChrome() {
  const candidates = [process.env.CHROME_BIN].filter(Boolean);
  const pwRoot = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    for (const d of fs.readdirSync(pwRoot).sort().reverse()) {
      if (/^chromium-\d+$/.test(d)) candidates.push(path.join(pwRoot, d, 'chrome-linux', 'chrome'));
    }
  }
  candidates.push('/opt/meta-chromium/chrome', 'google-chrome', 'chromium');
  for (const c of candidates) if (c.includes('/') && fs.existsSync(c)) return c;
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
  throw new Error('接続できません: ' + url);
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
    if (r.exceptionDetails) throw new Error('評価エラー: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  }
}

async function connectTo(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const cdp = new CDP(ws);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'printpack-shot-ext-'));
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

const server = await startMockServer(WEB_PORT);
const extDir = makeTestExtension();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'printpack-shot-prof-'));
const chrome = spawn(findChrome(), [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--window-size=1280,800',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  `--disable-extensions-except=${extDir}`,
  `--load-extension=${extDir}`,
  'about:blank',
], { stdio: 'ignore' });

try {
  await waitJson(`http://127.0.0.1:${PORT}/json/version`);
  const extId = await waitFor(async () => {
    const targets = await waitJson(`http://127.0.0.1:${PORT}/json/list`);
    const sw = targets.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'));
    return sw ? sw.url.split('/')[2] : null;
  }, 50, 'service worker');

  /* 設定画面で会社名とタイトルを入れる (実UI経由) */
  const optCreated = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`chrome-extension://${extId}/options.html`)}`, { method: 'PUT' }).then((r) => r.json());
  const options = await connectTo(optCreated);
  // 設定画面の初期化 (保存済み設定の読み込み) が終わるまで待ってから入力する
  await waitFor(() => options.evaluate(`document.readyState === 'complete'`), 50, '設定画面');
  await sleep(700);
  await options.evaluate(`{
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('companyName', '株式会社サンプル');
    set('reportTitle', '顧客一覧');
    document.getElementById('saveBtn').click();
  }`);
  await waitFor(() => options.evaluate(
    `chrome.storage.local.get(['printpackSettings']).then(r => r.printpackSettings && r.printpackSettings.companyName === '株式会社サンプル')`
  ), 50, '設定の保存');

  /* モック一覧で2件選んで印刷ビューを開く */
  const listCreated = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`http://127.0.0.1:${WEB_PORT}/k/123/`)}`, { method: 'PUT' }).then((r) => r.json());
  const page = await connectTo(listCreated);
  await waitFor(() => page.evaluate(`!!document.getElementById('printpack-toolbar')`), 50, 'ツールバー');
  await page.evaluate(`{
    document.querySelector('.pp-check[data-record-id="1"]').click();
    document.querySelector('.pp-check[data-record-id="2"]').click();
    document.querySelector('#printpack-toolbar .pp-print').click();
  }`);
  const printTarget = await waitFor(async () => {
    const targets = await waitJson(`http://127.0.0.1:${PORT}/json/list`);
    return targets.find((t) => t.type === 'page' && t.url.includes('print.html')) || null;
  }, 60, '印刷タブ');
  const print = await connectTo(printTarget);
  await print.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await waitFor(() => print.evaluate(`document.querySelectorAll('#sheet .pp-block').length === 2`), 60, '帳票');
  await sleep(400);

  const shot = await print.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const out = path.join(root, 'store-assets', 'screenshot-1.png');
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log('wrote', out);
} finally {
  chrome.kill('SIGKILL');
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
  fs.rmSync(extDir, { recursive: true, force: true });
}
