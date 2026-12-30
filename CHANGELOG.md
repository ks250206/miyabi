# 変更履歴

0.x の間は、公開 API を互換性なく変更することがあります。

## 未リリース

### 追加

- `render_html` と `render_to` で、表、`textarea`、`progress`、`a` のリンク、ポップオーバーと `novalidate` の属性に対応
- 実演をページ上で動かせる[公式ガイド](https://ks250206.github.io/miyabi/)
- `render_html` の HTML を、要素と入力中の内容を保って引き継ぐ `hydrate`
- `mount` での SVG と MathML の表示、`render_html` での SVG の図形
- チェックボックスとラジオボタンを状態と一致させる `Node.checked`
- 入力が同じ部分の計算を省く `memo`
- JavaScript の部品を組み込む `Node.plugin` と、`mount` の引数 `plugins`
- 通信、待ち時間、JavaScript の呼び出しを `update` から頼む `miyabi.command` と、アプリを動かす `host/app.mjs` の `start`

### 変更

- `Node` に `check`、`plugins`、`memo` のフィールドを追加

### 修正

- `li` や `progress` のイベントで、値として数値が渡る問題。空文字を渡す

## 0.1.0

### 追加

- 状態管理、イベント、条件付き表示、キー付きリストの DOM 更新 ([#2](https://github.com/ks250206/miyabi/pull/2))
- DOM に依存しない HTML 生成 `render_html` と分割出力 `render_to` ([#4](https://github.com/ks250206/miyabi/pull/4))

### 変更

- 対応する Shiki CLI を v0.14.1 に更新
- MIT ライセンスを明記
