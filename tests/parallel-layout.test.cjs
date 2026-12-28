const test = require('node:test');
const assert = require('node:assert/strict');
const { branchIndent, spineWidth, parallelRows, blockOutline, joint, slotDistance, strokePad, tabDepth } = require('../.check/test-lib/components/program/geometry');
const { branchCount, programPorts } = require('../.check/test-lib/program/display');

test('parallel branches keep their execution order and occupy the entire row when the screen changes', () => {
  for (const width of [155, 296, 405, 458.5, 510, 611, 619.25, 630, 824]) {
    for (const count of [2, 3, 5, 10, 31, 120]) {
      for (const nestedIndent of [0, 60, 105]) {
        const rows = parallelRows(width, count, 3, nestedIndent);
        assert.deepEqual(rows.flatMap(r => r.columns.map(c => c.index)), Array.from({ length: count }, (_, i) => i));
        assert.ok(rows.every(r => r.columns.length >= 1));
        for (const { columns, joints } of rows) {
          let offset = 0;
          for (const [i, col] of columns.entries()) {
            assert.equal(joints[i], offset + branchIndent(3));
            if (columns.length > 1) assert.ok(col.width >= 198 + nestedIndent);
            offset += col.width;
          }
          assert.equal(offset, width);
        }
      }
    }
  }
  assert.equal(parallelRows(380, 2, 0).length, 2);
  assert.equal(parallelRows(480, 2, 0).length, 1);
  assert.equal(parallelRows(611, 3, 0).length, 1);
  assert.deepEqual(parallelRows(630, 4, 0).map(r => r.columns.length), [2, 2]);
});

// Inlets are drawn left-to-right, outlets in reverse. Inspect both contours
// where a column starts and where it returns to the common stack.
test('every split, intermediate row and join meets the same SVG joint at the matching column offset', () => {
  for (const depth of [0, 5, 10]) {
    for (const width of [337, 526.5, 609, 619.25]) {
      for (const count of [2, 3, 4, 5, 7]) {
        const rows = parallelRows(width, count, depth);
        const headers = rows.map(({ joints }, i) => blockOutline(width, 39, {
          depth, inlet: rows[i - 1]?.joints, outlet: joints,
        }));
        headers.push(blockOutline(width, 44, { depth, inlet: rows.at(-1).joints }));
        assert.ok(headers[0].includes(joint(strokePad)), 'the title and first row share a single parent connector');
        rows.forEach(({ joints }, i) => {
          let prevOut = Infinity, prevIn = -1;
          for (const x of joints) {
            const out = headers[i].indexOf(joint(39 + strokePad, x, true));
            const input = headers[i + 1].indexOf(joint(strokePad, x));
            assert.ok(out >= 0 && out < prevOut);
            assert.ok(input > prevIn);
            prevOut = out;
            prevIn = input;
          }
        });
        assert.ok(headers.at(-1).includes(joint(44 + strokePad, 0, true)));
      }
    }
  }
});

test('compound outlines keep horizontal strokes outside every vertical rail, including wrapped rows', () => {
  for (const depth of [0, 4, 5, 11]) {
    const indent = branchIndent(depth);
    const width = spineWidth(depth);
    assert.ok(width > 2 * strokePad && width + 2 * strokePad <= indent);
    const rows = parallelRows(635.5, 5, depth);
    for (const offsets of [[indent], ...rows.map(r => r.joints)]) {
      const h = 50.25;
      const path = blockOutline(635.5, h, { depth, inlet: offsets, outlet: offsets });
      const spans = [...path.matchAll(/H([\d.]+) V(-?[\d.]+) H([\d.]+) V([\d.]+)/g)]
        .map(m => m.slice(1).map(Number));
      assert.equal(spans.length, 2 * offsets.length);
      offsets.forEach((offset, i) => {
        const left = offset - indent + strokePad;
        const [from, top, to, end] = spans[i];
        const [back, bottom, start, base] = spans.at(-1 - i);
        assert.deepEqual([from, to, end], [left, left + width, strokePad]);
        assert.deepEqual([back, start, base], [left + width, left, h + strokePad]);
        assert.ok(top + strokePad < 0);
        assert.ok(bottom - strokePad > h + 2 * strokePad + tabDepth);
      });
    }
    // Both ends on the outer track must still mate with ordinary commands.
    assert.equal(blockOutline(420, 50, { depth }), blockOutline(420, 50, {}));
  }
});

test('dragging targets the correct column at identical heights and along the full empty area', () => {
  const short = { x: 20, y: 120, width: 245, height: 2 };
  const long = { x: 285, y: 240, width: 245, height: 242 };
  const footer = { x: 0, y: 408, width: 530, height: 40 };
  assert.equal(slotDistance(72, 120, short), 0);
  assert.ok(slotDistance(72, 120, long) > 0);
  for (const y of [120, 122, 231, 358, 361]) {
    for (const x of [285, 401, 530]) {
      assert.equal(slotDistance(x, y, long), 0);
      assert.ok(slotDistance(x, y, short) > 0);
      assert.ok(slotDistance(x, y, footer) > 0);
    }
  }
  assert.ok(slotDistance(294, 402, footer) < slotDistance(294, 402, long));
});

test('Russian branch counts and unique ports include nested sequences in their original order', () => {
  assert.deepEqual([2, 5, 11, 14, 21, 22, 111].map(branchCount), [
    '2 ветки', '5 веток', '11 веток', '14 веток', '21 ветка', '22 ветки', '111 веток',
  ]);
  const devices = new Map([['a', { port: 'M1' }], ['b', { port: 'S1' }], ['c', { port: 'B1' }]]);
  const blocks = [{ op: 'parallel', branches: [[{ op: 'dc', deviceId: 'a' }], [
    { op: 'if', deviceId: 'b', body: [{ op: 'bldc', deviceId: 'c' }], otherwise: [] },
  ]] }, { op: 'stop', deviceId: 'a' }];
  assert.equal(programPorts(blocks, devices), 'M1 · S1 · B1');
  assert.equal(programPorts([{ op: 'wait', seconds: 1 }], devices), '');
});
