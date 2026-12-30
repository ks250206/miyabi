import { signal, derived } from "./state.mjs";
import { mount as mountView } from "./dom.mjs";

// Run a Shiki module with these functions:
//   initial() -> (Model, Array[Command])
//   update(Model, action, value, key) -> (Model, Array[Command])
//   view(Model) -> Node
// Pass a model to continue from it. initial() and its commands are then skipped.
export function start(root, app, { mount = mountView, model, ports = {}, plugins } = {}) {
  const [first, commands] = model === undefined ? app.initial() : [model, []];
  const state = signal(first);
  const running = new Set();
  const slots = new Map();
  let stopped = false;

  function send(action, value = "", key = "") {
    if (stopped) return;
    const [next, commands] = app.update(state.get(), action, value, key);
    state.set(next);
    launch(commands);
  }

  // Miyabi updates the screen when the event handler returns. Commands start after that.
  function launch(commands) {
    if (commands.length) queueMicrotask(() => commands.forEach(run));
  }

  const work = {
    async request({ name, url, body, headers }, { signal }) {
      let response, text;
      try {
        response = await fetch(url, { method: name, headers, body: body || undefined, signal });
        text = await response.text();
      } catch {
        return ["failed", ""];
      }
      return [response.ok ? "done" : "failed", text, String(response.status)];
    },
    delay({ wait }, { signal }) {
      return new Promise(resolve => {
        const timer = setTimeout(resolve, Number(wait), ["done", ""]);
        signal.addEventListener("abort", () => clearTimeout(timer));
      });
    },
    async call({ name, body }, context) {
      try {
        return ["done", String(await ports[name](body, context) ?? "")];
      } catch (error) {
        return ["failed", error?.message ?? String(error)];
      }
    },
  };

  async function run(command) {
    const { kind, name, url, key, slot } = command;
    if (stopped) return;
    if (slot) slots.get(slot)?.abort();
    if (kind === "cancel") return;
    if (kind === "call" && !Object.hasOwn(ports, name)) throw new Error("Unknown port: " + name);
    const task = new AbortController();
    const { signal } = task;
    running.add(task);
    if (slot) slots.set(slot, task);
    signal.addEventListener("abort", finish);
    function finish() {
      running.delete(task);
      if (slots.get(slot) === task) slots.delete(slot);
    }
    const relay = (...message) => {
      if (!signal.aborted) send(...message);
    };
    const [outcome, value, status] = await work[kind](command, { signal, key, root, send: relay });
    if (signal.aborted) return;
    finish();
    const replies = new Map(command.replies);
    const action = replies.get(status) ?? replies.get(outcome);
    if (action) send(action, value, key);
    else if (outcome === "failed") {
      console.error(`Miyabi: no action for the failure of ${name} ${url || value} ${status ?? ""}`.trim());
    }
  }

  const destroy = mount(root, derived([state], app.view), send, plugins);
  launch(commands);

  return {
    send,
    get model() { return state.get(); },
    stop() {
      stopped = true;
      for (const task of running) task.abort();
      destroy();
    },
  };
}
