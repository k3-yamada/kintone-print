/**
 * PrintPack - 純粋ロジック (DOM/chrome API に依存しない)
 * ブラウザでは window.KintonePrint、Node では module.exports として読み込める。
 */
(function (global) {
'use strict';

/* ============ 基本ユーティリティ ============ */

function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 数値を3桁区切りにする。数値として解釈できない場合は元の文字列を返す。 */
function formatNumber(value) {
  if (value == null || value === '') return '';
  var s = String(value).trim();
  if (s === '') return '';
  // 指数表記や16進数などはそのまま返す (kintone の数値は通常10進文字列)
  if (!/^-?\d+(\.\d+)?$/.test(s)) return s;
  var neg = s.charAt(0) === '-';
  var body = neg ? s.slice(1) : s;
  var parts = body.split('.');
  var intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  var out = (neg ? '-' : '') + intPart;
  if (parts.length > 1) out += '.' + parts[1];
  return out;
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }

/**
 * ISO日時文字列を 'YYYY/MM/DD HH:mm' に整形する。
 * tzOffsetMinutes は表示タイムゾーンの UTC からのオフセット (既定は JST +540)。
 * 環境のローカルタイムゾーンには依存しない。
 */
function formatDateTime(iso, tzOffsetMinutes) {
  if (iso == null || String(iso).trim() === '') return '';
  // 日付のみ (時刻なし) は、日付として表示する (深夜として解釈しない)
  var dateOnly = String(iso).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return dateOnly[1] + '/' + dateOnly[2] + '/' + dateOnly[3];
  var offset = (typeof tzOffsetMinutes === 'number') ? tzOffsetMinutes : 540;
  var t = Date.parse(String(iso));
  if (isNaN(t)) return String(iso);
  var d = new Date(t + offset * 60000);
  return d.getUTCFullYear() + '/' + pad2(d.getUTCMonth() + 1) + '/' + pad2(d.getUTCDate()) +
    ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
}

/** 'YYYY-MM-DD' を 'YYYY/MM/DD' にする。解釈できない場合は元の文字列を返す。 */
function formatDate(value) {
  if (value == null || String(value).trim() === '') return '';
  var s = String(value).trim();
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '/' + m[2] + '/' + m[3];
  return s;
}

/** 'HH:mm:ss' を 'HH:mm' にする。 */
function formatTime(value) {
  if (value == null || String(value).trim() === '') return '';
  var s = String(value).trim();
  var m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (m) return pad2(parseInt(m[1], 10)) + ':' + m[2];
  return s;
}

/** リッチテキストのHTMLからタグを取り除いてテキスト化する。 */
function stripHtml(html) {
  if (html == null) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* ============ 項目値の整形 ============ */

var SUBTABLE_MAX_ROWS = 20;

/** 名前を持つ要素 (ユーザー/組織/グループ選択) の配列から名前を連結する。 */
function joinNames(value) {
  if (!Array.isArray(value)) return '';
  return value.map(function (v) {
    if (v == null) return '';
    if (typeof v === 'object') return v.name != null ? String(v.name) : '';
    return String(v);
  }).filter(function (s) { return s !== ''; }).join('、');
}

function joinList(value) {
  if (value == null) return '';
  if (Array.isArray(value)) {
    return value.map(function (v) { return v == null ? '' : String(v); })
      .filter(function (s) { return s !== ''; }).join('、');
  }
  return String(value);
}

/**
 * サブテーブルを要約モデルにする。
 * 戻り値: { headers: [label...], rows: [[cellText...]...], totalRows, truncated }
 * maxRows を超えた行は切り捨て、truncated に超過数を入れる。
 */
function summarizeSubtable(field, maxRows) {
  var limit = (typeof maxRows === 'number' && maxRows > 0) ? maxRows : SUBTABLE_MAX_ROWS;
  var rowsIn = (field && Array.isArray(field.value)) ? field.value : [];
  var headers = [];
  var seen = {};
  rowsIn.forEach(function (row) {
    var cells = (row && row.value) || {};
    Object.keys(cells).forEach(function (code) {
      if (!seen[code]) { seen[code] = true; headers.push(code); }
    });
  });
  var rows = rowsIn.slice(0, limit).map(function (row) {
    var cells = (row && row.value) || {};
    return headers.map(function (code) {
      var f = cells[code];
      if (!f) return '';
      return formatFieldValue(f).text;
    });
  });
  return {
    headers: headers,
    rows: rows,
    totalRows: rowsIn.length,
    truncated: Math.max(0, rowsIn.length - limit)
  };
}

/**
 * kintone の項目オブジェクト { type, value } を印刷用の整形結果にする。
 * 戻り値: { kind, text } kind は 'text' | 'multiline' | 'subtable' | 'files'
 * subtable のときは subtable プロパティ、files のときは files プロパティを持つ。
 */
function formatFieldValue(field) {
  if (!field || typeof field !== 'object') return { kind: 'text', text: '' };
  var type = field.type || '';
  var value = field.value;
  switch (type) {
    case 'SINGLE_LINE_TEXT':
    case 'RADIO_BUTTON':
    case 'DROP_DOWN':
    case 'RECORD_NUMBER':
    case 'STATUS':
    case 'LINK':
    case '__ID__':
    case '__REVISION__':
      return { kind: 'text', text: value == null ? '' : String(value) };
    case 'MULTI_LINE_TEXT':
      return { kind: 'multiline', text: value == null ? '' : String(value) };
    case 'RICH_TEXT':
      return { kind: 'multiline', text: stripHtml(value) };
    case 'NUMBER':
    case 'CALC':
      return { kind: 'text', text: formatNumber(value) };
    case 'CHECK_BOX':
    case 'MULTI_SELECT':
    case 'CATEGORY':
      return { kind: 'text', text: joinList(value) };
    case 'DATE':
      return { kind: 'text', text: formatDate(value) };
    case 'TIME':
      return { kind: 'text', text: formatTime(value) };
    case 'DATETIME':
    case 'CREATED_TIME':
    case 'UPDATED_TIME':
      return { kind: 'text', text: formatDateTime(value) };
    case 'USER_SELECT':
    case 'ORGANIZATION_SELECT':
    case 'GROUP_SELECT':
      return { kind: 'text', text: joinNames(value) };
    case 'CREATOR':
    case 'MODIFIER':
      return { kind: 'text', text: (value && value.name) ? String(value.name) : '' };
    case 'FILE': {
      var files = (Array.isArray(value) ? value : []).map(function (f) {
        return (f && f.name) ? String(f.name) : '';
      }).filter(function (s) { return s !== ''; });
      return { kind: 'files', text: files.join('\n'), files: files };
    }
    case 'SUBTABLE': {
      var st = summarizeSubtable(field);
      return { kind: 'subtable', text: '', subtable: st };
    }
    default:
      // LOOKUP や未知の型は、値の形に応じて安全に文字列化する
      if (value == null) return { kind: 'text', text: '' };
      if (Array.isArray(value)) return { kind: 'text', text: joinList(value) };
      if (typeof value === 'object') {
        if (value.name != null) return { kind: 'text', text: String(value.name) };
        return { kind: 'text', text: '' };
      }
      return { kind: 'text', text: String(value) };
  }
}

/* ============ URL / ドメイン判定 ============ */

/** kintone 標準ドメイン (*.cybozu.com / *.kintone.com) かどうか。 */
function isKintoneHost(hostname) {
  if (!hostname) return false;
  var h = String(hostname).toLowerCase();
  return h === 'cybozu.com' || h === 'kintone.com' ||
    /\.cybozu\.com$/.test(h) || /\.kintone\.com$/.test(h);
}

/**
 * 一覧画面などの URL からアプリIDを取り出す。
 * 対応: /k/123/ およびゲストスペース /k/guest/5/123/
 * 取れない場合は null。
 */
function parseAppIdFromUrl(url) {
  if (!url) return null;
  var m = String(url).match(/\/k\/(?:guest\/\d+\/)?(\d+)(?:[/?#]|$)/);
  if (!m) return null;
  var id = parseInt(m[1], 10);
  return id > 0 ? id : null;
}

/** ゲストスペースのスペースID (無ければ null)。 */
function parseGuestSpaceId(url) {
  if (!url) return null;
  var m = String(url).match(/\/k\/guest\/(\d+)\//);
  return m ? parseInt(m[1], 10) : null;
}

/** レコード詳細リンクの href からレコードID (数値文字列) を取り出す。 */
function extractRecordIdFromHref(href) {
  if (!href) return null;
  var m = String(href).match(/[?&#]record=(\d+)/);
  return m ? m[1] : null;
}

/**
 * 設定で追加されたドメイン文字列を検証し、origin マッチパターンにする。
 * 入力例: 'kintone.example.co.jp' / 'https://kintone.example.co.jp/'
 * 戻り値: { ok: true, domain, pattern } | { ok: false, reason }
 */
function originPatternForDomain(input) {
  if (input == null || String(input).trim() === '') {
    return { ok: false, reason: 'ドメインが入力されていません' };
  }
  var s = String(input).trim().toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (isKintoneHost(s)) {
    return { ok: false, reason: '標準ドメイン (cybozu.com / kintone.com) は追加不要です' };
  }
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(s)) {
    return { ok: false, reason: 'ドメインの形式が正しくありません (例: kintone.example.co.jp)' };
  }
  return { ok: true, domain: s, pattern: 'https://' + s + '/*' };
}

/* ============ API クエリ ============ */

/** レコードIDの配列を size 件ずつに分割する。 */
function chunkIds(ids, size) {
  var n = (typeof size === 'number' && size > 0) ? size : 100;
  var out = [];
  var arr = Array.isArray(ids) ? ids : [];
  for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** records.json 用のクエリ文字列 ($id in (...)) を作る。 */
function buildRecordsQuery(ids) {
  var quoted = (Array.isArray(ids) ? ids : []).map(function (id) {
    return '"' + String(id).replace(/"/g, '') + '"';
  });
  return '$id in (' + quoted.join(',') + ')';
}

/* ============ 設定の正規化 ============ */

/**
 * アプリごとの項目設定を正規化する。
 * 入力: { order: [code...], hidden: [code...], hideOthers: bool }
 */
function normalizeAppFieldSettings(input) {
  input = input || {};
  function cleanList(v) {
    if (!Array.isArray(v)) return [];
    var seen = {}, out = [];
    v.forEach(function (c) {
      var code = (c == null) ? '' : String(c).trim();
      if (code && !seen[code]) { seen[code] = true; out.push(code); }
    });
    return out;
  }
  return {
    order: cleanList(input.order),
    hidden: cleanList(input.hidden),
    hideOthers: !!input.hideOthers
  };
}

function normalizeSettings(input) {
  input = input || {};
  var apps = {};
  if (input.apps && typeof input.apps === 'object') {
    Object.keys(input.apps).forEach(function (appId) {
      if (/^\d+$/.test(appId)) apps[appId] = normalizeAppFieldSettings(input.apps[appId]);
    });
  }
  var domains = [];
  if (Array.isArray(input.customDomains)) {
    var seen = {};
    input.customDomains.forEach(function (d) {
      var r = originPatternForDomain(d);
      if (r.ok && !seen[r.domain]) { seen[r.domain] = true; domains.push(r.domain); }
    });
  }
  return {
    companyName: input.companyName == null ? '' : String(input.companyName).slice(0, 100),
    reportTitle: input.reportTitle == null ? '' : String(input.reportTitle).slice(0, 100),
    customDomains: domains,
    apps: apps
  };
}

/* ============ 帳票モデル構築 ============ */

// システム項目は既定で印刷しない (レコード番号はタイトル行に使う)
var DEFAULT_HIDDEN_CODES = { '$id': true, '$revision': true };

/**
 * 項目定義 (form/fields.json の properties) から { code: {label, type} } と順序を作る。
 * fieldsProps が null の場合は空オブジェクトを返す。
 */
function indexFieldMeta(fieldsProps) {
  var meta = {};
  var order = [];
  if (fieldsProps && typeof fieldsProps === 'object') {
    Object.keys(fieldsProps).forEach(function (code) {
      var p = fieldsProps[code] || {};
      meta[code] = { label: p.label != null ? String(p.label) : code, type: p.type || '' };
      order.push(code);
    });
  }
  return { meta: meta, order: order };
}

/**
 * レコード群を帳票モデルに変換する。
 * input: {
 *   records: [ { $id: {value}, フィールドコード: {type, value}, ... } ],
 *   fieldsProps: form/fields.json の properties (任意),
 *   appSettings: normalizeAppFieldSettings 済みの設定 (任意),
 *   settings: { companyName, reportTitle },
 *   appName: アプリ名 (任意),
 *   now: Date (出力日時用)
 * }
 * 戻り値: { title, companyName, appName, printedAt, blocks: [
 *   { recordId, recordNumber, rows: [ { code, label, formatted } ] } ] }
 */
function buildPrintModel(input) {
  input = input || {};
  var records = Array.isArray(input.records) ? input.records : [];
  var settings = input.settings || {};
  var appSettings = normalizeAppFieldSettings(input.appSettings);
  var idx = indexFieldMeta(input.fieldsProps);
  var meta = idx.meta;

  var hiddenSet = {};
  Object.keys(DEFAULT_HIDDEN_CODES).forEach(function (c) { hiddenSet[c] = true; });
  appSettings.hidden.forEach(function (c) { hiddenSet[c] = true; });

  // 表示順の決定: 設定の order → 項目定義の順 → レコードに現れる残りの項目
  function orderedCodes(record) {
    var present = Object.keys(record).filter(function (code) {
      return !hiddenSet[code];
    });
    var result = [];
    var used = {};
    function push(code) {
      if (!used[code] && present.indexOf(code) >= 0) { used[code] = true; result.push(code); }
    }
    appSettings.order.forEach(push);
    if (appSettings.hideOthers && appSettings.order.length > 0) {
      // order に挙げた項目だけを表示する
    } else {
      idx.order.forEach(push);
      present.forEach(push);
    }
    return result;
  }

  var blocks = records.map(function (record) {
    var idField = record.$id;
    var recordId = (idField && idField.value != null) ? String(idField.value) : '';
    var numField = record.$recordNumber || null;
    // レコード番号フィールドのコードはアプリにより異なるため RECORD_NUMBER 型を探す
    var recordNumber = '';
    Object.keys(record).forEach(function (code) {
      var f = record[code];
      if (f && f.type === 'RECORD_NUMBER' && f.value != null) recordNumber = String(f.value);
    });
    if (!recordNumber && numField && numField.value != null) recordNumber = String(numField.value);
    var rows = orderedCodes(record).map(function (code) {
      var f = record[code] || {};
      var m = meta[code];
      return {
        code: code,
        label: m ? m.label : code,
        type: f.type || (m ? m.type : ''),
        formatted: formatFieldValue(f)
      };
    });
    return { recordId: recordId, recordNumber: recordNumber, rows: rows };
  });

  var now = input.now instanceof Date ? input.now : new Date();
  var printedAt = now.getFullYear() + '/' + pad2(now.getMonth() + 1) + '/' + pad2(now.getDate()) +
    ' ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes());

  return {
    title: settings.reportTitle ? String(settings.reportTitle) : 'レコード帳票',
    companyName: settings.companyName ? String(settings.companyName) : '',
    appName: input.appName ? String(input.appName) : '',
    printedAt: printedAt,
    blocks: blocks
  };
}

/* ============ 印刷HTML生成 ============ */

/** エスケープした上で、改行 (LF / CRLF / CR) を <br> に変換する */
function toBreaks(text) {
  return escapeHtml(text).replace(/\r\n|\r|\n/g, '<br>');
}

function renderFormattedCell(formatted) {
  if (!formatted) return '';
  if (formatted.kind === 'subtable' && formatted.subtable) {
    var st = formatted.subtable;
    if (st.totalRows === 0) return '<span class="pp-empty">(なし)</span>';
    var html = '<table class="pp-subtable"><thead><tr>' +
      st.headers.map(function (h) { return '<th>' + escapeHtml(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      st.rows.map(function (row) {
        return '<tr>' + row.map(function (c) {
          return '<td>' + toBreaks(c) + '</td>';
        }).join('') + '</tr>';
      }).join('') +
      '</tbody></table>';
    if (st.truncated > 0) {
      html += '<div class="pp-note">他 ' + st.truncated + ' 行 (全 ' + st.totalRows + ' 行)</div>';
    }
    return html;
  }
  if (formatted.kind === 'files') {
    var files = formatted.files || [];
    if (files.length === 0) return '<span class="pp-empty">(なし)</span>';
    return files.map(function (n) { return '<div>' + escapeHtml(n) + '</div>'; }).join('');
  }
  var text = formatted.text || '';
  if (text === '') return '<span class="pp-empty">(未入力)</span>';
  return toBreaks(text);
}

/**
 * 帳票モデルから印刷ビュー用HTML (表部分のみ) を生成する。
 * 1レコード = 1ブロックで、ブロック間に改ページクラスを付ける。
 */
function renderPrintHtml(model) {
  model = model || { blocks: [] };
  var parts = [];
  parts.push('<header class="pp-doc-header">');
  if (model.companyName) {
    parts.push('<div class="pp-company">' + escapeHtml(model.companyName) + '</div>');
  }
  parts.push('<h1 class="pp-title">' + escapeHtml(model.title || 'レコード帳票') + '</h1>');
  parts.push('<div class="pp-meta">');
  if (model.appName) parts.push('<span>アプリ: ' + escapeHtml(model.appName) + '</span>');
  parts.push('<span>出力日時: ' + escapeHtml(model.printedAt || '') + '</span>');
  parts.push('<span>' + (model.blocks ? model.blocks.length : 0) + ' 件</span>');
  parts.push('</div></header>');

  (model.blocks || []).forEach(function (block, i) {
    parts.push('<section class="pp-block' + (i > 0 ? ' pp-page-break' : '') + '">');
    var heading = block.recordNumber ? ('No. ' + block.recordNumber)
      : (block.recordId ? ('ID ' + block.recordId) : ('レコード ' + (i + 1)));
    parts.push('<h2 class="pp-block-title">' + escapeHtml(heading) + '</h2>');
    parts.push('<table class="pp-table"><tbody>');
    (block.rows || []).forEach(function (row) {
      parts.push('<tr><th>' + escapeHtml(row.label) + '</th><td>' +
        renderFormattedCell(row.formatted) + '</td></tr>');
    });
    parts.push('</tbody></table>');
    parts.push('</section>');
  });
  return parts.join('\n');
}

/**
 * 印刷対象レコードの分割計画を作る。
 * 大量選択時に印刷ビューを複数回に分ける場合の基礎計算。
 * 戻り値: [ { start, count } ... ] (0始まりの開始位置と件数)
 */
function planChunks(total, perChunk) {
  var n = (typeof perChunk === 'number' && perChunk > 0) ? perChunk : 100;
  var t = Math.max(0, Math.floor(total) || 0);
  var out = [];
  for (var start = 0; start < t; start += n) {
    out.push({ start: start, count: Math.min(n, t - start) });
  }
  return out;
}

var api = {
  escapeHtml: escapeHtml,
  formatNumber: formatNumber,
  formatDateTime: formatDateTime,
  formatDate: formatDate,
  formatTime: formatTime,
  stripHtml: stripHtml,
  joinNames: joinNames,
  joinList: joinList,
  summarizeSubtable: summarizeSubtable,
  formatFieldValue: formatFieldValue,
  isKintoneHost: isKintoneHost,
  parseAppIdFromUrl: parseAppIdFromUrl,
  parseGuestSpaceId: parseGuestSpaceId,
  extractRecordIdFromHref: extractRecordIdFromHref,
  originPatternForDomain: originPatternForDomain,
  chunkIds: chunkIds,
  buildRecordsQuery: buildRecordsQuery,
  normalizeAppFieldSettings: normalizeAppFieldSettings,
  normalizeSettings: normalizeSettings,
  indexFieldMeta: indexFieldMeta,
  buildPrintModel: buildPrintModel,
  renderPrintHtml: renderPrintHtml,
  planChunks: planChunks,
  SUBTABLE_MAX_ROWS: SUBTABLE_MAX_ROWS
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
global.KintonePrint = api;

})(typeof self !== 'undefined' ? self : this);
