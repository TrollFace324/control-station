const test = require('node:test');
const assert = require('node:assert/strict');
const { arrange } = require('../.check/test-lib/layout');
const { cardSize } = require('../.check/test-lib/planning');
const { defaultBoard, motorsPerGroup } = require('../.check/test-lib/model');
const { motorCounts, motorGrid, motorPadding, sliderValue, thumbInset } = require('../.check/test-lib/motorLayout');

function group(kind, vertical, horizontal) {
  const m = defaultBoard().find(m => m.kind === kind);
  const motors = Array.from({ length: vertical + horizontal }, (_, i) => ({
    ...m.motors[0], port: (kind === 'dc' ? 'M' : 'B') + (i + 1), vertical: i >= horizontal,
  }));
  return { ...m, motors };
}

test('the vertical track increases upwards and uses the same range, stops and centre as the horizontal one', () => {
  for (const [min, max] of [[-100, 100], [0, 6000], [0, 200000], [10, 170]]) {
    for (const span of [103, 166.75, 265, 490.25]) {
      const length = span + 2 * thumbInset;
      const vertical = p => sliderValue(p, length, min, max, true);
      assert.equal(vertical(-100), max);
      assert.equal(vertical(thumbInset), max);
      assert.equal(vertical(length / 2), (min + max) / 2);
      assert.equal(vertical(length - thumbInset), min);
      assert.equal(vertical(length + 100), min);
      for (let i = 0; i <= 8; i++) {
        const pos = span * i / 8 + thumbInset;
        assert.equal(vertical(pos), sliderValue(length - pos, length, min, max, false));
      }
      if (min < 0) {
        assert.equal(vertical(length / 2 - span / 100), 0);
        assert.equal(vertical(length / 2 + span / 100), 0);
      }
    }
  }
});

test('legacy horizontal modules retain their original sizes and scale', () => {
  for (let i = 1; i <= motorsPerGroup; i++) {
    const m = group('dc', 0, i);
    const size = cardSize(m);
    assert.deepEqual([size.width, size.height, size.rows, size.controls], [286, 66 + 79 * i, i + 1, undefined]);
    assert.equal(arrange([m], 300, 240, false).scales[0], Math.min(1, 240 / size.height));
  }
});

test('servo angles cover both configured endpoints and small angles without the motor neutral zone', () => {
  for (const [min, max] of [[0, 360], [0, 180], [20, 160], [90, 330], [174, 175]]) {
    const length = max - min + 2 * thumbInset;
    for (let angle = min; angle <= max; angle++) {
      const offset = thumbInset + angle - min;
      assert.equal(sliderValue(offset, length, min, max, false, false), angle);
      assert.equal(sliderValue(length - offset, length, min, max, true, false), angle);
    }
    assert.equal(sliderValue(length + 300, length, min, max, true, false), min);
    assert.equal(sliderValue(-300, length, min, max, true, false), max);
  }
  assert.equal(sliderValue(thumbInset + 1, 200, 0, 6000, false, true), 0);
});

test('servo grids keep space for the dial, actual angle, target and speed without changing older cards', () => {
  for (const count of [1, 2, 3, 5, 8, 12, 21]) {
    const ids = Array.from({ length: count }, (_, i) => 's' + i);
    const group = { kind: 'servo', title: 'Поворот', id: 'axes', span: 4, size: 'normal', deviceIds: ids };
    const original = cardSize(group);
    assert.deepEqual([original.width, original.height, original.rows, original.controls],
      [310, 65 + count * 96, count + 1, undefined]);
    for (let n = 1; n <= count; n++) {
      const card = { ...group, verticalIds: ids.slice(-n) };
      const counts = motorCounts(card);
      assert.deepEqual(counts, { vertical: n, horizontal: count - n, servo: true });
      assert.deepEqual(cardSize(card).controls, counts);
      for (const [w, h] of [[147.5, 135], [310, 298], [376, 336], [428.5, 535], [664, 560], [1024, 385], [860, 1140]]) {
        const layout = arrange([card], w, h, false);
        assert.deepEqual(layout, arrange([card], w, h, true));
        const scale = layout.scales[0];
        assert.ok(scale > 0 && scale <= 1);
        const grid = motorGrid(counts, w / scale, h / scale);
        assert.ok(Math.abs(grid.scale - 1) < 1e-6);
        assert.ok(grid.verticalWidth / grid.columns >= 114 - 1e-6);
        assert.ok(grid.verticalHeight / grid.rows >= 232 - 1e-6);
        if (count === 2 && n === 2) assert.equal(grid.columns, 2);
        if (count > n) {
          const freeW = w / scale - 2 * motorPadding - 2 - (grid.side ? grid.verticalWidth + grid.divider : 0);
          const freeH = h / scale - 66 - (grid.side ? 0 : grid.verticalHeight + grid.divider);
          assert.ok(freeW >= 286 - 1e-6 && freeH >= (count - n) * 96 - 1e-6);
        }
      }
    }
  }
});

test('mixed layout places a column next to a row on wide cards and above it on tall cards', () => {
  const counts = { vertical: 1, horizontal: 1 };
  assert.equal(motorGrid(counts, 385, 285).side, true);
  assert.equal(motorGrid(counts, 290, 420).side, false);
  assert.equal(motorGrid({ vertical: 2, horizontal: 0 }, 348, 560).columns, 2);
  assert.equal(motorGrid({ vertical: 4, horizontal: 0 }, 620, 280).columns, 4);
  assert.equal(motorGrid({ vertical: 4, horizontal: 0 }, 290, 520).columns, 2);
});

test('the planner fits every combination of up to eight motors without clipping or changing the saved arrangement', () => {
  for (let vertical = 1; vertical <= motorsPerGroup; vertical++) {
    for (let horizontal = 0; vertical + horizontal <= motorsPerGroup; horizontal++) {
      const m = group('bldc', vertical, horizontal);
      const counts = motorCounts(m);
      assert.deepEqual(counts, { vertical, horizontal });
      const backup = structuredClone(m);
      for (const [w, h] of [[111, 134], [376.5, 285], [225, 654], [664, 560], [1024, 312], [820, 1024], [1355, 642]]) {
        const layout = arrange([m], w, h, false);
        assert.deepEqual(layout, arrange([m], w, h, true));
        const scale = layout.scales[0];
        assert.ok(scale > 0 && scale <= 1);
        const width = w / scale, height = h / scale;
        const grid = motorGrid(counts, width, height);
        assert.ok(Math.abs(grid.scale - 1) < 1e-6);
        const gap = horizontal ? grid.divider : 0;
        assert.equal(grid.rows, Math.ceil(vertical / grid.columns));
        assert.ok(grid.verticalWidth / grid.columns >= 108 - 1e-6);
        assert.ok(grid.verticalHeight / grid.rows >= 174 - 1e-6);
        const inner = width - 2 * motorPadding - 2;
        assert.ok(grid.verticalWidth <= inner + 1e-6 && grid.verticalHeight <= height - 66 + 1e-6);
        if (horizontal) {
          const rowWidth = inner - (grid.side ? grid.verticalWidth + gap : 0);
          const rowHeight = (height - 66 - (grid.side ? 0 : grid.verticalHeight + gap)) / horizontal;
          assert.ok(rowWidth >= 230 - 1e-6 && rowHeight >= 79 - 1e-6, JSON.stringify({ w, h, grid, counts }));
        }
      }
      assert.deepEqual(m, backup);
    }
  }
});
