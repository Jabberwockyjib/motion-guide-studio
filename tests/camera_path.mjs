import assert from 'node:assert/strict';
import test from 'node:test';
import {bake, curve, valid} from '../camera/path.mjs';

const base = Array.from({length: 13}, (_, f) =>
  [f < 6 ? 5 + f : -90 + f, 3, 8, 2, 1, 0, 36 + f, f - 2]);
const shifted = (f, delta) => base[f].map((v, i) => i === 0 ? v + delta : v);

test('no manual edits preserve the original path', () => {
  for (const edit of [undefined, null, {}, {ease: 'linear', keys: {}}])
    assert.equal(bake(base, edit), base);
});

test('linear offsets preserve authored movement and an internal cut', () => {
  const keys = {10: shifted(10, 12), 2: base[2], 6: shifted(6, 4)};
  const path = bake(base, {ease: 'linear', keys});
  for (const [f, key] of Object.entries(keys)) assert.deepEqual(path[f], key);
  assert.deepEqual(path[0], base[0]);
  assert.deepEqual(path[5], shifted(5, 3));
  assert.deepEqual(path[7], shifted(7, 6));
  assert.deepEqual(path[12], shifted(12, 12));
  assert.ok(path.every(valid));
});

test('one key adjusts the full move, including before the key', () => {
  const key = base[5].slice();
  key[6] += 4;
  const path = bake(base, {ease: 'smooth', keys: {5: key}});
  path.forEach((pose, f) => {
    assert.deepEqual(pose, base[f].map((v, i) => i === 6 ? v + 4 : v));
  });
  path[5][6] = 0;
  assert.equal(key[6], 45);
  assert.equal(base[5][6], 41);
});

test('smoothstep eases in and out and lands precisely on absolute keys', () => {
  const keys = {0: base[0], 4: shifted(4, 32)};
  const path = bake(base, {ease: 'smooth', keys});
  assert.deepEqual(path.slice(0, 5), [0, 5, 16, 27, 32].map((d, f) => shifted(f, d)));
  const precise = [0.00000000001, ...base[10].slice(1)];
  assert.deepEqual(bake(base, {keys: {10: precise}})[10], precise);
});

test('timing graphs and baked poses agree on every curve', () => {
  const quarter = {linear: .25, smooth: .15625, gentle: .203125,
    smoother: .103515625, 'ease-in': .0625, 'ease-out': .4375};
  const keys = {0: base[0], 4: shifted(4, 32)};
  for (const [ease, expected] of Object.entries(quarter)) {
    assert.equal(curve(ease, 0), 0);
    assert.equal(curve(ease, .25), expected);
    assert.equal(curve(ease, 1), 1);
    assert.deepEqual(bake(base, {keys, ease})[1], shifted(1, 32 * expected));
    assert.deepEqual(bake(base, {keys, segments: {0: ease}})[1], shifted(1, 32 * expected));
  }
  assert.equal(curve(undefined, .25), quarter.smooth);
});

test('segment timing starts at its own key and falls back to the shot curve', () => {
  const keys = {12: shifted(12, 96), 8: shifted(8, 64), 4: shifted(4, 32), 0: base[0]};
  const segments = {0: 'ease-in', 8: 'ease-out'};
  const path = bake(base, {keys, segments});
  for (const [f, key] of Object.entries(keys)) assert.deepEqual(path[f], key);
  assert.deepEqual(path[1], shifted(1, 2));
  assert.deepEqual(path[5], shifted(5, 37));
  assert.deepEqual(path[9], shifted(9, 78));
  assert.deepEqual(bake(base, {keys, ease: 'linear', segments})[5], shifted(5, 40));
});

test('unknown timing and segments without two bounding keys are rejected', () => {
  const keys = {0: base[0], 4: base[4]};
  for (const ease of ['bogus', 'constructor', '__proto__', null, 0, ['linear']]) {
    assert.throws(() => curve(ease, .5));
    assert.throws(() => bake(base, {keys: {}, ease}));
    assert.throws(() => bake(base, {keys, segments: {0: ease}}));
  }
  for (const segments of [null, [], true, 'linear', {1: 'linear'}, {4: 'linear'}, {'00': 'linear'}])
    assert.throws(() => bake(base, {keys, segments}));
  assert.throws(() => bake(base, {keys: {}, segments: {0: 'smooth'}}));
  assert.throws(() => bake(base, {keys, segment: {0: 'smooth'}}));
});

test('guard all components and reject degenerate aims', () => {
  assert.ok(valid([0, 0, 0, 1e-6, 0, 0, 10000, -1e7]));
  for (const value of [null, {}, [], Array(8), base[0].slice(1), [...base[0], 2]])
    assert.equal(valid(value), false);
  for (let i = 0; i < 8; i++)
    for (const value of ['2', null, NaN, Infinity, -Infinity, -1e8, 1e8])
      assert.equal(valid(base[0].with(i, value)), false);
  for (const lens of [-3, 0, 10001]) assert.equal(valid(base[0].with(6, lens)), false);
  for (const target of [[0,0,0], [0,8,0], [1e-7,0,0], [0,1e7,1e-5]])
    assert.equal(valid([0,0,0, ...target, 35, 0]), false);
});

test('an invalid crossing between valid keys can be identified before export', () => {
  const left = [-1,2,0, 0,1,0, 50,0], right = left.with(0, 1);
  const path = bake([left,left,left], {ease: 'linear', keys: {0: left, 2: right}});
  assert.deepEqual(path.map(valid), [true, false, true]);
});

test('malformed keyframe data fails before interpolation', () => {
  for (const id of ['01', '1.5', '-1', '13', '', 'NaN'])
    assert.throws(() => bake(base, {keys: {[id]: base[0]}}), RangeError);
  assert.throws(() => bake(base, {keys: {0: null}}), TypeError);
});
