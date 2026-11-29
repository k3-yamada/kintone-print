/**
 * PrintPack 印刷ビュー
 * chrome.storage.local の一時ジョブ (printpackJob) から帳票モデルを読み、
 * lib.js の renderPrintHtml で描画する。描画後にジョブは削除する。
 */
(function () {
'use strict';

var KP = window.KintonePrint;

document.getElementById('printBtn').addEventListener('click', function () {
  window.print();
});

chrome.storage.local.get(['printpackJob'], function (res) {
  var job = res && res.printpackJob;
  if (!job || !job.model || !Array.isArray(job.model.blocks) || job.model.blocks.length === 0) {
    document.getElementById('empty').hidden = false;
    document.getElementById('sheet').hidden = true;
    return;
  }
  document.getElementById('sheet').innerHTML = KP.renderPrintHtml(job.model);
  document.title = (job.model.title || 'レコード帳票') + ' — PrintPack';
  // 同じジョブを再表示しないよう、使用後は消す
  chrome.storage.local.remove(['printpackJob']);
});

})();
