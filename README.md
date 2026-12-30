# Miyabi（雅）

[公式ガイド](https://ks250206.github.io/miyabi/) · [予約サンプルを触る](https://ks250206.github.io/miyabi/booking/) · [部品集 Iroha のガイド](https://ks250206.github.io/iroha/)

Shiki Edition 2026 向けの Web UI ライブラリです。Shiki で状態から画面を組み立て、ブラウザ上で変更のあった DOM を更新します。キー付きリストでは並べ替えの際も編集中の入力欄を保持します。

![会議室の予約一覧と新規予約フォーム](docs/booking.png)

[スマートフォンでの表示](docs/booking-mobile.png) · [Shiki の画面定義](examples/booking/src/lib.shiki) · [ブラウザ側の起動処理](examples/booking/web/app.mjs)

## 予約サンプルを試す

[Shiki CLI 0.14.1](https://github.com/ks250206/shiki-lang/releases/tag/v0.14.1)、Node.js 24、Bash で動作確認しています。開発にも実行にも Python は不要です。

```sh
git clone https://github.com/ks250206/miyabi.git
cd miyabi
npm ci
npm start
```

[localhost:3000](http://127.0.0.1:3000) を開きます。別のポートを使う場合は `PORT=3100 npm start` のように指定します。

- 「桜」で検索すると、桜の会議室を使う予約だけが残ります。
- 予約名をクリックして入力中に「早い順」を押すと、選択範囲を保ったまま順序が変わります。入力欄を離れると変更が確定します。
- 新規予約フォームで予約名、会議室、時間を指定します。同じ会議室の同じ時間帯は重複登録できません。

サンプルは固定日の 1 時間枠を扱います。初期データを JSON から非同期に読み込み、失敗時は再試行できます。変更はページ内のメモリに保存され、再読み込みでリセットされます。

## 自分のアプリに組み込む

アプリと同じ親ディレクトリにこのリポジトリを置き、アプリのルートで実行します。

```sh
shiki add miyabi --path ../miyabi
```

例えば `src/lib.shiki` にカウンターの表示と更新を定義します。

```shiki
import miyabi.{Node, el, text}

pub fn view(count: Int) -> Node {
  el("button", [text("回数 " + count.to_string())]).attr("type", "button").on("click", "increment")
}

pub fn increment(count: Int) -> Int { count + 1 }
```

```sh
mkdir -p public/host
shiki build src/lib.shiki --target js -o public/counter.mjs
cp ../miyabi/host/*.mjs public/host/
```

`public/index.html` に次の内容を保存し、`public/` を HTTP で配信します。

```html
<!doctype html>
<meta charset="utf-8">
<div id="counter"></div>
<script type="module">
  import { view, increment } from "./counter.mjs";
  import { signal, derived } from "./host/state.mjs";
  import { mount } from "./host/dom.mjs";

  const count = signal(0n);
  const screen = derived([count], view);
  const destroy = mount(document.querySelector("#counter"), screen, action => {
    if (action === "increment") count.set(increment(count.get()));
  });
</script>
```

### 表示とイベント

- `el(tag, children)` と `text(value)` で要素とテキストを作ります。動的な文字列はテキストノードとして描画します。タグ、属性名、URL にはアプリが管理する値を使います。
- `.attr(name, value)` で属性を設定し、`.on("input", "search")` で操作名を指定します。`.on("submit.prevent", "add")` はブラウザの既定動作を止めます。ホストは操作名、入力値、最も近いキー、DOM イベントの順に引数を渡します。
- `when(condition, child)` は条件に応じて 0 個または 1 個の要素を返します。`keyed(rows, key, render)` には同じ親の中で重複せず、並べ替えても変わらない空でない文字列をキーとして渡します。
- `.checked(value)` はチェックボックスとラジオボタンの選択を状態と一致させます。アプリが変更を受け付けなければ、表示も元に戻ります。
- `svg` とその中の要素も `el` で作れます。
- `memo(inputs, render)` は、`inputs` の文字列が前回と同じなら計算と更新を省きます。[使い方と効果](https://ks250206.github.io/miyabi/guide/performance/)
- `.plugin(name, value)` は、地図やグラフなどの JavaScript の部品に要素を渡します。[部品の書き方](https://ks250206.github.io/miyabi/guide/plugins/)

### 状態とライフサイクル

`signal(value)` は `get()` と `set(value)`、`derived([a, b], compute)` は依存する値から計算した読み取り専用の `get()` を提供します。配列やオブジェクトは新しい値に置き換えて更新します。

```js
import { signal, derived, batch } from "./host/state.mjs";

const a = signal(1);
const b = signal(2);
const sum = derived([a, b], (x, y) => x + y);
const stop = sum.subscribe((next, old) => console.log(old, next));
batch(() => {
  a.set(4);
  b.set(5);
}); // 3 → 9 の通知が1回
stop();
```

`subscribe` は変更時に通知し、解除関数を返します。`batch` は同期処理の終了時に通知をまとめます。DOM イベントは自動でこの処理に包まれます。`mount` の戻り値 `destroy()` を呼ぶと購読、イベント、画面が破棄されます。同じルートへ再マウントすると前の画面は自動で破棄されます。

### 通信と非同期処理

`update` から、次の状態と一緒に「ブラウザに頼む処理」を返せます。結果は操作として `update` に届きます。

```shiki
import miyabi.command.{Command, get}

pub fn initial() -> (Model, Array[Command]) {
  (loading(), [get("./bookings.json").done("loaded").failed("failed")])
}
```

```js
import * as booking from "./booking.mjs";
import { start } from "./host/app.mjs";

start(document.querySelector("#app"), booking);
```

HTTP の要求、待ち時間、JavaScript の関数の呼び出しに対応します。`.latest(slot)` を付けると、同じ枠の古い処理を止めて結果を捨てます。処理は普通の値なので、`shiki test` で確かめられます。[予約サンプル](examples/booking/src/lib.shiki)がこの形の例で、詳しい使い方は[ガイド](https://ks250206.github.io/miyabi/guide/data/)にあります。

## テスト

```sh
npm ci
npx playwright install --with-deps chromium --only-shell
scripts/check.sh
```

インストール済みの Chromium も `CHROMIUM_PATH=/usr/bin/chromium scripts/check.sh` で使用できます。CI ではライブラリとサンプルの両方に `shiki fmt --check`、`shiki check`、`shiki lint`、`shiki test` を実行し、生成した ES モジュールと実際の画面を Node.js と Playwright で検証します。

### ガイドを編集する

ガイドは [docs](docs) にあります。実演の Shiki コードは `docs/demos/src`、本文は `docs/src/content/docs` です。`main` に入ると GitHub Pages へ公開します。

```sh
cd docs
npm ci
npm run dev
```

公開と同じ状態は `SHIKI_BASE=/miyabi/ npm run build` と `SHIKI_BASE=/miyabi/ npm test` で検査します。導入手順の実行、リンク切れ、実演の起動、明暗両テーマのアクセシビリティを調べます。

## サーバー側で HTML を生成する

`miyabi.render_html(node)` は DOM を使わず `Result[String, String]` を返します。[予約例](examples/booking/src/lib.shiki) の `server_view` はブラウザと同じ `view` を使います。ビルド後は Node.js からも実行できます。

```sh
npm run build
node --input-type=module -e 'import {loaded,server_view} from "./dist/booking.mjs"; console.log(server_view(loaded([])).value)'
```

- テキストと二重引用符で囲む属性値は `std.html.escape` で処理します。キーや `.on` のイベントは HTML に出力しません。ブラウザで `hydrate(root, view, dispatch)` を呼ぶと、生成した HTML の要素を保ったまま操作できるようにします。引き継ぐ前に入力された内容も残し、アプリに知らせます。
- 一般的なレイアウト、リスト、表、フォーム要素、リンク、SVG の図形に対応します。`textarea` の内容は `value` 属性で渡します。ブラウザの `mount` と同じ書き方です。
- `a` の `href` には、`/`、`#`、`?`、`./`、`../`、`https://`、`http://`、`mailto:`、`tel:` で始まる値を使えます。`javascript:` などはエラーにします。`page.html` のような相対パスは `./page.html` と書きます。この検査は HTML 生成だけで行います。`mount` に渡す URL はアプリで確認してください。
- 未対応のタグ・属性、`href` 以外の URL、スタイル、イベント属性、属性名や兄弟キーの重複はエラーにします。使用できる名前は [実装](src/lib.shiki) にあります。タグの入れ子は HTML の規則に従ってください。
- `render_to(node, initial, write)` は開始タグ、テキスト、終了タグを順番に渡し、コールバックの戻り値を次の状態に使います。[分割出力の例](tests/view.shiki) のとおり、失敗した時点で止まります。すでに渡した断片を取り消せないため、送信前に全体の成功を確認する場合は `render_html` を使います。HTTP 配信は呼び出し側が担当します。

## ライセンス

[MIT](LICENSE)。変更点は [CHANGELOG.md](CHANGELOG.md) に記録します。
