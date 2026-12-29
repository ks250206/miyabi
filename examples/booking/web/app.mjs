import { initial, loaded, failed, update, view } from "./booking.mjs";
import { signal, derived } from "./host/state.mjs";
import { mount } from "./host/dom.mjs";

export function start(root) {
  const model = signal(initial());
  const screen = derived([model], view);
  const controller = new AbortController();

  async function load() {
    model.set(initial());
    try {
      const response = await fetch("./bookings.json", { signal: controller.signal });
      if (!response.ok) throw new Error(response.statusText);
      model.set(loaded(await response.json()));
    } catch {
      if (!controller.signal.aborted) model.set(failed());
    }
  }

  const destroy = mount(root, screen, (action, value, key) => {
    if (action === "retry") return load();
    model.set(update(model.get(), action, value, key));
  });
  load();
  return () => {
    controller.abort();
    destroy();
  };
}

start(document.querySelector("#app"));
