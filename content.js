/**
 * PrintPack content script
 * kintone の一覧画面に行チェックボックスとツールバーを追加し、
 * 選択レコードを同一オリジンの REST API で取得して印刷ビューを開く。
 * レコードデータは自社サーバーへ送らず、ブラウザ内 (chrome.storage.local
 * の一時領域) 経由で印刷タブへ渡す。
 */
(function () {
'use strict';

if (window.__printpackLoaded) return;
window.__printpackLoaded = true;

var KP = window.KintonePrint;
var STORAGE_KEY = 'printpackJob';
var selected = {}; // recordId -> true
var toolbarEl = null;
var statusEl = null;

function isListView() {
  // 一覧画面は /k/{appId}/ にテーブル (または行要素) がある画面とする
  return !!document.querySelector('table');
}

function findRows() {
  // 一覧の各行: レコード詳細リンクを含む tr / 行要素を探す
  var rows = [];
  var trs = document.querySelectorAll('table tbody tr');
  trs.forEach(function (tr) {
    var a = tr.querySelector('a[href*="record="]');
    if (!a) return;
    var id = KP.extractRecordIdFromHref(a.getAttribute('href'));
    if (id) rows.push({ el: tr, id: id });
  });
  return rows;
}

function setStatus(text, isError) {
  if (!statusEl) return;
  statusEl.textContent = text || '';
  statusEl.style.color = isError ? '#b91c1c' : '#374151';
}

function selectedIds() {
  return Object.keys(selected).filter(function (id) { return selected[id]; });
}

function updateCount() {
  var countEl = toolbarEl && toolbarEl.querySelector('.pp-count');
  if (countEl) countEl.textContent = selectedIds().length + ' 件選択中';
}

function addCheckboxes() {
  var rows = findRows();
  rows.forEach(function (row) {
    if (row.el.querySelector('.pp-check-cell')) return;
    var td = document.createElement('td');
    td.className = 'pp-check-cell';
    td.style.cssText = 'width:36px;text-align:center;vertical-align:middle;';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'pp-check';
    cb.setAttribute('data-record-id', row.id);
    cb.checked = !!selected[row.id];
    cb.addEventListener('change', function () {
      selected[row.id] = cb.checked;
      updateCount();
    });
    cb.addEventListener('click', function (ev) { ev.stopPropagation(); });
    td.appendChild(cb);
    row.el.insertBefore(td, row.el.firstChild);
  });
  return rows.length;
}

function buildToolbar() {
  if (toolbarEl) return;
  toolbarEl = document.createElement('div');
  toolbarEl.id = 'printpack-toolbar';
  toolbarEl.style.cssText =
    'display:flex;gap:8px;align-items:center;padding:8px 12px;margin:8px 0;' +
    'background:#eef2ff;border:1px solid #c7d2fe;border-radius:8px;' +
    'font-family:sans-serif;font-size:13px;color:#1f2937;z-index:9999;position:relative;';
  toolbarEl.innerHTML =
    '<strong style="font-size:13px;">PrintPack</strong>' +
    '<button type="button" class="pp-all" style="padding:4px 10px;">全選択</button>' +
    '<button type="button" class="pp-none" style="padding:4px 10px;">解除</button>' +
    '<span class="pp-count">0 件選択中</span>' +
    '<button type="button" class="pp-print" style="padding:4px 14px;background:#2f5fd0;color:#fff;border:none;border-radius:4px;cursor:pointer;">選択分を印刷ビューで開く</button>' +
    '<span class="pp-status"></span>';
  statusEl = toolbarEl.querySelector('.pp-status');
  var table = document.querySelector('table');
  if (table && table.parentNode) table.parentNode.insertBefore(toolbarEl, table);
  else document.body.insertBefore(toolbarEl, document.body.firstChild);

  toolbarEl.querySelector('.pp-all').addEventListener('click', function () {
    findRows().forEach(function (row) { selected[row.id] = true; });
    document.querySelectorAll('.pp-check').forEach(function (cb) { cb.checked = true; });
    updateCount();
  });
  toolbarEl.querySelector('.pp-none').addEventListener('click', function () {
    selected = {};
    document.querySelectorAll('.pp-check').forEach(function (cb) { cb.checked = false; });
    updateCount();
  });
  toolbarEl.querySelector('.pp-print').addEventListener('click', function () {
    openPrintView().catch(function (e) {
      setStatus('エラー: ' + (e && e.message ? e.message : e), true);
    });
  });
}

function apiBase() {
  var guestId = KP.parseGuestSpaceId(location.pathname);
  return guestId ? '/k/guest/' + guestId + '/v1' : '/k/v1';
}

async function fetchJson(path) {
  var res = await fetch(location.origin + path, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' }
  });
  if (!res.ok) throw new Error('API取得に失敗しました (HTTP ' + res.status + ')');
  return res.json();
}

async function fetchRecords(appId, ids) {
  var base = apiBase();
  var chunks = KP.chunkIds(ids, 100);
  var records = [];
  for (var i = 0; i < chunks.length; i++) {
    var q = encodeURIComponent(KP.buildRecordsQuery(chunks[i]));
    var data = await fetchJson(base + '/records.json?app=' + appId + '&query=' + q);
    if (data && Array.isArray(data.records)) records = records.concat(data.records);
  }
  // 選択した順序に並べ替える
  var order = {};
  ids.forEach(function (id, i) { order[String(id)] = i; });
  records.sort(function (a, b) {
    var ai = a.$id ? order[String(a.$id.value)] : 0;
    var bi = b.$id ? order[String(b.$id.value)] : 0;
    return (ai == null ? 0 : ai) - (bi == null ? 0 : bi);
  });
  return records;
}

async function fetchFieldMeta(appId) {
  try {
    var data = await fetchJson(apiBase() + '/app/form/fields.json?app=' + appId);
    return data && data.properties ? data.properties : null;
  } catch (e) {
    return null; // 項目定義が取れなくてもレコードの情報だけで印刷する
  }
}

async function openPrintView() {
  var ids = selectedIds();
  if (ids.length === 0) {
    setStatus('レコードが選択されていません。一覧のチェックボックスで選んでください。', true);
    return;
  }
  var appId = KP.parseAppIdFromUrl(location.href);
  if (!appId) {
    setStatus('アプリIDをURLから判定できませんでした。', true);
    return;
  }
  setStatus('データを取得しています… (' + ids.length + ' 件)');
  var results = await Promise.all([fetchRecords(appId, ids), fetchFieldMeta(appId)]);
  var records = results[0];
  if (records.length === 0) {
    setStatus('レコードを取得できませんでした。', true);
    return;
  }
  var stored = await chrome.storage.local.get(['printpackSettings']);
  var settings = KP.normalizeSettings(stored.printpackSettings);
  var appSettings = settings.apps[String(appId)] || null;
  var model = KP.buildPrintModel({
    records: records,
    fieldsProps: results[1],
    settings: settings,
    appSettings: appSettings,
    now: new Date()
  });
  await chrome.storage.local.set({
    printpackJob: { model: model, createdAt: Date.now() }
  });
  setStatus('');
  chrome.runtime.sendMessage({ type: 'printpack:openPrint' }, function (res) {
    if (chrome.runtime.lastError || !res || !res.ok) {
      setStatus('印刷ビューを開けませんでした。', true);
    }
  });
}

function init() {
  if (!KP.parseAppIdFromUrl(location.href)) return;
  if (!isListView()) return;
  buildToolbar();
  addCheckboxes();
  // 一覧はページングや再描画でDOMが差し替わるため、変化を監視して付け直す
  var pending = false;
  var observer = new MutationObserver(function () {
    if (pending) return;
    pending = true;
    setTimeout(function () {
      pending = false;
      if (!document.getElementById('printpack-toolbar')) {
        toolbarEl = null;
        buildToolbar();
      }
      addCheckboxes();
    }, 300);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

chrome.runtime.onMessage.addListener(function (msg) {
  if (msg && msg.type === 'printpack:ping') {
    init();
    return false;
  }
  return false;
});

})();
