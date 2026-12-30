import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "./support.mjs";

// Define an application whose messages choose commands from a table.
const setup = `
window.command = extra => ({ kind: "request", name: "GET", url: "", body: "", headers: [], wait: 0n, replies: [], key: "", slot: "", ...extra });
window.define = (table, first = []) => ({
  initial: () => [[], first],
  update(model, action, value, key) {
    calls.push([action, value, key].join(":"));
    return [[...model, action], table[action] ?? []];
  },
  view: model => el("div", {}, [
    el("button", {}, [], { on: { click: "go" } }),
    el("input", { id: "field" }),
    el("p", {}, [text(model.join(" "))]),
  ]),
});
window.until = async test => {
  for (let i = 0; i < 200 && !test(); i++) await new Promise(done => setTimeout(done, 10));
  if (!test()) throw new Error("timed out: " + calls.join(" "));
};
window.go = () => root.querySelector("button").click();
`;
const app = (t, work, arg) => run(t, "", `(async arg => { ${setup}; return (${work})(arg); })(${JSON.stringify(arg ?? null)})`);

test("requests report the body, the status and the key", async t => {
  const { result, problems } = await app(t, async () => {
    const sent = [];
    window.fetch = async (url, { method, headers, body }) => {
      sent.push([method, url, headers.join(), body]);
      if (url === "/down") throw new TypeError("offline");
      return new Response(url === "/empty" ? null : "body of " + url, { status: { "/empty": 204, "/login": 401, "/taken": 409 }[url] ?? 200 });
    };
    const replies = [["done", "ok"], ["failed", "bad"], ["401", "login"], ["204", "gone"]];
    const urls = ["/list", "/empty", "/login", "/taken", "/down"];
    const commands = urls.map((url, i) => command({ url, replies, key: "k" + i }));
    commands[0] = command({ ...commands[0], name: "POST", body: "{}", headers: [["Content-Type", "application/json"]] });
    start(root, define({ go: commands }));
    go();
    await until(() => calls.length === 6);
    return { sent: sent.slice(0, 2), calls: calls.toSorted(), shown: root.querySelector("p").textContent.split(" ").length };
  });
  assert.deepEqual(result, {
    sent: [["POST", "/list", "Content-Type,application/json", "{}"], ["GET", "/empty", "", undefined]],
    calls: ["bad::k4", "bad:body of /taken:k3", "go::", "gone::k1", "login:body of /login:k2", "ok:body of /list:k0"],
    shown: 6,
  });
  assert.deepEqual(problems, []);
});

test("initial commands run, and a failure without an action is reported", async t => {
  const { result, problems } = await app(t, async () => {
    window.fetch = async url => new Response("", { status: url === "/ok" ? 200 : 500 });
    start(root, define({}, [command({ url: "/bad" }), command({ url: "/ok" }), command({ url: "/ok", replies: [["done", "ready"]] })]));
    await until(() => calls.length === 1);
    return calls;
  });
  assert.deepEqual(result, ["ready::"]);
  assert.deepEqual(problems, ["Miyabi: no action for the failure of GET /bad 500"]);
});

test("the latest command in a slot replaces the others, and cancel stops it", async t => {
  const { result, problems } = await app(t, async () => {
    const pending = {}, aborted = [];
    window.fetch = (url, { signal }) => new Promise((resolve, reject) => {
      pending[url] = () => resolve(new Response(url));
      signal.addEventListener("abort", () => { aborted.push(url); reject(signal.reason); });
    });
    const get = url => [command({ url, slot: "list", replies: [["done", "ok"], ["failed", "bad"]] })];
    const wait = action => [command({ kind: "delay", wait: 20n, slot: "wait", replies: [["done", action]] })];
    const running = start(root, define({
      a: get("/a"), b: get("/b"), c: get("/c"), stop: [command({ kind: "cancel", slot: "list" }), command({ kind: "cancel", slot: "none" })],
      type: wait("typed"), late: wait("never"),
    }));
    const tick = () => new Promise(done => setTimeout(done));
    for (const action of ["a", "b"]) { running.send(action); await tick(); }
    pending["/b"]();
    await until(() => calls.includes("ok:/b:"));
    for (const action of ["c", "stop"]) { running.send(action); await tick(); }
    running.send("type");
    running.send("type");
    await until(() => calls.includes("typed::"));
    await new Promise(done => setTimeout(done, 40));
    running.send("late");
    running.send("a");
    await tick();
    running.stop();
    running.send("ignored");
    await new Promise(done => setTimeout(done, 40));
    return { calls, aborted, left: root.childNodes.length };
  });
  assert.deepEqual(result, {
    calls: ["a::", "b::", "ok:/b:", "c::", "stop::", "type::", "type::", "typed::", "late::", "a::"],
    aborted: ["/a", "/c", "/a"], left: 0,
  });
  assert.deepEqual(problems, []);
});

test("ports run after the screen changes, return a value and send messages", async t => {
  const { result, problems } = await app(t, async () => {
    const port = (name, body = "", extra) => command({ kind: "call", name, body, replies: [["done", "ok"], ["failed", "bad"]], ...extra });
    const seen = [];
    let push;
    const running = start(root, define({
      go: [port("focus", "field"), port("count"), port("fail"), port("listen", "", { slot: "feed", key: "k" })],
      quiet: [command({ kind: "cancel", slot: "feed" })],
    }), {
      ports: {
        focus(id, { root }) {
          seen.push(root.querySelector("p").textContent);
          root.querySelector("#" + id).focus();
        },
        count: async () => 3,
        fail() { throw new Error("no camera"); },
        listen: (_, { send, signal, key }) => new Promise(() => {
          push = send;
          seen.push(key);
          signal.addEventListener("abort", () => seen.push("closed"));
        }),
      },
    });
    go();
    await until(() => calls.length === 4 && push);
    push("news", "1", "x");
    running.send("quiet");
    await Promise.resolve();
    push("news", "2");
    return { calls: calls.toSorted(), seen, focused: document.activeElement.id, model: running.model.length };
  });
  assert.deepEqual(result, {
    calls: ["bad:no camera:", "go::", "news:1:x", "ok:3:", "ok::", "quiet::"], seen: ["go", "k", "closed"], focused: "field", model: 6,
  });
  assert.deepEqual(problems, []);
});

test("an unknown port is an error", async t => {
  const { problems } = await app(t, async () => {
    start(root, define({}, [command({ kind: "call", name: "missing" })]));
    await new Promise(done => setTimeout(done, 20));
  });
  assert.deepEqual(problems, ["Unknown port: missing"]);
});

test("start continues from the model of the server HTML", async t => {
  const { loaded, server_view } = await import("../dist/booking.mjs");
  const model = loaded([{ id: "x", room: "桜", title: "朝会", hour: 9 }]);
  const { result, problems } = await run(t, server_view(model).value, `(async model => {
    const booking = await import("/booking.mjs");
    window.fetch = () => { throw new Error("The rows are already here"); };
    const row = root.querySelector("li");
    start(root, booking, { model, mount: hydrate });
    root.querySelector("#sort").click();
    return [row === root.querySelector("li"), row.querySelector("input").value];
  })(${JSON.stringify(model, (_, value) => typeof value === "bigint" ? Number(value) : value)})`);
  assert.deepEqual(result, [true, "朝会"]);
  assert.deepEqual(problems, []);
});
