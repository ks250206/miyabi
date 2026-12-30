import { before, after } from "node:test";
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

// Run in a page whose #app holds the given server HTML, with short node builders.
export async function run(t, html, work, arg) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const problems = [];
  page.on("pageerror", e => problems.push(e.message));
  page.on("console", message => {
    if (message.type() === "warning" || message.text().startsWith("Miyabi:")) problems.push(message.text());
  });
  await page.route("**/blank", route => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: `<!doctype html><div id="app">${html}</div>
<script type="module">
import * as dom from "/host/dom.mjs";
import { start } from "/host/app.mjs";
import { signal } from "/host/state.mjs";
const some = value => ({ tag: "Some", value });
const none = { tag: "None" };
const node = extra => ({ tag: "", key: "", text: "", attrs: [], events: [], children: [], check: none, plugins: [], memo: none, ...extra });
Object.assign(window, dom, {
  start, signal, root: document.querySelector("#app"), calls: [],
  text: value => node({ text: value }),
  el: (tag, attrs = {}, children = [], { on = {}, check, plugins = {}, key = "" } = {}) => node({
    tag, key, children, attrs: Object.entries(attrs), events: Object.entries(on),
    plugins: Object.entries(plugins), check: check === undefined ? none : some(check),
  }),
  memo: (inputs, render, key = "") => node({ key, memo: some({ inputs, render }) }),
});
window.log = (...args) => calls.push(args.slice(0, 3).join(":"));
</script>`,
  }));
  t.after(() => page.close());
  await page.goto(url + "/blank");
  await page.waitForFunction(() => window.log);
  const result = await page.evaluate(work, arg);
  return { result, problems, page };
}
