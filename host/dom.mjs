import { batch } from "./state.mjs";

const mounted = new WeakMap();

export function mount(root, view, dispatch) {
  mounted.get(root)?.();
  root.replaceChildren();

  function create(spec) {
    const node = spec.tag ? document.createElement(spec.tag) : document.createTextNode(spec.text);
    return { node, tag: spec.tag, key: spec.key, children: [], events: new Map(), attrs: new Map() };
  }

  function dispose(item) {
    for (const [type, fn] of item.events) item.node.removeEventListener(type, fn);
    item.children.forEach(dispose);
  }

  function patch(item, spec, key) {
    const { node, events } = item;
    if (!spec.tag) {
      if (node.data !== spec.text) node.data = spec.text;
      return;
    }
    const attrs = new Map(spec.attrs);
    for (const name of item.attrs.keys()) {
      if (!attrs.has(name)) node.removeAttribute(name);
    }
    for (const [name, value] of attrs) {
      if (item.attrs.get(name) !== value) node.setAttribute(name, value);
    }
    const editing = node === document.activeElement && item.attrs.get("value") === attrs.get("value");
    item.attrs = attrs;
    // Handlers read current bindings, even if a keyed row was moved.
    item.bindings = new Map(spec.events);
    item.keyContext = key;
    for (const [type, listener] of events) {
      if (!item.bindings.has(type) && !item.bindings.has(type + ".prevent")) {
        node.removeEventListener(type, listener);
        events.delete(type);
      }
    }
    for (const [name] of spec.events) {
      const type = name.replace(/\.prevent$/, "");
      if (events.has(type)) continue;
      const listener = event => {
        const prevent = item.bindings.has(type + ".prevent");
        if (prevent) event.preventDefault();
        const action = item.bindings.get(prevent ? type + ".prevent" : type);
        if (action) batch(() => dispatch(action, node.value ?? "", item.keyContext, event));
      };
      node.addEventListener(type, listener);
      events.set(type, listener);
    }
    item.children = reconcile(node, item.children, spec.children, key);
    // Update live properties after options exist. Avoid resetting a text caret.
    if (!editing && attrs.has("value") && node.value !== attrs.get("value")) node.value = attrs.get("value");
  }

  function reconcile(parent, old, specs, context) {
    const byKey = new Map(old.filter(item => item.key).map(item => [item.key, item]));
    const used = new Set();
    const keys = new Set();
    const next = specs.map((spec, i) => {
      if (spec.key && keys.has(spec.key)) throw new Error("Duplicate key: " + spec.key);
      keys.add(spec.key);
      const prior = spec.key ? byKey.get(spec.key) : old[i];
      const item = prior?.tag === spec.tag && prior.key === spec.key ? prior : create(spec);
      used.add(item);
      patch(item, spec, spec.key || context);
      return item;
    });
    for (const item of old) {
      if (used.has(item)) continue;
      dispose(item);
      item.node.remove();
    }
    // Leave the focused subtree in place. Move siblings around it, even on
    // browsers where insertBefore would blur and commit an input on detach.
    const anchor = next.findIndex(item => item.node.contains(document.activeElement));
    let before = null;
    for (let i = next.length - 1; i >= 0; i--) {
      const node = next[i].node;
      if (i !== anchor && (node.parentNode !== parent || node.nextSibling !== before)) {
        parent.insertBefore(node, before);
      }
      before = node;
    }
    return next;
  }

  let tree = [];
  function render(spec) {
    tree = reconcile(root, tree, [spec], "");
  }
  render(view.get());
  const unsubscribe = view.subscribe(render);
  function destroy() {
    if (mounted.get(root) !== destroy) return;
    mounted.delete(root);
    unsubscribe();
    tree.forEach(dispose);
    tree = [];
    root.replaceChildren();
  }
  mounted.set(root, destroy);
  return destroy;
}
