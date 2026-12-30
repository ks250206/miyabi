import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium } from "playwright";
import { serve } from "../scripts/serve.mjs";

let browser, server, url;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  server = serve();
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  server?.close();
  await browser?.close();
});

async function open(t) {
  const page = await browser.newPage();
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  return page;
}

test("load, filter, submit and edit a keyed row while reversing order", async t => {
  const page = await open(t);
  let navigations = 0;
  page.on("framenavigated", () => navigations++);
  await page.goto(url);
  const rows = page.locator("li");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 6);
  const search = page.getByRole("searchbox");
  await search.fill("桜");
  assert.equal(await rows.count(), 2);
  await search.fill("未登録");
  await page.getByText("該当する予約はありません").waitFor();
  const title = page.locator("form input");
  await title.fill("打ち合わせ <b>新規</b>");
  await page.selectOption('[name="room"]', "藤");
  await page.selectOption('[name="hour"]', "12");
  await page.getByRole("button", { name: "予約を追加" }).click();
  assert.equal(await rows.count(), 7);
  assert.equal(await title.inputValue(), "");
  assert.equal(await search.inputValue(), "");
  const added = rows.nth(3);
  assert.match(await added.innerText(), /12:00.*13:00/);
  assert.equal(await added.locator("input").inputValue(), "打ち合わせ <b>新規</b>");
  const first = rows.first().locator("input");
  const original = await first.elementHandle();
  await first.fill("朝会を編集中");
  await original.evaluate(input => input.setSelectionRange(1, 3));
  await page.click("#sort");
  assert.equal(await original.evaluate(input =>
    document.activeElement === input && input === document.querySelector("li:last-child input")
  ), true);
  assert.deepEqual(await original.evaluate(input => [input.value, input.selectionStart, input.selectionEnd]),
    ["朝会を編集中", 1, 3]);
  await search.fill("編集中");
  assert.equal(await rows.count(), 1);
  assert.equal(navigations, 1);
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("loading, failed fetch and successful retry", async t => {
  const page = await open(t);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/bookings.json", async route => {
    await gate;
    await route.fulfill({ status: 503 });
  }, { times: 1 });
  await page.goto(url);
  await page.getByText("予約を読み込み中…").waitFor();
  release();
  await page.getByRole("alert").waitFor();
  await page.getByText("再試行").click();
  await page.locator("li").first().waitFor();
  assert.equal(await page.locator("li").count(), 6);
});

test("remount releases previous subscriptions and listeners", async t => {
  const page = await open(t);
  await page.goto(url);
  await page.locator("li").first().waitFor();
  const events = await page.evaluate(async () => {
    const { mount } = await import("./host/dom.mjs");
    const { signal } = await import("./host/state.mjs");
    const { view, loaded } = await import("./booking.mjs");
    const root = document.querySelector("#app");
    const screen = signal(view(loaded([])));
    const calls = [];
    const dispatch = action => calls.push(action);
    const old = root.querySelector("#sort");
    const first = mount(root, screen, dispatch);
    const detached = root.querySelector("#sort");
    const last = mount(root, screen, dispatch);
    first();
    old.click();
    detached.click();
    root.querySelector("#sort").click();
    last();
    screen.set(view(loaded([])));
    return [calls, root.childElementCount];
  });
  assert.deepEqual(events, [["sort"], 0]);
});

test("Shiki HTML and DOM rendering agree for lists, nested fields and branches", async t => {
  const { initial, failed, loaded, server_view, update } = await import("../dist/booking.mjs");
  const ready = loaded([
    { id: "x", room: "桜", title: 'A & "<morning>"', hour: 9 },
    { id: "y", room: "藤", title: "設計", hour: 12 },
  ]);
  const page = await open(t);
  await page.goto(url);
  const states = [initial(), failed(), loaded([]), ready, update(ready, "sort", "", "")];
  for (const model of states) {
    const html = server_view(model);
    assert.equal(html.tag, "Ok", html.value);
    const matches = await page.evaluate(async ({ model, html }) => {
      const { mount } = await import("./host/dom.mjs");
      const { signal } = await import("./host/state.mjs");
      const { view } = await import("./booking.mjs");
      const root = document.createElement("div");
      const destroy = mount(root, signal(view(model)), () => {});
      const parsed = document.createElement("div");
      parsed.innerHTML = html;
      // selected is serialized by SSR and is a live property in the browser.
      function snapshot(node) {
        if (node.nodeType === 3) return node.data;
        const attrs = Array.from(node.attributes, a => [a.name, a.value]).filter(([k]) => k !== "selected");
        return [node.localName, attrs, node.value, Array.from(node.childNodes, snapshot)];
      }
      const pair = [snapshot(parsed), snapshot(root)];
      destroy();
      return pair;
    }, { model, html: html.value });
    assert.deepEqual(matches[0], matches[1]);
  }
});
