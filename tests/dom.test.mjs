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

// Run in a page whose #app holds the given server HTML, with short node builders.
async function run(t, html, work) {
  const page = await browser.newPage();
  const problems = [];
  page.on("pageerror", e => problems.push(e.message));
  page.on("console", message => message.type() === "warning" && problems.push(message.text()));
  await page.route("**/blank", route => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: `<!doctype html><div id="app">${html}</div>
<script type="module">
import * as dom from "/host/dom.mjs";
import { signal } from "/host/state.mjs";
const some = value => ({ tag: "Some", value });
const none = { tag: "None" };
const node = extra => ({ tag: "", key: "", text: "", attrs: [], events: [], children: [], check: none, plugins: [], memo: none, ...extra });
Object.assign(window, dom, {
  signal, root: document.querySelector("#app"), calls: [],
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
  const result = await page.evaluate(work);
  return { result, problems, page };
}

test("hydrate keeps the server nodes, splits text and connects events", async t => {
  const html = "\n  <div class=\"a\"><p>回数 1</p><button>追加</button></div>\n";
  const { result, problems } = await run(t, html, () => {
    const before = [...root.querySelectorAll("*")];
    const view = n => el("div", { class: "a" }, [
      el("p", {}, [text("回数 "), text(""), text(String(n))]),
      el("button", {}, [text("追加")], { on: { click: "add" }, key: "k" }),
    ]);
    const model = signal(view(1));
    const destroy = hydrate(root, model, log);
    const kept = [...root.querySelectorAll("*")].every((node, i) => node === before[i]);
    root.querySelector("button").click();
    model.set(view(2));
    const shown = root.innerHTML;
    destroy();
    return { kept, shown, calls, left: root.childNodes.length };
  });
  assert.deepEqual(result, {
    kept: true, shown: '<div class="a"><p>回数 2</p><button>追加</button></div>', calls: ["add::k"], left: 0,
  });
  assert.deepEqual(problems, []);
});

test("hydrate replaces the parts that differ and says so once", async t => {
  const html = '<main id="old" title="x"><i>gone</i><p>same</p></main><footer></footer>';
  const { result, problems } = await run(t, html, () => {
    const main = root.firstChild;
    hydrate(root, signal(el("main", { id: "new" }, [el("p", {}, [text("same")]), el("b")])), log);
    return [root.innerHTML, root.firstChild === main];
  });
  assert.deepEqual(result, ['<main id="new"><p>same</p><b></b></main>', true]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /differs from the view/);
});

test("hydrate keeps and reports input made before the scripts ran", async t => {
  const html = `<form><input name="a" value="x"><textarea>
old</textarea><select value="2"><option value="1">1</option><option value="2" selected>2</option></select><input type="checkbox" checked><input type="radio" name="r" checked><input type="radio" name="r"><input name="untouched" value="y"></form>`;
  const { result, problems } = await run(t, html, async () => {
    const [a, box, first, second] = [...root.querySelectorAll("input")];
    const area = root.querySelector("textarea");
    const select = root.querySelector("select");
    a.focus();
    a.value = "typed";
    a.setSelectionRange(2, 2);
    area.value = "note";
    select.value = "1";
    box.click();
    second.click();
    const on = name => ({ on: { change: name } });
    const model = { a: "x", area: "old", select: "2", box: true, r: "1" };
    const view = m => el("form", {}, [
      el("input", { name: "a", value: m.a }, [], on("a")),
      el("textarea", { value: m.area }, [], on("area")),
      el("select", { value: m.select }, ["1", "2"].map(n => el("option", { value: n }, [text(n)])), on("select")),
      el("input", { type: "checkbox" }, [], { ...on("box"), check: m.box }),
      el("input", { type: "radio", name: "r" }, [], { ...on("first"), check: m.r === "1" }),
      el("input", { type: "radio", name: "r" }, [], { ...on("second"), check: m.r === "2" }),
      el("input", { name: "untouched", value: "y" }, [], on("untouched")),
    ]);
    const screen = signal(view(model));
    hydrate(root, screen, (action, value) => {
      log(action, value);
      if (action === "second") model.r = "2";
      else model[action] = action === "box" ? value === "true" : value;
      screen.set(view(model));
    });
    await Promise.resolve();
    return {
      calls, kept: a === root.querySelector("input") && document.activeElement === a, caret: a.selectionStart,
      values: [a.value, area.value, select.value, box.checked, first.checked, second.checked],
    };
  });
  assert.deepEqual(result, {
    calls: ["a:typed", "area:note", "select:1", "box:false", "second:on"], kept: true, caret: 2,
    values: ["typed", "note", "1", false, false, true],
  });
  assert.deepEqual(problems, []);
});

test("hydrate keeps the server state of untouched fields", async t => {
  const html = '<form><textarea>old</textarea><select value="2"><option value="1">1</option><option value="2" selected>2</option></select><input type="checkbox" checked><input type="range" min="0" max="10"><input type="range" value="7" max="10"><input type="color"></form>';
  const { result, problems } = await run(t, html, async () => {
    hydrate(root, signal(el("form", {}, [
      el("textarea", { value: "old" }),
      el("select", { value: "2" }, ["1", "2"].map(n => el("option", { value: n }, [text(n)]))),
      el("input", { type: "checkbox" }, [], { check: true, on: { change: "box" } }),
      el("input", { type: "range", min: "0", max: "10" }, [], { on: { change: "range" } }),
      el("input", { type: "range", value: "7", max: "10" }, [], { on: { change: "range" } }),
      el("input", { type: "color" }, [], { on: { change: "color" } }),
    ])), log);
    await Promise.resolve();
    return [...root.querySelectorAll("textarea, select")].map(f => f.value).concat(root.querySelector("input").checked, calls);
  });
  assert.deepEqual(result, ["old", "2", true]);
  assert.deepEqual(problems, []);
});

test("SVG and foreign content use their namespaces", async t => {
  const html = '<svg viewBox="0 0 9 9"><linearGradient></linearGradient></svg>';
  const { result, problems } = await run(t, html, () => {
    const drawing = [el("linearGradient"), el("foreignObject", {}, [el("p", {}, [text("x")])])];
    const svg = root.firstChild;
    const view = children => el("svg", { viewBox: "0 0 9 9" }, children);
    const model = signal(view(drawing.slice(0, 1)));
    hydrate(root, model, log);
    model.set(view(drawing));
    const kinds = [...root.querySelectorAll("*")].map(node => node.constructor.name);
    const size = svg.viewBox.baseVal.width;
    const shadow = document.createElement("div").attachShadow({ mode: "open" });
    mount(shadow, signal(el("p")), log);
    return { kept: svg === root.firstChild, kinds, size, shadow: shadow.firstChild.constructor.name };
  });
  assert.deepEqual(result, {
    kept: true, size: 9, shadow: "HTMLParagraphElement",
    kinds: ["SVGSVGElement", "SVGLinearGradientElement", "SVGForeignObjectElement", "HTMLParagraphElement"],
  });
  assert.deepEqual(problems, []);
});

test("checked follows the state when a change is refused", async t => {
  const { result, problems } = await run(t, "", () => {
    const view = (box, radio) => el("form", {}, [
      el("input", { type: "checkbox" }, [], { check: box, on: { change: "box" } }),
      el("input", { type: "checkbox", value: "mail" }, [], { check: false, on: { change: "mail" } }),
      ...["a", "b"].map(v => el("input", { type: "radio", name: "r", value: v }, [], { check: radio === v, on: { change: "radio" } })),
      el("input", { type: "checkbox" }, [], { on: { change: "free" } }),
    ]);
    const model = signal(view(false, "a"));
    let accept = false;
    mount(root, model, (action, value) => {
      log(action, value);
      if (accept && action === "box") model.set(view(value === "true", "a"));
    });
    const inputs = [...root.querySelectorAll("input")];
    const state = () => inputs.map(input => Number(input.checked)).join("");
    const seen = [state()];
    for (const input of [...inputs.slice(0, 2), inputs[3], inputs[4]]) input.click();
    seen.push(state());
    accept = true;
    inputs[0].click();
    seen.push(state());
    model.set(view(false, "b"));
    seen.push(state());
    return { seen, calls };
  });
  assert.deepEqual(result, {
    seen: ["00100", "00101", "10101", "00011"],
    calls: ["box:true", "mail:mail", "radio:b", "free:on", "box:true"],
  });
  assert.deepEqual(problems, []);
});

test("plugins start in the document, follow their value and stop", async t => {
  const { result, problems } = await run(t, "", () => {
    const view = (value, shown = true, n = 1) => el("section", {}, [
      el("h2", {}, [text(String(n))]),
      ...shown ? [el("div", {}, [], { plugins: { chart: value }, key: "chart" })] : [],
    ]);
    const model = signal(view("1"));
    let report;
    const plugins = {
      chart(node, value, send) {
        log("start", value, node.isConnected);
        report = send;
        node.append(document.createElement("canvas"));
        // The state can change while the first screen is still starting.
        if (value === "1") send("ready");
        return { update: value => log("update", value), destroy: () => log("stop", node.isConnected) };
      },
    };
    const stop = mount(root, model, (action, value, key) => {
      log(action, value, key);
      if (action === "ready") model.set(view("2"));
    }, plugins);
    model.set(view("2", true, 2));
    const canvas = root.querySelectorAll("canvas").length;
    report("pick", "Tokyo");
    model.set(view("2", false));
    report("late");
    model.set(view("3"));
    stop();
    let unknown;
    try { mount(root, model, log); } catch (error) { unknown = error.message; }
    return { calls, canvas, unknown };
  });
  assert.deepEqual(result, {
    canvas: 1, unknown: "Unknown plugin: chart",
    calls: ["start:1:true", "ready::chart", "update:2", "pick:Tokyo:chart", "stop:true", "start:3:true", "stop:true"],
  });
  assert.deepEqual(problems, []);
});

test("memo renders again only for new inputs, and moves with its key", async t => {
  const { result, problems } = await run(t, "<ul><li>a1</li><li>b1</li></ul>", () => {
    const row = (id, n) => memo([id, String(n)], () => {
      log(id + n);
      return el("li", {}, [text(id + n)], { on: { click: "pick" } });
    }, id);
    const view = (...rows) => el("ul", {}, rows);
    const model = signal(view(row("a", 1), row("b", 1)));
    hydrate(root, model, log);
    const [a, b] = root.querySelectorAll("li");
    model.set(view(row("b", 1), row("a", 2)));
    const moved = root.querySelectorAll("li")[0] === b && root.querySelectorAll("li")[1] === a;
    b.click();
    model.set(view(el("li", {}, [text("plain")], { key: "b" }), row("a", 2)));
    model.set(view(row("b", 1), row("a", 2)));
    let refused;
    try { model.set(view({ ...row("a", 2), attrs: [["class", "x"]] })); } catch (error) { refused = error.message; }
    return { calls, moved, shown: root.textContent, refused };
  });
  assert.deepEqual(result, {
    calls: ["a1", "b1", "a2", "pick::b", "b1"], moved: true, shown: "b1a2", refused: "Set attributes inside the memo",
  });
  assert.deepEqual(problems, []);
});

test("hydrate takes over the booking screen without changes", async t => {
  const { loaded, server_view } = await import("../dist/booking.mjs");
  const rows = [{ id: "x", room: "桜", title: "A & \"<b>\"", hour: 9 }, { id: "y", room: "藤", title: "設計", hour: 12 }];
  const { result, problems } = await run(t, server_view(loaded(rows)).value, `(async rows => {
    const { loaded, view } = await import("/booking.mjs");
    const before = [...root.querySelectorAll("*")];
    const changes = new MutationObserver(() => {});
    changes.observe(root, { subtree: true, childList: true, characterData: true });
    hydrate(root, signal(view(loaded(rows))), log);
    const after = [...root.querySelectorAll("*")];
    return [before.length > 20, after.length === before.length && after.every((node, i) => node === before[i]), changes.takeRecords().filter(r => [...r.addedNodes].some(n => n.nodeType === 1)).length];
  })(${JSON.stringify(rows)})`);
  assert.deepEqual(result, [true, true, 0]);
  assert.deepEqual(problems, []);
});
