import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

// Load the browser module as ESM even on Node versions that treat .js as CommonJS.
const source = await readFile(new URL('../camera/layout.js', import.meta.url));
const {defaultLayout, movePanel, arrange} = await import('data:text/javascript;base64,' + source.toString('base64'));

const ids = ['inspector', 'pathPanel', 'picture', 'rail', 'transport'];
const width = 2000, height = 1300;
const initial = defaultLayout(width, height);
const leaves = node => typeof node === 'string' ? [node] : [...leaves(node.a), ...leaves(node.b)];

function check(tree) {
  assert.deepEqual(leaves(tree).sort(), ids);
  const {panels, dividers} = arrange(tree, width, height);
  assert.equal(dividers.length, 4);
  assert.deepEqual(Object.keys(panels).sort(), ids);
  for (const [i, id] of ids.entries()) {
    const {x, y, w, h} = panels[id];
    assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= width && y + h <= height, id);
    for (const other of ids.slice(0, i)) {
      const b = panels[other];
      assert.ok(x + w <= b.x || b.x + b.w <= x || y + h <= b.y || b.y + b.h <= y,
        id + ' overlaps ' + other);
    }
  }
  return panels;
}

test('the default layout fits the desktop and flags undersized windows', () => {
  check(initial);
  assert.equal(arrange(initial, 100, height), null);
  assert.equal(arrange(initial, width, 50), null);
});

test('resizing to extreme split ratios preserves usable panels', () => {
  const before = check(initial);
  for (const ratio of [0.00001, 0.99999]) {
    function resize(node) {
      if (typeof node === 'string') return node;
      return {...node, ratio, a: resize(node.a), b: resize(node.b)};
    }
    const panels = check(resize(initial));
    assert.notDeepEqual(panels, before);
    for (const {w, h} of Object.values(panels)) assert.ok(w >= 100 && h >= 50);
  }
});

test('every drop preserves each panel once and leaves the source tree unchanged', () => {
  const original = structuredClone(initial);
  for (const from of ids) for (const to of ids) {
    for (const edge of ['left', 'right', 'top', 'bottom', 'center']) {
      const tree = movePanel(initial, from, to, edge);
      assert.deepEqual(initial, original);
      const panels = check(tree);
      const a = panels[from], b = panels[to];
      if (from === to) assert.deepEqual(tree, original);
      else if (edge === 'center') {
        assert.deepEqual(leaves(tree), leaves(original).map(id => id === from ? to : id === to ? from : id));
      } else if (edge === 'left') assert.ok(a.x + a.w <= b.x);
      else if (edge === 'right') assert.ok(b.x + b.w <= a.x);
      else if (edge === 'top') assert.ok(a.y + a.h <= b.y);
      else assert.ok(b.y + b.h <= a.y);
    }
  }
});
