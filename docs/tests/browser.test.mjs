import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { extname } from "node:path";
import { after, before, test } from "node:test";
import axe from "axe-core";
import { chromium } from "playwright";

process.chdir(new URL("..", import.meta.url).pathname);
const base = process.env.SHIKI_BASE || "/";
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".wasm": "application/wasm" };
let server, browser, origin;

before(async () => {
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(base.length);
    const file = "dist/" + path + (path === "" || path.endsWith("/") ? "index.html" : "");
    try {
      const body = readFileSync(file);
      res.writeHead(200, { "Content-Type": (types[extname(file)] ?? "application/octet-stream") + "; charset=utf-8" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(0, "127.0.0.1");
  await new Promise(resolve => server.on("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}${base}`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => {
  await browser.close();
  server.close();
});

async function open(path, options) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => message.text().startsWith("Miyabi:") && errors.push(message.text()));
  page.on("response", response => { if (response.status() >= 400) errors.push(response.url()); });
  await page.goto(origin + path);
  return { page, errors };
}

const paths = readdirSync("dist", { recursive: true }).filter(file => file.endsWith("index.html") && !file.startsWith("booking"))
  .map(file => file.slice(0, -"index.html".length));

for (const colorScheme of ["light", "dark"]) {
  test(`every page starts its demos and passes axe, ${colorScheme}`, async () => {
    const queue = [...paths];
    const found = [];
    let demos = 0;
    const work = async () => {
      for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
        const { page, errors } = await open(path, { colorScheme, viewport: { width: colorScheme === "light" ? 1280 : 390, height: 900 } });
        for (const root of await page.locator("[data-demo]").all()) {
          await root.scrollIntoViewIfNeeded();
          await page.waitForFunction(el => "ready" in el.dataset, await root.elementHandle());
          demos++;
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + " scrolls sideways");
        // Expressive Code makes wide code blocks focusable when the browser is idle.
        await page.waitForFunction(() => [...document.querySelectorAll("pre")].every(el => el.scrollWidth <= el.clientWidth || el.tabIndex === 0));
        await page.evaluate(axe.source);
        // Starlight names its search button without the shortcut shown inside it.
        const { violations } = await page.evaluate(() => axe.run({ exclude: ["site-search"] }, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
        found.push(...violations.map(v => [path, v.id, v.nodes.map(n => n.target.join(" ")).slice(0, 3)]));
        assert.deepEqual(errors, [], path);
        await page.close();
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    assert.deepEqual(found, []);
    assert.ok(demos > 11);
  });
}

const demo = async (path, name) => {
  const { page } = await open(path);
  const root = page.locator(`[data-demo=${name}]`).first();
  await root.scrollIntoViewIfNeeded();
  await page.waitForFunction(el => "ready" in el.dataset, await root.elementHandle());
  return { page, root, log: () => root.locator("xpath=following-sibling::p").innerText() };
};

test("demos report the DOM work", async () => {
  const counter = await demo("guide/start/", "counter");
  await counter.root.getByRole("button").click();
  assert.equal(await counter.root.innerText(), "回数 1");
  assert.equal(await counter.log(), '操作 increment / 値 "" → 変更した DOM：文字 1');
  const list = await demo("guide/lists/", "list");
  await list.root.getByRole("textbox").first().fill("資料を直す");
  await list.root.getByRole("button", { name: "逆順にする" }).click();
  // The focused row keeps its place in the document while its siblings move.
  assert.match(await list.log(), /^操作 reverse .*移動 2$/);
  assert.equal(await list.page.evaluate(() => document.activeElement.value), "資料を直す");
  await list.root.getByRole("button", { name: "会議室を予約するを削除" }).click();
  assert.match(await list.log(), /操作 remove \/ 値 "" \/ キー t2 /);
  assert.equal(await list.root.getByRole("listitem").count(), 2);
});

test("demos keep refused boxes, draw stars and connect the drawing area", async () => {
  const agreement = await demo("guide/events/", "agreement");
  const [agree, lock] = await agreement.root.getByRole("checkbox").all();
  await agree.click();
  await agreement.root.getByText("同意しています").waitFor();
  await lock.click();
  await agree.click();
  assert.equal(await agree.isChecked(), true);
  const rating = await demo("guide/view/", "rating");
  const filled = () => rating.root.locator('path[fill="#df9465"]').count();
  assert.equal(await filled(), 3);
  await rating.root.getByRole("button", { name: "増やす" }).click();
  assert.equal(await filled(), 4);
  assert.ok((await rating.root.locator("path").first().boundingBox()).width > 20);
  const signature = await demo("guide/plugins/", "signature");
  await signature.root.getByLabel("線の色").fill("#ff0000");
  const box = await signature.root.locator("canvas").boundingBox();
  await signature.page.mouse.move(box.x + 20, box.y + 20);
  await signature.page.mouse.down();
  await signature.page.mouse.move(box.x + 80, box.y + 20, { steps: 4 });
  await signature.page.mouse.up();
  await signature.root.getByText("書いた線：1本").waitFor();
  const pixel = await signature.root.locator("canvas").evaluate(el => [...el.getContext("2d").getImageData(50, 20, 1, 1).data]);
  assert.deepEqual(pixel, [255, 0, 0, 255]);
});

test("command demos load, fail, recover and save", async () => {
  const rooms = await demo("guide/data/", "rooms");
  await rooms.root.getByRole("button", { name: "読み込む" }).click();
  await rooms.root.getByText("3室あります").waitFor();
  assert.equal(await rooms.root.getByRole("listitem").count(), 3);
  await rooms.root.getByRole("button", { name: "失敗させる" }).click();
  await rooms.root.getByText("読み込めませんでした").waitFor();
  const pad = await demo("guide/data/", "memo_pad");
  await pad.root.getByLabel("メモ").pressSequentially("abc");
  await pad.root.getByText(/に保存しました/).waitFor();
});

test("demos show without scripts, and the booking sample works at the published path", async () => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(origin + "guide/start/");
  assert.equal(await page.getByRole("button", { name: "回数 0" }).isVisible(), true);
  await context.close();
  const booking = await open("booking/");
  await booking.page.getByLabel("予約を検索").fill("桜");
  assert.deepEqual(booking.errors, []);
});
