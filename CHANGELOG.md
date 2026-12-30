# 変更履歴

0.x の間は、公開 API を互換性なく変更することがあります。

## 未リリース

### 追加

- `render_html` と `render_to` で、表、`textarea`、`progress`、`a` のリンク、ポップオーバーと `novalidate` の属性に対応
- 実演をページ上で動かせる[公式ガイド](https://ks250206.github.io/miyabi/)

## 0.1.0

### 追加

- 状態管理、イベント、条件付き表示、キー付きリストの DOM 更新 ([#2](https://github.com/ks250206/miyabi/pull/2))
- DOM に依存しない HTML 生成 `render_html` と分割出力 `render_to` ([#4](https://github.com/ks250206/miyabi/pull/4))

### 変更

- 対応する Shiki CLI を v0.14.1 に更新
- MIT ライセンスを明記
