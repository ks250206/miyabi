import { batch } from "./state.mjs";

const mounted = new WeakMap();
const HTML = "http://www.w3.org/1999/xhtml";
const roots = { svg: "http://www.w3.org/2000/svg", math: "http://www.w3.org/1998/Math/MathML" };

const same = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);
const expand = spec => {
  while (spec.memo?.value) spec = spec.memo.value.render();
  return spec;
};

// Show the view in place of the current content.
export function mount(root, view, dispatch, plugins = {}) {
  return start(root, view, dispatch, plugins, false);
}

// Take over HTML that render_html made from the same view.
export function hydrate(root, view, dispatch, plugins = {}) {
  return start(root, view, dispatch, plugins, true);
}

function start(root, view, dispatch, plugins, adopting) {
  mounted.get(root)?.();
  // Input made before the scripts loaded. Keep it and report it below.
  const edited = new Set(adopting ? [...root.querySelectorAll("input, select, textarea")].filter(isEdited) : []);
  if (!adopting) root.replaceChildren();
  let differs = false;
  const controlled = new Set();
  let jobs = [];

  function run(work) {
    const result = batch(work);
    restoreChecks();
    return result;
  }

  // User input toggles a box before the application decides.
  function restoreChecks() {
    for (const { node, checked } of controlled) {
      if (!edited.has(node) && node.checked !== checked) node.checked = checked;
    }
  }

  function item(node, spec, key) {
    return { node, tag: spec.tag, key, children: [], events: new Map(), attrs: new Map(), plugins: new Map() };
  }

  function namespace(parent, tag) {
    return roots[tag] ?? (parent.localName === "foreignObject" ? HTML : parent.namespaceURI ?? HTML);
  }

  function create(parent, spec, key) {
    if (!spec.tag) return item(document.createTextNode(spec.text), spec, key);
    const space = namespace(parent, spec.tag);
    return item(space === HTML ? document.createElement(spec.tag) : document.createElementNS(space, spec.tag), spec, key);
  }

  // Pair the existing nodes with the specs in order. The parser joins adjacent
  // text and drops empty text, so split it again here.
  function adopt(parent, specs) {
    const nodes = [...parent.childNodes].filter(node => {
      const blank = parent === root && (node.nodeType === 8 || node.nodeType === 3 && !node.data.trim());
      if (blank) node.remove();
      return !blank;
    });
    const items = specs.map(({ spec, key }) => {
      const node = nodes[0];
      if (!spec.tag && !spec.text) return create(parent, spec, key);
      if (!spec.tag && node?.nodeType === 3 && node.data.startsWith(spec.text)) {
        if (node.data.length > spec.text.length) nodes[0] = node.splitText(spec.text.length);
        else nodes.shift();
        return item(node, spec, key);
      }
      if (spec.tag && node?.localName === spec.tag && node.namespaceURI === namespace(parent, spec.tag)) {
        nodes.shift();
        const found = item(node, spec, key);
        for (const { name, value } of node.attributes) found.attrs.set(name, value);
        // render_html writes these states as attributes.
        if (spec.tag === "option") found.attrs.delete("selected");
        if (spec.check?.value !== undefined) found.attrs.delete("checked");
        found.adopted = true;
        return found;
      }
      differs = true;
      return create(parent, spec, key);
    });
    if (nodes.length) differs = true;
    for (const node of nodes) node.remove();
    return items;
  }

  function dispose(item) {
    item.disposed = true;
    controlled.delete(item);
    for (const [type, fn] of item.events) item.node.removeEventListener(type, fn);
    for (const { active } of item.plugins.values()) active?.destroy?.();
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
    const editing = edited.has(node) || node === document.activeElement && item.attrs.get("value") === attrs.get("value");
    item.attrs = attrs;
    item.checked = spec.check?.value;
    if (item.checked === undefined) controlled.delete(item);
    else controlled.add(item);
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
        // A box without a value would always report "on".
        const box = item.checked !== undefined && node.type === "checkbox" && !item.attrs.has("value");
        // List items and progress bars have a numeric value.
        const value = box ? String(node.checked) : typeof node.value === "string" ? node.value : "";
        if (action) run(() => dispatch(action, value, item.keyContext, event));
      };
      node.addEventListener(type, listener);
      events.set(type, listener);
    }
    // The text inside a textarea is its initial value, not a child of the view.
    const specs = spec.children.map(prepare);
    const old = item.adopted && spec.tag !== "textarea" ? adopt(node, specs) : item.children;
    item.adopted = false;
    item.children = reconcile(node, old, specs, key);
    // Update live properties after options exist. Avoid resetting a text caret.
    if (!editing && attrs.has("value") && node.value !== attrs.get("value")) node.value = attrs.get("value");
    connect(item, new Map(spec.plugins));
  }

  // Plugins start after the whole update, when their element is in the document.
  function connect(item, wanted) {
    for (const [name, plugin] of item.plugins) {
      if (wanted.has(name)) continue;
      item.plugins.delete(name);
      plugin.active?.destroy?.();
    }
    for (const [name, value] of wanted) {
      const plugin = item.plugins.get(name);
      if (plugin?.value === value) continue;
      if (plugin) {
        plugin.value = value;
        jobs.push(() => item.plugins.get(name) === plugin && plugin.active?.update?.(value));
        continue;
      }
      if (!Object.hasOwn(plugins, name)) throw new Error("Unknown plugin: " + name);
      const added = { value };
      item.plugins.set(name, added);
      const send = (action, data = "") => {
        if (!item.disposed) run(() => dispatch(action, data, item.keyContext));
      };
      jobs.push(() => {
        if (item.disposed) return;
        added.active = plugins[name](item.node, value, send);
        // Starting may already have changed the state.
        if (added.value !== value) added.active?.update?.(added.value);
      });
    }
  }

  // Expanding is the costly part of a memo, so leave it until its inputs differ.
  function prepare(spec) {
    const inputs = spec.memo?.value?.inputs;
    if (!inputs) return { spec, key: spec.key };
    if (spec.attrs.length || spec.events.length || spec.plugins.length || spec.check?.value !== undefined) {
      throw new Error("Set attributes inside the memo");
    }
    let made;
    return { inputs, key: spec.key, get spec() { return made ??= expand(spec); } };
  }

  function reconcile(parent, old, specs, context) {
    const byKey = new Map(old.filter(item => item.key).map(item => [item.key, item]));
    const used = new Set();
    const keys = new Set();
    const next = specs.map((source, i) => {
      const { key, inputs } = source;
      if (key && keys.has(key)) throw new Error("Duplicate key: " + key);
      keys.add(key);
      const prior = key ? byKey.get(key) : old[i];
      if (inputs && prior?.inputs && prior.key === key && same(prior.inputs, inputs)) {
        used.add(prior);
        return prior;
      }
      const spec = source.spec;
      const item = prior?.tag === spec.tag && prior.key === key ? prior : create(parent, spec, key);
      used.add(item);
      patch(item, spec, key || context);
      item.inputs = inputs;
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

  function replay() {
    for (const field of [...edited]) {
      // The other half of a radio change is the button that lost its mark.
      if (!root.contains(field) || field.type === "radio" && !field.checked) continue;
      // Protect the fields that are still waiting from the updates this causes.
      edited.delete(field);
      for (const type of ["input", "change"]) field.dispatchEvent(new Event(type, { bubbles: true }));
    }
    edited.clear();
    restoreChecks();
  }

  let tree = [];
  function render(spec) {
    const specs = [prepare(spec)];
    tree = reconcile(root, adopting ? adopt(root, specs) : tree, specs, "");
    adopting = false;
    restoreChecks();
  }
  function settle() {
    const ready = jobs;
    jobs = [];
    for (const job of ready) job();
  }
  render(view.get());
  if (differs) console.warn("Miyabi: the HTML differs from the view, so the different parts were replaced");
  const unsubscribe = view.subscribe(spec => {
    render(spec);
    settle();
  });
  function destroy() {
    if (mounted.get(root) !== destroy) return;
    mounted.delete(root);
    unsubscribe();
    tree.forEach(dispose);
    tree = [];
    root.replaceChildren();
  }
  mounted.set(root, destroy);
  settle();
  // Wait for the caller to finish its own setup.
  if (edited.size) queueMicrotask(replay);
  return destroy;
}

function isEdited(field) {
  if (field.type === "file") return field.files.length > 0;
  if (field.type === "checkbox" || field.type === "radio") return field.checked !== field.defaultChecked;
  if (field.localName === "textarea") return field.value !== field.defaultValue;
  if (field.localName === "input") {
    // Some types, such as range, turn a missing or invalid value into another one.
    const fresh = document.createElement("input");
    for (const { name, value } of field.attributes) if (name !== "type") fresh.setAttribute(name, value);
    // The limits must be in place when the type sets the initial value.
    fresh.type = field.type;
    return field.value !== fresh.value;
  }
  const options = [...field.options];
  if (field.multiple) return options.some(option => option.selected !== option.defaultSelected);
  const first = options.findLast(option => option.defaultSelected) ?? options.find(option => !option.disabled);
  return first !== field.selectedOptions[0];
}
