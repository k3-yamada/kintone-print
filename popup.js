/**
 * PrintPack ポップアップ
 * 現在のタブが kintone かどうかを表示する。
 * カスタムドメインで許可済みの場合は、このページへの注入 (有効化) を行う。
 */
(function () {
'use strict';

var KP = window.KintonePrint;
var statusEl = document.getElementById('status');
var activateBtn = document.getElementById('activateBtn');

document.getElementById('optionsBtn').addEventListener('click', function () {
  chrome.runtime.openOptionsPage();
});

function setStatus(text, cls) {
  statusEl.textContent = text;
  statusEl.className = 'status' + (cls ? ' ' + cls : '');
}

async function init() {
  var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  var tab = tabs[0];
  if (!tab || !tab.url) {
    setStatus('現在のタブのURLを取得できませんでした。', 'warn');
    return;
  }
  var url;
  try { url = new URL(tab.url); } catch (e) {
    setStatus('kintone のページではありません。', 'warn');
    return;
  }
  var appId = KP.parseAppIdFromUrl(tab.url);
  if (KP.isKintoneHost(url.hostname)) {
    if (appId) {
      setStatus('kintone のアプリ画面です (アプリID: ' + appId + ')。一覧画面では各行にチェックボックスが付きます。', 'ok');
    } else {
      setStatus('kintone のドメインです。アプリの一覧画面を開いてください。', 'ok');
    }
    return;
  }
  // カスタムドメインの可能性を確認する
  var stored = await chrome.storage.local.get(['printpackSettings']);
  var settings = KP.normalizeSettings(stored.printpackSettings);
  var isCustom = settings.customDomains.indexOf(url.hostname) >= 0;
  if (!isCustom) {
    setStatus('kintone のページではありません。カスタムドメインの場合は、設定でドメインを追加してください。', 'warn');
    return;
  }
  var pattern = 'https://' + url.hostname + '/*';
  var granted = await chrome.permissions.contains({ origins: [pattern] });
  if (!granted) {
    setStatus('カスタムドメイン ' + url.hostname + ' のアクセス許可がまだありません。設定画面で許可してください。', 'warn');
    return;
  }
  setStatus('カスタムドメインの kintone です。「このページで有効化する」を押すと一覧にチェックボックスが付きます。', 'ok');
  activateBtn.hidden = false;
  activateBtn.addEventListener('click', async function () {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['lib.js', 'content.js']
      });
      setStatus('有効化しました。一覧画面にツールバーとチェックボックスが表示されます。', 'ok');
      activateBtn.hidden = true;
    } catch (e) {
      setStatus('有効化に失敗しました: ' + e.message, 'warn');
    }
  });
}

init().catch(function (e) { setStatus('エラー: ' + e.message, 'warn'); });

})();
