const test = require('node:test');
const assert = require('node:assert/strict');
const { buttonGrid, buttonSize, expandedButtonColumns } = require('../.check/test-lib/buttonLayout');
const { arrange } = require('../.check/test-lib/layout');
const { makeModule } = require('../.check/test-lib/model');

// ModuleGrid passes the unscaled bounds to CommandPanel. Even a partially
// filled last row must fit with the header and all the gutters in place.
function checkFit(count, width, height, scale) {
  const { columns } = buttonGrid(count, width / scale, height / scale);
  const rows = Math.ceil(count / columns);
  assert.ok(columns > 0 && columns <= count);
  assert.ok(scale > 0 && scale <= 1);
  assert.ok(width / scale >= Math.max(256, 26 + 116 * columns + 8 * (columns - 1)) - 1e-6);
  assert.ok(height / scale >= 71 + 48 * rows + 8 * (rows - 1) - 1e-6);
}

test('button panels reflow before shrinking their tap targets', () => {
  assert.deepEqual(buttonGrid(1, 256, 119), { columns: 1, scale: 1 });
  assert.deepEqual(buttonGrid(6, 256, 420), { columns: 1, scale: 1 });
  assert.deepEqual(buttonGrid(6, 266, 231), { columns: 2, scale: 1 });
  assert.deepEqual(buttonGrid(6, 762, 119), { columns: 6, scale: 1 });
  for (const count of [1, 2, 5, 7, 17, 63, 512, 10001]) {
    for (const [width, height] of [[85, 32], [270.5, 380], [600, 145], [950, 620], [768, 1024]]) {
      const { scale } = buttonGrid(count, width, height);
      checkFit(count, width, height, scale);
      let best = 0;
      for (let columns = 1; columns <= count; columns++) {
        const size = buttonSize(count, columns);
        best = Math.max(best, Math.min(1, width / size.width, height / size.height));
      }
      assert.equal(scale, best);
    }
  }
});

test('expanded dialogs keep readable, balanced columns without shrinking with the number of rows', () => {
  const compact = 630 - 46, wide = 900 - 46;
  assert.equal(expandedButtonColumns(1, compact), 1);
  assert.equal(expandedButtonColumns(4, compact), 2);
  assert.equal(expandedButtonColumns(6, compact), 3);
  assert.equal(expandedButtonColumns(7, wide), 4);
  assert.equal(expandedButtonColumns(9, wide), 3);
  assert.equal(expandedButtonColumns(100, wide), 4);
  assert.equal(expandedButtonColumns(100, 320), 1);
});

test('button cards fit the same dashboard slots in editing and control modes', () => {
  const board = [makeModule('dc'), makeModule('sensors')];
  for (const count of [1, 7, 75]) {
    const buttons = Array.from({ length: count }, (_, i) => ({ id: 'key-' + count + '-' + i, title: 'Пуск ' + i }));
    board.push({ ...makeModule('buttons', board), buttons });
  }
  for (const [w, h] of [[1024, 645], [768, 984], [560, 330]]) {
    const { boxes, scales } = arrange(board, w, h, false);
    const preview = arrange(board, w, h, true);
    assert.deepEqual(preview.boxes, boxes);
    assert.deepEqual(preview.scales, scales);
    board.forEach((card, i) => {
      if (card.kind !== 'buttons') return;
      const box = boxes[i];
      checkFit(card.buttons.length, box.width, box.height, scales[i]);
    });
  }
});
