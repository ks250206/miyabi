import { test } from "node:test";
import assert from "node:assert/strict";
import { batch, signal, derived } from "../host/state.mjs";

test("nested batches publish only the final derived value", () => {
  const a = signal(1);
  const b = signal(2);
  const sum = derived([a, b], (x, y) => x + y);
  const twice = derived([sum], n => n * 2);
  const changes = [];
  const stop = twice.subscribe((next, old) => changes.push([next, old]));
  batch(() => {
    a.set(4);
    batch(() => b.set(5));
    assert.equal(twice.get(), 18);
    assert.deepEqual(changes, []);
  });
  assert.deepEqual(changes, [[18, 6]]);
  batch(() => { a.set(5); b.set(4); });
  stop();
  stop();
  b.set(7);
  assert.deepEqual(changes, [[18, 6]]);
  assert.equal(twice.get(), 24);
});

test("unsubscribe cancels queued notifications and reentrant changes settle", () => {
  const count = signal(0);
  const changes = [];
  count.subscribe(value => {
    changes.push(value);
    if (value === 1) count.set(2);
  });
  const stop = count.subscribe(() => assert.fail("removed subscription"));
  batch(() => { count.set(1); stop(); });
  count.set(2);
  assert.deepEqual(changes, [1, 2]);
});
