/**
 * PrintPack background (service worker)
 * - content script からの依頼で印刷ビュー (print.html) を新しいタブで開く
 * - 設定で追加されたカスタムドメインでは、許可済みオリジンへの遷移時に
 *   content script を動的に注入する
 */
'use strict';

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'printpack:openPrint') {
    chrome.tabs.create({ url: chrome.runtime.getURL('print.html') })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true; // 非同期応答
  }
  return false;
});

/** 許可済みカスタムドメインのオリジン一覧を返す */
async function customOrigins() {
  const { printpackSettings } = await chrome.storage.local.get(['printpackSettings']);
  const domains = (printpackSettings && printpackSettings.customDomains) || [];
  return domains.map((d) => 'https://' + d + '/*');
}

/** URL が許可済みカスタムドメイン配下かどうか */
function matchesCustom(url, patterns) {
  try {
    const u = new URL(url);
    return patterns.some((p) => {
      // パターンは https://domain/* の形だけを扱う
      const host = p.replace(/^https:\/\//, '').replace(/\/\*$/, '');
      return u.protocol === 'https:' && u.hostname === host;
    });
  } catch {
    return false;
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete' || !tab.url) return;
  if (!/\/k\//.test(tab.url)) return;
  const patterns = await customOrigins();
  if (patterns.length === 0 || !matchesCustom(tab.url, patterns)) return;
  const granted = await chrome.permissions.contains({ origins: patterns });
  if (!granted) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['lib.js', 'content.js']
    });
  } catch {
    /* 注入できないページでは何もしない */
  }
});
