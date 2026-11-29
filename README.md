# kintone 一括印刷 PrintPack

kintone の一覧画面で選んだ複数レコードを、A4帳票レイアウトで一括印刷できる Chrome 拡張機能です。

## 機能
- 一覧画面の各行にチェックボックスを追加し、全選択/解除に対応
- 選択したレコードの詳細を kintone REST API（ログイン中セッション、同一ドメイン）で取得
- 印刷ビュー（新しいタブ）: A4縦、1レコード = 1帳票ブロック、レコードごとに改ページ
- ヘッダーに帳票タイトル、出力日時、会社名（設定）を表示
- 項目の整形: 数値の桁区切り、日時、複数選択、ユーザー選択、サブテーブルは表で要約、添付はファイル名のみ
- アプリごとに項目の表示順・表示/非表示を設定として保存
- 独自ドメインの kintone には、設定でドメインを追加して対応（許可はそのオリジンのみ）

## プライバシー
- レコードデータはブラウザ内でのみ処理し、外部送信は利用中の kintone ドメインへの API 取得のみ
- 印刷用の一時データは、印刷ビューの表示後に chrome.storage.local から削除
- 権限は activeTab / scripting / storage / tabs。ホスト権限は *.cybozu.com / *.kintone.com のみで、カスタムドメインは optional_host_permissions で対象オリジンだけを動的に要求

## 制限事項
- 実 kintone 環境での検証は未実施（モック環境で検証）。一覧画面のDOMが大きくカスタマイズされている場合、チェックボックスが付かないことがあります
- 項目の並び順は項目定義の順序が基本です。kintone API の項目定義は順序を保証しないため、固定したい場合は設定で項目コードの順序を指定してください
- サブテーブルは先頭20行まで表示（残りは件数注記）
- 添付ファイルの中身は印刷しません

## 開発
- 純粋ロジックは `lib.js`（ブラウザでは `window.KintonePrint`、Node では `module.exports`）
- 単体テスト: `node tests/lib.test.mjs` / `node tests/edge-lib.test.mjs`
- E2E (実 Chromium、kintone モック): `node tests/e2e.mjs` / `node tests/edge-e2e.mjs`
- スクリーンショット生成: `node tests/screenshot.mjs`
- 提出用 zip: `./package.sh`
- アイコン再生成: `python3 icons/generate_icons.py`

## ご要望・不具合報告

- フォーム: https://www.azally.jp/feedback.html
- または、このリポジトリの Issue でも受け付けています。
