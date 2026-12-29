// Changes are immediately readable. Only subscriber delivery is deferred.
let depth = 0;
const pending = new Set();

export function batch(work) {
  depth++;
  try {
    return work();
  } finally {
    if (--depth === 0) flush();
  }
}

function flush() {
  depth++;
  try {
    for (const notify of pending) {
      pending.delete(notify);
      notify();
    }
  } finally {
    depth--;
  }
}

function observable(get, connect) {
  const listeners = new Set();
  let disconnect;
  function change() {
    for (const notify of listeners) pending.add(notify);
    if (!depth) flush();
  }
  function subscribe(listener) {
    let previous = get();
    function notify() {
      const next = get();
      if (Object.is(next, previous)) return;
      const old = previous;
      previous = next;
      listener(next, old);
    }
    if (!listeners.size) disconnect = connect?.(change);
    listeners.add(notify);
    return () => {
      pending.delete(notify);
      if (listeners.delete(notify) && !listeners.size) disconnect?.();
    };
  }
  return { get, subscribe, change };
}

export function signal(value) {
  const { get, subscribe, change } = observable(() => value);
  function set(next) {
    if (Object.is(value, next)) return;
    value = next;
    change();
  }
  return { get, set, subscribe };
}

export function derived(sources, compute) {
  let inputs, value;
  function read() {
    const next = sources.map(source => source.get());
    if (!inputs || next.some((item, i) => !Object.is(item, inputs[i]))) {
      value = compute(...next);
      inputs = next;
    }
    return value;
  }
  const { get, subscribe } = observable(read, change => {
    const stops = sources.map(source => source.subscribe(change));
    return () => stops.forEach(stop => stop());
  });
  return { get, subscribe };
}
