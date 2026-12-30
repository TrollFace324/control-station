const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../.check/test-lib/model');
const { arrange, resizeEdges, resizePlan, previewMove, dropIndex, dropInsets, dropSide } = require('../.check/test-lib/layout');
const { slotOrder, dockPlan, validPlan, split } = require('../.check/test-lib/tiling');
const { closedEditor, editorReducer } = require('../.check/test-lib/history');
const {
  toolbarLayout, editorSectionLayout, sectionMenuLayout, sectionMenuOffset, sectionPages, sectionPageOffset, wheelSectionOffset,
  inlineDeviceWidth, inlineToolbarWidth,
} = require('../.check/test-lib/toolbar');
const { readWorkspace, exportProfile, readProfile } = require('../.check/test-lib/profile');
const {
  currentSection, defaultWorkspace, selectSection, setArrangement, putModule,
  screenBoard, putSection, removeCard, reorderCards, blankSection, saveMenuSection, removeSection, reorderSections,
} = require('../.check/test-lib/sections');

const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, x + ' ≉ ' + y);
const board = model.defaultBoard();
const wide = (arrangement, modules = board) => arrange(modules, 1162, 683, true, arrangement);
const layoutOf = (panel, orientation = 'landscape') => currentSection(panel).layouts?.[orientation];
const manual = () => {
  const base = wide();
  return resizePlan(base, [base.cuts[0].key], 76, 0);
};

test('the editor picker and two tools fit the toolbar at all widths, including half pixels', () => {
  for (let width = 296; width <= 1750; width += 0.5) {
    const { sectionsWidth } = toolbarLayout(width, 'edit');
    const tools = editorSectionLayout(sectionsWidth);
    const { triggerWidth, profileWidth, moduleWidth, gap } = tools;
    assert.equal(triggerWidth + profileWidth + moduleWidth + 2 * gap, sectionsWidth);
    assert.ok(triggerWidth >= 128 && gap >= 6);
    assert.ok(profileWidth >= 44 && moduleWidth >= 44);
    if (width >= inlineToolbarWidth) assert.ok(triggerWidth >= 200);
  }
});

test('the editor expands module labels before transfer and retains space for the section name', () => {
  const stages = new Set();
  for (let width = 228; width <= 1100; width++) {
    const { triggerWidth, profileWidth, moduleWidth, moduleTitle, fullTitle, profileTitle } = editorSectionLayout(width);
    if (profileTitle) assert.ok(fullTitle && triggerWidth >= 300 && profileWidth >= 146);
    if (fullTitle) assert.ok(moduleTitle && triggerWidth >= 260 && moduleWidth >= 154);
    if (moduleTitle) assert.ok(triggerWidth >= 210 && moduleWidth >= 92);
    if (!moduleTitle) assert.equal(moduleWidth, 44);
    if (!profileTitle) assert.equal(profileWidth, 44);
    stages.add([moduleTitle, fullTitle, profileTitle].map(Number).join(''));
  }
  assert.deepEqual([...stages], ['000', '100', '110', '111']);
});

test('the dropdown fits the safe area with a separate footer and up to five whole rows', () => {
  for (const [width, height] of [[320, 568], [390, 844], [568, 320], [768, 1024], [1024, 768], [1194, 834], [1440, 900]]) {
    const safe = { left: 0, right: 0, top: 24, bottom: 20 };
    const bar = toolbarLayout(width - 32, 'edit');
    const picker = editorSectionLayout(bar.sectionsWidth);
    const anchor = { x: 16 + (bar.inline ? bar.modesWidth + bar.gap : 0), y: safe.top + (bar.inline ? 12 : 56),
      width: picker.triggerWidth, height: 40 };
    for (const count of [1, 2, 4, 5, 6, 32, 500]) {
      const m = sectionMenuLayout(anchor, { width, height }, safe, count);
      assert.ok(m.left >= safe.left + 8 && m.left + m.width <= width - safe.right - 8);
      assert.ok(m.top >= anchor.y + anchor.height && m.rowHeight >= 44 && m.actionHeight >= 44);
      const end = m.top + 14 + m.rows * m.rowHeight + 17 + (m.twoLines ? 6 + 2 * m.actionHeight : m.actionHeight);
      assert.ok(end <= height - safe.bottom - 8);
      assert.ok(m.rows > 0 && m.rows <= 5 && m.rows <= count);
      if (height >= 568) assert.equal(m.rows, Math.min(5, count));
    }
  }
});

test('scrolling to a section moves only as far as necessary and aligns to whole rows', () => {
  for (const count of [1, 5, 6, 13, 30]) {
    const visible = Math.min(count, 5);
    for (let i = 0; i < count; i++) for (let offset = 0; offset < count * 54; offset += 7) {
      const next = sectionMenuOffset(i, count, visible, 54, offset);
      assert.equal(next % 54, 0);
      assert.ok(next >= 0 && next <= (count - visible) * 54);
      assert.ok(next <= i * 54 && next + visible * 54 >= (i + 1) * 54);
      if (i * 54 >= offset && (i + 1) * 54 <= offset + visible * 54) {
        assert.equal(next, Math.min(count - visible, Math.round(offset / 54)) * 54);
      }
    }
  }
});

test('menu actions target the highlighted section without redirecting the active screen on rename', () => {
  const p = defaultWorkspace();
  const target = p.sections[1];
  const renamed = saveMenuSection(p, target.id, { ...target, title: '  Проверка карты  ' });
  assert.equal(renamed.active, p.active);
  assert.deepEqual(screenBoard(renamed), screenBoard(p));
  assert.deepEqual(renamed.sections[1], { ...target, title: 'Проверка карты' });
  assert.equal(saveMenuSection(p, target.id, { ...target, title: ' ПУЛЬТ ' }), p);
  assert.equal(saveMenuSection(p, target.id, { ...target, title: '  ' }), p);
  assert.equal(saveMenuSection(p, target.id, target), p);
  const fresh = { ...blankSection(p), title: 'Датчики' };
  assert.equal(saveMenuSection(p, 'absent', fresh), p);
  const added = saveMenuSection(renamed, target.id, fresh);
  assert.deepEqual(added.sections.map(s => s.id), ['main', 'map', fresh.id, 'video']);
  assert.equal(added.active, fresh.id);
  const moved = reorderSections(added, 1, 3);
  assert.equal(moved.active, fresh.id);
  assert.equal(moved.sections.at(-1).title, 'Проверка карты');
  const removed = removeSection(moved, target.id);
  assert.equal(removed.active, fresh.id);
  assert.deepEqual(removed.modules, p.modules);
  assert.equal(removeSection(removed, fresh.id).active, 'video');
  const only = removeSection(removeSection(removed, fresh.id), 'video');
  assert.equal(removeSection(only, only.active), only);
  assert.deepEqual(readProfile(exportProfile(removed)), removed);
});

test('the toolbar fits between the margins and keeps the selected section reachable', () => {
  for (let width = 296; width <= 1750; width++) {
    for (const mode of ['drive', 'edit', 'devices']) {
      const bar = toolbarLayout(width, mode);
      assert.ok(bar.modesWidth >= 212);
      const history = bar.icon * 2;
      const end = mode === 'drive' ? bar.stopWidth : mode === 'devices' ? 0 : bar.saveWidth + bar.cancelWidth + bar.toolGap
        + (bar.splitHistory ? 0 : history + bar.toolGap);
      const start = bar.modesWidth + (end ? bar.gap + end : 0);
      const inline = bar.inline && mode !== 'devices';
      assert.ok(start + (inline ? bar.gap + bar.sectionsWidth : 0) <= width);
      if (mode === 'devices') {
        assert.ok(bar.modesWidth >= 240);
        assert.equal(bar.saveWidth, 0);
        assert.equal(bar.cancelWidth, 0);
        assert.equal(bar.splitHistory, false);
        assert.equal(bar.sectionsWidth, 0);
        continue;
      }
      if (!inline) assert.equal(bar.sectionsWidth + (bar.splitHistory ? history + bar.gap : 0), width);
      assert.ok(bar.sectionsWidth >= 228);
    }
  }
});

test('the device heading and add button fit next to the mode switch on tablets', () => {
  for (let width = inlineDeviceWidth; width <= 1750; width++) {
    const bar = toolbarLayout(width, 'devices');
    const room = width - bar.modesWidth - bar.gap;
    // Include the gap between the heading and either «Добавить» or «Подключить устройство».
    const needed = width < inlineToolbarWidth ? 156 + 8 + 111 : 185 + 8 + 229;
    assert.ok(room >= needed, 'device header at ' + width);
  }
});

test('the section picker leaves tablet toolbar actions on one line in both orientations', () => {
  for (const width of [720, 736, 788, 992, 1162, 1232, 1318]) {
    const bar = toolbarLayout(width, 'edit');
    assert.ok(bar.inline && !bar.splitHistory);
    const picker = editorSectionLayout(bar.sectionsWidth);
    assert.ok(picker.triggerWidth >= 200);
    if (width >= 788) assert.ok(picker.moduleTitle);
    if (width >= 1162) assert.ok(picker.fullTitle);
    if (width >= 1318) assert.ok(picker.profileTitle);
  }
});

test('drive mode can still show short tabs in a single row on tablets', () => {
  for (const [width, count] of [[720, 3], [736, 3], [788, 4], [992, 4], [1162, 5], [1232, 5], [1318, 5]]) {
    const bar = toolbarLayout(width, 'drive');
    const slots = sectionPages(bar.sectionsWidth, Array(count).fill(82));
    assert.ok(slots.every(slot => slot.page === 0));
  }
});

test('drive mode keeps measured tab titles whole on every page, including fractional widths', () => {
  assert.deepEqual(sectionPages(682, [306.7]), [{ page: 0, width: 308 }]);
  assert.deepEqual(sectionPages(682, [87, 82, 98]).map(s => s.width), [89, 84, 99]);
  assert.deepEqual(sectionPages(384, [306.7, 318]), [{ page: 0, width: 384 }, { page: 1, width: 384 }]);
  const pair = sectionPages(436, [306.7, 318]);
  assert.equal(pair[1].page, 0);
  assert.equal(pair[0].width + pair[1].width, 436);
  assert.equal(sectionPages(296, [68, 238])[1].page, 0);
  assert.deepEqual(sectionPages(399.5, [200, 99, 99]).map(s => s.width), [198.5, 101, 100]);
  const fractional = sectionPages(467 + 5 / 6, [451, 171.25]);
  assert.ok(fractional[1].width >= 164);
  close(fractional[0].width + fractional[1].width, 467 + 5 / 6);
  const tabs = [84.3, 300.4, 97.4, 118.75, 384, 202.2, 68, 210, 448.3, 70];
  for (let viewport = 296; viewport <= 1212; viewport += 0.5) {
    const pages = sectionPages(viewport, tabs);
    let used = 0;
    for (const [i, slot] of pages.entries()) {
      if (i && slot.page !== pages[i - 1].page) {
        assert.equal(slot.page, pages[i - 1].page + 1);
        assert.equal(used, viewport);
        used = 0;
      }
      assert.ok(slot.width >= Math.min(viewport, tabs[i], Math.max(164, tabs[i] * 2 / 3)));
      used += slot.width;
      assert.ok(used <= viewport);
    }
    assert.equal(used, viewport);
  }
});

test('drive mode settles a swipe on a whole page and ignores short drags', () => {
  assert.equal(sectionPageOffset(400, 390, 390, 3), 390);
  assert.equal(sectionPageOffset(340, 390, 390, 3), 0);
  assert.equal(sectionPageOffset(440, 390, 390, 3), 780);
  assert.equal(sectionPageOffset(810, 0, 390, 3), 780);
  assert.equal(sectionPageOffset(1280, 1170, 390, 3), 1170);
  assert.equal(sectionPageOffset(-45, 0, 390, 3), 0);
});

test('section wheel accumulates ticks, reverses immediately and stops at both ends', () => {
  assert.equal(wheelSectionOffset(50, 90, 30, 200), 120);
  assert.equal(wheelSectionOffset(50, 90, -15, 200), 35);
  assert.equal(wheelSectionOffset(90, 50, -30, 200), 20);
  assert.equal(wheelSectionOffset(90, 50, 0.5, 200), 90.5);
  assert.equal(wheelSectionOffset(90, 50, -200, 200), 0);
  assert.equal(wheelSectionOffset(90, 120, 200, 200), 200);
  assert.equal(wheelSectionOffset(0, 0, 50, 0), 0);
});

function tiled(layout, width, count) {
  const { boxes, cuts, height, scales, gap, root } = layout;
  assert.equal(boxes.length, count);
  assert.equal(cuts.length, count - 1);
  assert.ok(validPlan(root, count));
  let covered = 0;
  boxes.forEach((box, i) => {
    const { x, y, width: w, height: h } = box;
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0);
    assert.ok(x + w <= width + 1e-5 && y + h <= height + 1e-5);
    assert.ok(scales[i] > 0 && scales[i] <= 1);
    covered += w * h;
    for (const other of boxes.slice(i + 1)) {
      assert.ok(x + w <= other.x || other.x + other.width <= x || y + h <= other.y || other.y + other.height <= y);
    }
  });
  for (const cut of cuts) covered += gap * (cut.end - cut.start);
  close(covered, width * height);
}

test('automatic packing fills every pixel, keeps the feed with its readout and gives an explicit full width its own row', () => {
  const initial = wide();
  const [field, camera, info, dc, bldc, sensor] = initial.boxes;
  close(camera.x, info.x); close(camera.width, info.width);
  close(field.height, camera.height + initial.gap + info.height);
  close(dc.y, bldc.y); close(bldc.y, sensor.y);
  const expanded = wide(undefined, board.map((m, i) => i ? m : { ...m, span: 12 }));
  close(expanded.boxes[0].width, 1162);
  for (const [w, h] of [[1162, 683], [788, 1045], [587, 656], [368, 565], [1480, 320]]) {
    for (const setting of [undefined, { mode: 'grid' }, ...board.map((_, primary) => ({ mode: 'focus', primary }))]) {
      const layout = arrange(board, w, h, false, setting);
      tiled(layout, w, board.length);
      assert.deepEqual(layout.boxes, arrange(board, w, h, true, setting).boxes);
    }
  }
});

test('moving an edge or a corner preserves the opposite edges, the other row and the original plan', () => {
  const base = wide();
  const before = JSON.stringify(base);
  const x = base.cuts.find(c => c.axis === 'x' && c.start === 0);
  const y = base.cuts.find(c => c.axis === 'y' && c.start === 0);
  const resized = wide(resizePlan(base, [x.key], 89, -35));
  close(resized.boxes[0].width, base.boxes[0].width + 89);
  close(resized.boxes[1].width, base.boxes[1].width - 89);
  close(resized.boxes[2].x, base.boxes[2].x + 89);
  close(resized.boxes[3].x, base.boxes[3].x);
  close(resized.boxes[4].width, base.boxes[4].width);
  const corner = wide(resizePlan(base, [x.key, y.key], 88, 42));
  close(corner.boxes[0].width, base.boxes[0].width + 88);
  close(corner.boxes[0].height, base.boxes[0].height + 42);
  close(corner.boxes[3].height, base.boxes[3].height - 42);
  tiled(corner, 1162, board.length);
  assert.equal(resizePlan(base, [x.key], 0, 20), undefined);
  assert.equal(resizePlan(base, [x.key], NaN, 0), undefined);
  assert.equal(resizePlan(base, ['unknown'], 42, 42), undefined);
  const snapped = wide(resizePlan(resized, [x.key], -85, 0));
  close(snapped.boxes[0].width, base.boxes[0].width);
  const precise = wide(resizePlan(resized, [x.key], -85, 0, false));
  close(precise.boxes[0].width, base.boxes[0].width + 4);
  assert.equal(JSON.stringify(base), before);
});

function sameBox(a, b) {
  for (const key of ['x', 'y', 'width', 'height']) close(a[key], b[key]);
}

test('a shared column divider has independent grips for the motor row and the three cards above', () => {
  const cards = [board[1], model.makeModule('program'), board[5], board[3], board[4]];
  const root = split('x', [
    split('y', [split('x', [0, 1], [.54, .46]), 3], [.52, .48]),
    split('y', [2, 4], [.52, .48]),
  ], [.57, .43]);
  const base = wide({ mode: 'manual', root }, cards);
  const original = JSON.stringify(base);
  const pieces = resizeEdges(base, cards, 1162).filter(e => e.basis);
  assert.equal(pieces.length, 2);
  const [upper, lower] = pieces;
  assert.equal(lower.cut.axis, 'x');
  close(upper.cut.position, lower.cut.position);
  close(upper.cut.end, base.boxes[0].height);
  close(lower.cut.start, base.boxes[3].y);
  close(lower.cut.end, base.height);
  for (const delta of [-125, 1, 149, 100000]) {
    const plan = resizePlan(lower.basis, [lower.cut.key], delta, 30, false);
    const next = arrange(cards, 1162, 683, false, plan);
    tiled(next, 1162, cards.length);
    for (const i of [0, 1, 2]) sameBox(next.boxes[i], base.boxes[i]);
    const shift = Math.min(delta, lower.cut.max);
    close(next.boxes[3].width, base.boxes[3].width + shift);
    close(next.boxes[4].width, base.boxes[4].width - shift);
    close(next.boxes[3].height, base.boxes[3].height);
    tiled(arrange(cards, 503, 620, true, plan), 503, cards.length);
  }
  const top = wide(resizePlan(upper.basis, [upper.cut.key], 74, 0, false), cards);
  for (const i of [0, 3, 4]) sameBox(top.boxes[i], base.boxes[i]);
  close(top.boxes[1].width, base.boxes[1].width + 74);
  close(top.boxes[2].width, base.boxes[2].width - 74);
  const corner = wide(resizePlan(base, ['/0', '/0/0', '/1/0'], 41, 28, false), cards);
  for (const i of [2, 4]) close(corner.boxes[i].x, base.boxes[i].x + 41);
  for (const i of [3, 4]) close(corner.boxes[i].y, base.boxes[i].y + 28);
  assert.equal(JSON.stringify(base), original);
});

test('only common row boundaries split a divider, leaving tall and staggered neighbours intact', () => {
  const cards = board.slice(0, 4);
  const edges = root => resizeEdges(wide({ mode: 'manual', root }, cards), cards, 1162);
  const staggered = dy => split('x', [split('y', [0, 2]), split('y', [1, 3], [333.5 + dy, 333.5 - dy])]);
  assert.equal(edges(staggered(2)).filter(e => e.basis).length, 2);
  assert.equal(edges(staggered(15)).filter(e => e.basis).length, 0);
  assert.equal(edges(split('x', [0, split('y', [1, 2, 3])])).length, 3);
  const root = split('x', [0, split('y', [1, 2, 3]), split('y', [4, 5], [2 * 217 + 16, 217])]);
  const base = wide({ mode: 'manual', root });
  const parts = resizeEdges(base, board, 1162).filter(e => e.basis);
  assert.equal(parts.length, 2);
  const lower = parts[1];
  const next = wide(resizePlan(lower.basis, [lower.cut.key], -72, 0, false));
  for (const i of [0, 1, 2, 4]) sameBox(next.boxes[i], base.boxes[i]);
  close(next.boxes[3].width, base.boxes[3].width - 72);
  close(next.boxes[5].width, base.boxes[5].width + 72);
  tiled(next, 1162, board.length);
});

test('a nested divider stays attached to the same slot through successive keyboard steps', () => {
  const root = split('x', [split('x', [0, split('y', [1, 4])]), split('y', [split('x', [2, 3]), 5])]);
  const base = wide({ mode: 'manual', root });
  let live = base;
  for (const step of [12, 12, 1]) {
    const edges = resizeEdges(live, board, 1162);
    assert.equal(new Set(edges.map(e => e.cut.axis + e.cut.slot)).size, edges.length);
    const lower = edges.find(e => e.cut.axis === 'x' && e.cut.slot === 5);
    assert.ok(lower.cut.start > 0);
    live = wide(resizePlan(lower.basis ?? live, [lower.cut.key], step, 0, false));
    for (const i of [0, 1, 2, 3]) sameBox(live.boxes[i], base.boxes[i]);
  }
  close(live.boxes[4].width, base.boxes[4].width + 25);
  close(live.boxes[5].width, base.boxes[5].width - 25);
  tiled(live, 1162, board.length);
});

test('after rejoining aligned rows, column heights can still be edited separately and saved', () => {
  const root = split('y', [split('x', [0, 1, 2]), split('x', [3, 4, 5])]);
  const base = wide({ mode: 'manual', root });
  const pieces = resizeEdges(base, board, 1162).filter(e => e.basis);
  assert.equal(pieces.length, 3);
  const middle = pieces[1];
  assert.equal(middle.cut.axis, 'y');
  const plan = resizePlan(middle.basis, [middle.cut.key], 1, 36, false);
  const saved = readProfile(exportProfile(setArrangement(defaultWorkspace(), 'landscape', plan)));
  const next = wide(layoutOf(saved));
  for (const i of [0, 2, 3, 5]) sameBox(next.boxes[i], base.boxes[i]);
  close(next.boxes[1].height, base.boxes[1].height + 36);
  close(next.boxes[4].height, base.boxes[4].height - 36);
  tiled(next, 1162, board.length);
  const snapped = wide(resizePlan(next, [middle.cut.key], 0, -32));
  base.boxes.forEach((box, i) => sameBox(snapped.boxes[i], box));
  assert.equal(resizeEdges(snapped, board, 1162).filter(e => e.cut.axis === 'x').length, 4);
});

test('regrouping dense rows preserves the original gutter and unaffected card sizes', () => {
  const cards = [board[2], { ...board[5], meters: Array(7).fill(board[5].meters[0]) },
    { ...board[3], motors: Array(4).fill(board[3].motors[0]) }, board[1]];
  const root = split('x', [split('y', [0, 2]), split('y', [1, 3])]);
  const base = arrange(cards, 920, 500, true, { mode: 'manual', root });
  const lower = resizeEdges(base, cards, 920).find(e => e.basis && e.cut.start > 0);
  const plan = resizePlan(lower.basis, [lower.cut.key], -60, 0);
  const panel = defaultWorkspace();
  const section = currentSection(panel);
  const four = putSection(panel, { ...section, cards: [2, 5, 3, 1].map(i => section.cards[i]) });
  const saved = setArrangement(four, 'landscape', plan);
  assert.deepEqual(layoutOf(readProfile(exportProfile(saved))), plan);
  const next = arrange(cards, 920, 500, false, plan);
  close(next.gap, base.gap);
  for (const i of [0, 1]) sameBox(next.boxes[i], base.boxes[i]);
  close(next.boxes[2].width, base.boxes[2].width - 60);
  for (const [w, h] of [[920, 500], [440, 240], [768, 940], [1220, 600]]) {
    tiled(arrange(cards, w, h, false, plan), w, cards.length);
  }
});

test('extreme divider changes and subsequent window sizes keep every tile within the screen', () => {
  for (const [w, h] of [[1060, 560], [587, 656], [344, 280], [1430, 980]]) {
    for (const settings of [undefined, { mode: 'grid' }, { mode: 'focus', primary: 4 }]) {
      const start = arrange(board, w, h, true, settings);
      for (const cut of start.cuts) for (const d of [-100000, 100000]) {
        const updated = resizePlan(start, [cut.key], d, d);
        if (!updated) continue;
        const live = arrange(board, w, h, true, updated);
        tiled(live, w, board.length);
        const actual = live.cuts.find(c => c.key === cut.key);
        assert.ok(actual.position >= cut.position + cut.min - 0.0001 && actual.position <= cut.position + cut.max + 0.0001);
        tiled(arrange(board, 503, 620, false, updated), 503, board.length);
      }
    }
  }
});

test('edge targets split the chosen neighbour on the indicated side and preserve the other cards', () => {
  const base = wide();
  const field = base.boxes[0];
  const cx = field.width / 2, cy = field.height / 2;
  for (const [side, x, y] of [['left', 15, cy], ['right', field.width - 15, cy], ['top', cx, 15], ['bottom', cx, field.height - 15]]) {
    assert.equal(dropSide(field, x, y), side);
    const layout = wide(dockPlan(base.root, 5, 0, side));
    tiled(layout, 1162, board.length);
    const a = layout.boxes[0], b = layout.boxes[5];
    if (side === 'left' || side === 'right') {
      close(a.y, b.y); close(a.height, b.height);
      assert.equal(a.x > b.x, side === 'left');
    } else {
      close(a.x, b.x); close(a.width, b.width);
      assert.equal(a.y > b.y, side === 'top');
    }
    const order = slotOrder(layout.root);
    assert.equal(Math.abs(order.indexOf(5) - order.indexOf(0)), 1);
  }
  for (const [x, y] of [[cx, cy], [-1, cy], [7, 7]]) assert.equal(dropSide(field, x, y), undefined);
  assert.equal(dockPlan(base.root, 2, 2, 'left'), undefined);
});

test('dragging well away from each arrow selects a full edge while leaving space for a centre swap', () => {
  const box = { x: 45, y: 120, width: 800, height: 600 };
  const over = (x, y) => dropSide(box, box.x + x, box.y + y);
  for (const y of [86, 150, 300, 450, 514]) {
    assert.equal(over(80, y), 'left');
    assert.equal(over(720, y), 'right');
  }
  for (const x of [115, 190, 400, 610, 685]) {
    assert.equal(over(x, 75), 'top');
    assert.equal(over(x, 525), 'bottom');
  }
  assert.equal(over(400, 300), undefined);
  assert.equal(over(205, 155), undefined);
  assert.equal(over(11, 40), 'left');
  assert.equal(over(40, 11), 'top');
  assert.equal(over(762, 589), 'bottom');
  assert.equal(over(789, 562), 'right');
});

test('the arrow areas adapt to short, narrow and large modules without consuming the centre', () => {
  for (const [width, height] of [[565, 90], [90, 565], [142, 135], [380, 286], [900, 680], [38, 42]]) {
    const box = { x: 0, y: 0, width, height };
    const { x, y } = dropInsets(box);
    assert.ok(x >= Math.min(width / 3, 44) && x <= width / 3);
    assert.ok(y >= Math.min(height / 3, 44) && y <= height / 3);
    for (const t of [0.2, 0.5, 0.8]) {
      assert.equal(dropSide(box, x * 0.5, height * t), 'left');
      assert.equal(dropSide(box, width - x * 0.5, height * t), 'right');
      assert.equal(dropSide(box, width * t, y * 0.5), 'top');
      assert.equal(dropSide(box, width * t, height - y * 0.5), 'bottom');
    }
    for (const side of ['left', 'right', 'top', 'bottom']) {
      assert.equal(dropSide(box, width / 2, height / 2, side), undefined);
    }
  }
});

test('unsteady fingers keep the visible choice near seams, with a way back to the centre or outside', () => {
  const base = wide();
  const box = base.boxes[0];
  const { x, y } = dropInsets(box);
  const middle = box.height / 2;
  assert.equal(dropSide(box, x + 5, middle), undefined);
  assert.equal(dropSide(box, x + 5, middle, 'left'), 'left');
  assert.equal(dropSide(box, x + 20, middle, 'left'), undefined);
  assert.equal(dropSide(box, x / 2 + 2, y / 2, 'left'), 'left');
  assert.equal(dropSide(box, x / 2 + 20, y / 2, 'left'), 'top');
  const between = box.width + base.gap / 2;
  assert.equal(dropIndex(base, 1162, between, middle, 0), 0);
  assert.equal(dropSide(box, between, middle, 'right'), 'right');
  assert.equal(dropIndex(base, 1162, -2, middle, 0), -1);
  assert.equal(dropSide(box, Infinity, middle, 'left'), undefined);
  assert.equal(dropSide(box, x, NaN, 'top'), undefined);
});

test('manual sizes stay with slots during swaps and previews match the final result', () => {
  const panel = setArrangement(defaultWorkspace(), 'landscape', manual());
  const base = wide(layoutOf(panel));
  const preview = previewMove(board, base, 1162, 0, 5);
  const next = reorderCards(panel, 0, 5, 'landscape');
  const moved = screenBoard(next);
  const actual = wide(layoutOf(next), moved);
  assert.deepEqual(moved.map(m => m.id), ['sensors', 'camera', 'cameraInfo', 'dc', 'bldc', 'field']);
  for (const [i, module] of moved.entries()) {
    const orig = board.findIndex(m => m.id === module.id);
    assert.deepEqual(preview.boxes[orig], actual.boxes[i]);
    assert.equal(preview.scales[orig], actual.scales[i]);
  }
});

test('each section and orientation remembers its own layout through export and edits', () => {
  let panel = setArrangement(defaultWorkspace(), 'landscape', manual());
  panel = setArrangement(panel, 'portrait', { mode: 'focus', primary: 4 });
  const layouts = currentSection(panel).layouts;
  panel = setArrangement(selectSection(panel, 'video'), 'landscape', { mode: 'grid' });
  assert.equal(layoutOf(panel).mode, 'grid');
  panel = selectSection(readProfile(exportProfile(panel)), 'main');
  assert.deepEqual(currentSection(panel).layouts, layouts);
  const edit = { ...screenBoard(panel)[0], title: 'Поле № 1' };
  const changed = putModule(panel, edit, panel.active, 'landscape');
  assert.deepEqual(currentSection(changed).layouts, layouts);
  const reset = putModule(changed, { ...edit, span: 8 }, changed.active, 'landscape');
  assert.equal(layoutOf(reset), undefined);
  assert.equal(layoutOf(reset, 'portrait').primary, 4);
  const cleared = setArrangement(reset, 'portrait');
  assert.equal(currentSection(cleared).layouts, undefined);
  assert.deepEqual(layoutOf(selectSection(cleared, 'video')), { mode: 'grid' });
});

test('new cards split a slot, deleted ones collapse and moving cards keeps both sections valid', () => {
  let panel = setArrangement(defaultWorkspace(), 'landscape', manual());
  panel = setArrangement(panel, 'portrait', { mode: 'focus', primary: 4 });
  const m = model.makeModule('sensors', panel.modules);
  panel = putModule(panel, m);
  assert.equal(layoutOf(panel).mode, 'manual');
  assert.equal(layoutOf(panel, 'portrait').primary, 4);
  tiled(wide(layoutOf(panel), screenBoard(panel)), 1162, 7);
  panel = removeCard(panel, 'dc');
  assert.equal(layoutOf(panel, 'portrait').primary, 3);
  assert.equal(readWorkspace(panel).sections[0].cards.length, 6);
  panel = putModule(panel, m, 'video');
  assert.equal(screenBoard(panel).length, 3);
  panel = selectSection(readProfile(exportProfile(panel)), 'main');
  tiled(wide(layoutOf(panel), screenBoard(panel)), 1162, 5);
  panel = removeCard(panel, 'bldc');
  assert.equal(layoutOf(panel, 'portrait'), undefined);
  const section = currentSection(panel);
  const single = putSection(panel, { ...section, cards: section.cards.slice(0, 1) });
  assert.equal(currentSection(single).layouts, undefined);
  assert.equal(readWorkspace(single).sections[0].cards.length, 1);
});

test('invalid saved arrangements are rejected without accepting duplicate, missing or deeply nested slots', () => {
  const invalid = [
    { mode: 'other' }, { mode: 'focus', primary: board.length }, { mode: 'focus', primary: -1 },
    ...[0, split('x', [0, 0]), split('x', [0, 2]), { axis: 'x', weights: [1, 0], parts: [0, 1] },
      { axis: 'y', weights: [NaN, 0.5], parts: [0, 1] }, { axis: 'z', weights: [0.5, 0.5], parts: [0, 1] },
      { axis: 'x', weights: [0.2, 0.2], parts: [0, 1] }, { axis: 'x', parts: [] },
    ].map(root => ({ mode: 'manual', root })),
  ];
  for (const value of invalid) assert.throws(() => readWorkspace(setArrangement(defaultWorkspace(), 'portrait', value)));
  let deep = 0;
  for (let i = 1; i < 80; i++) deep = split('x', [deep, i]);
  assert.equal(validPlan(deep), false);
  assert.deepEqual(readWorkspace(defaultWorkspace()), defaultWorkspace());
});

test('a gesture is one undo step, tab changes do not consume history and an edit clears redo', () => {
  const start = defaultWorkspace();
  const next = setArrangement(start, 'landscape', manual());
  let state = editorReducer(closedEditor, { type: 'start', panel: start });
  state = editorReducer(state, { type: 'change', panel: next });
  state = editorReducer(state, { type: 'select', panel: selectSection(next, 'map') });
  assert.equal(state.past.length, 1);
  state = editorReducer(state, { type: 'undo' });
  assert.equal(state.draft, start);
  state = editorReducer(state, { type: 'redo' });
  assert.equal(state.draft, next);
  state = editorReducer(state, { type: 'undo' });
  state = editorReducer(state, { type: 'change', panel: reorderCards(start, 0, 1) });
  assert.equal(state.future.length, 0);
  assert.equal(editorReducer(state, { type: 'close' }), closedEditor);
});
