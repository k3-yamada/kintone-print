/**
 * PrintPack 設定ページ
 * 設定は chrome.storage.local の printpackSettings に保存する。
 * 形式は lib.js の normalizeSettings に合わせる。
 */
(function () {
'use strict';

var KP = window.KintonePrint;
var settings = KP.normalizeSettings(null);

function $(id) { return document.getElementById(id); }

function msg(id, text, isError) {
  var el = $(id);
  el.textContent = text || '';
  el.className = 'msg' + (isError ? ' error' : '');
}

async function load() {
  var stored = await chrome.storage.local.get(['printpackSettings']);
  settings = KP.normalizeSettings(stored.printpackSettings);
  $('companyName').value = settings.companyName;
  $('reportTitle').value = settings.reportTitle;
  renderDomains();
  renderApps();
}

async function save() {
  await chrome.storage.local.set({ printpackSettings: settings });
}

function renderDomains() {
  var ul = $('domainList');
  ul.innerHTML = '';
  settings.customDomains.forEach(function (d) {
    var li = document.createElement('li');
    li.textContent = d;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '削除';
    btn.addEventListener('click', async function () {
      settings.customDomains = settings.customDomains.filter(function (x) { return x !== d; });
      await save();
      chrome.permissions.remove({ origins: ['https://' + d + '/*'] }).catch(function () {});
      renderDomains();
      msg('domainMsg', d + ' を削除しました。');
    });
    li.appendChild(btn);
    ul.appendChild(li);
  });
}

function renderApps() {
  var el = $('appList');
  var ids = Object.keys(settings.apps);
  if (ids.length === 0) {
    el.textContent = 'アプリごとの設定はまだありません。';
    return;
  }
  el.innerHTML = ids.map(function (id) {
    var a = settings.apps[id];
    return 'アプリ ' + id + ': 表示順 ' + a.order.length + ' 項目 / 非表示 ' +
      a.hidden.length + ' 項目' + (a.hideOthers ? ' / 表示順だけ印刷' : '');
  }).join('<br>');
}

$('saveBtn').addEventListener('click', async function () {
  settings.companyName = $('companyName').value;
  settings.reportTitle = $('reportTitle').value;
  settings = KP.normalizeSettings(settings);
  await save();
  msg('saveMsg', '保存しました。');
});

$('addDomainBtn').addEventListener('click', async function () {
  var r = KP.originPatternForDomain($('domainInput').value);
  if (!r.ok) {
    msg('domainMsg', r.reason, true);
    return;
  }
  try {
    var granted = await chrome.permissions.request({ origins: [r.pattern] });
    if (!granted) {
      msg('domainMsg', '許可されませんでした。許可しないとカスタムドメインでは使えません。', true);
      return;
    }
  } catch (e) {
    msg('domainMsg', '許可のリクエストに失敗しました: ' + e.message, true);
    return;
  }
  if (settings.customDomains.indexOf(r.domain) < 0) settings.customDomains.push(r.domain);
  await save();
  renderDomains();
  $('domainInput').value = '';
  msg('domainMsg', r.domain + ' を追加しました。そのドメインの kintone を開き、ポップアップの「このページで有効化する」を押してください。');
});

function lines(id) {
  return $(id).value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
}

$('saveAppBtn').addEventListener('click', async function () {
  var appId = $('appId').value.trim();
  if (!/^\d+$/.test(appId)) {
    msg('appMsg', 'アプリIDは数字で入力してください。', true);
    return;
  }
  settings.apps[appId] = KP.normalizeAppFieldSettings({
    order: lines('appOrder'),
    hidden: lines('appHidden'),
    hideOthers: $('appHideOthers').checked
  });
  await save();
  renderApps();
  msg('appMsg', 'アプリ ' + appId + ' の設定を保存しました。');
});

$('deleteAppBtn').addEventListener('click', async function () {
  var appId = $('appId').value.trim();
  if (settings.apps[appId]) {
    delete settings.apps[appId];
    await save();
    renderApps();
    msg('appMsg', 'アプリ ' + appId + ' の設定を削除しました。');
  } else {
    msg('appMsg', 'アプリ ' + appId + ' の設定はありません。', true);
  }
});

$('appId').addEventListener('change', function () {
  var appId = $('appId').value.trim();
  var a = settings.apps[appId];
  if (a) {
    $('appOrder').value = a.order.join('\n');
    $('appHidden').value = a.hidden.join('\n');
    $('appHideOthers').checked = a.hideOthers;
  }
});

load().catch(function (e) { msg('saveMsg', '読み込みエラー: ' + e.message, true); });

})();
