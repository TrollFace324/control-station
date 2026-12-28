const test = require('node:test');
const assert = require('node:assert/strict');
const { makeModule, programNameIssue } = require('../.check/test-lib/model');
const { arrange } = require('../.check/test-lib/layout');
const { cardSize, programGrid } = require('../.check/test-lib/planning');
const { maxDepth, walk } = require('../.check/test-lib/program/blocks');
const { cloneBlock, devicesForSlot, dropBlock, idSource, listAt, locate, newBlock, rootSlot, slotKey,
  updateBlock } = require('../.check/test-lib/program/editing');
const { asScript, historyStep, newScript, record, removeBlock, startDraft, withSelection } = require('../.check/test-lib/program/scripts');

const wait = (id, seconds = 1) => ({ id, op: 'wait', seconds });
const script = (id, title, blocks = []) => ({ id, title, blocks });
const parallel = (id, ...branches) => ({ id, op: 'parallel', branches });
const slot = (parent, branch, index = 0) => ({ parent, branch, index });
const nested = () => [{
  id: 'loop', op: 'repeat', count: 2, body: [{
    id: 'check', op: 'if', deviceId: 'limit', operator: '≥', value: 10,
    body: [{ id: 'grip', op: 'servo', deviceId: 'servo', angle: 150, speed: 90, wait: true }],
    otherwise: [wait('pause'), { id: 'again', op: 'repeat', count: 3, body: [wait('inside', .25)] }],
  }],
}, wait('end')];

test('new scripts reuse free IDs and avoid existing titles independently of case and spaces', () => {
  const scripts = [script('p1', 'Программа 1'), script('p3', '  ПРОГРАММА 2 '), script('custom', 'Программа 3')];
  const free = newScript(scripts);
  assert.deepEqual(free, script('p2', 'Программа 4'));
  scripts.push(free);
  for (let i = 0; i < 120; i++) {
    const next = newScript(scripts);
    assert.ok(!scripts.some(s => s.id === next.id));
    assert.equal(programNameIssue(scripts, next), undefined);
    assert.deepEqual(next.blocks, []);
    scripts.push(next);
  }
  assert.equal(newScript(scripts.filter(s => s.id !== 'p3')).id, 'p3');
});

test('duplicates keep suffixes unique and within 40 characters without splitting a surrogate pair', () => {
  const original = script('main', 'Я'.repeat(35) + '🤖abc', [wait('w')]);
  assert.equal(original.title.length, 40);
  const scripts = [original, script('existing', '  ' + 'я'.repeat(35) + ' (2)  ')];
  for (let i = 3; i <= 12; i++) {
    const next = newScript(scripts, original);
    assert.ok(next.title.endsWith(' (' + i + ')'));
    assert.ok(next.title.length <= 40);
    assert.doesNotMatch(next.title, /[\uD800-\uDFFF]/u);
    assert.equal(programNameIssue(scripts, next), undefined);
    scripts.push(next);
  }
  const blank = newScript(scripts, script('blank', '   ', [wait('one')]));
  assert.equal(programNameIssue(scripts, blank), undefined);
  assert.equal(blank.blocks.length, 1);
});

test('a duplicate copies the current unsaved tree including both branches, with independent nodes and history', () => {
  const original = script('p1', 'Захват', nested());
  const changed = wait('inside', .75);
  const draft = record(startDraft(original), withSelection(updateBlock(original.blocks, 'inside', changed), changed));
  const active = asScript(draft);
  const duplicate = newScript([active], active);
  const copy = startDraft(duplicate);
  assert.equal(duplicate.title, 'Захват (2)');
  assert.notEqual(duplicate.id, original.id);
  assert.equal(copy.past.length, 0);
  assert.equal(copy.future.length, 0);
  assert.equal(draft.past.length, 1);
  assert.equal(original.blocks[0].body[0].otherwise[1].body[0].seconds, .25);
  const before = [...walk(active.blocks)], after = [...walk(duplicate.blocks)];
  assert.equal(new Set(after.map(b => b.id)).size, before.length);
  // IDs belong to one script. Compare every command and device binding
  // after mapping the copy's local IDs back onto the original tree.
  const normalized = structuredClone(duplicate.blocks);
  for (const [i, step] of [...walk(normalized)].entries()) step.id = before[i].id;
  assert.deepEqual(normalized, active.blocks);
  for (const [i, step] of after.entries()) {
    assert.notEqual(step, before[i]);
    if ('body' in step) assert.notEqual(step.body, before[i].body);
    if ('otherwise' in step) assert.notEqual(step.otherwise, before[i].otherwise);
  }
  duplicate.blocks[0].body[0].body[0].angle = 30;
  duplicate.blocks[0].body[0].otherwise[1].body.pop();
  assert.equal(active.blocks[0].body[0].body[0].angle, 150);
  assert.equal(active.blocks[0].body[0].otherwise[1].body[0].seconds, .75);
});

test('selection targets the current branch, the inside of a new container or the end of the root list', () => {
  const blocks = nested();
  const draft = startDraft(script('s', '  Пуск  ', blocks));
  assert.equal(draft.now.selected, 'loop');
  assert.deepEqual(draft.now.target, rootSlot(1));
  assert.deepEqual(withSelection(blocks).target, rootSlot(2));
  assert.deepEqual(withSelection(blocks, blocks[0].body[0].otherwise[0]).target,
    { parent: 'check', branch: 'otherwise', index: 1 });
  assert.deepEqual(withSelection(blocks, blocks[0].body[0].otherwise[1].body[0]).target,
    { parent: 'again', branch: 'body', index: 1 });
  const empty = { id: 'newLoop', op: 'repeat', count: 2, body: [] };
  assert.deepEqual(withSelection([empty], empty).target, { parent: empty.id, branch: 'body', index: 0 });
  assert.deepEqual(startDraft(newScript([])).now.target, rootSlot(0));
  assert.deepEqual(asScript(draft), script('s', 'Пуск', blocks));
});

test('direct deletion identifies repeated drive commands by block ID even without a device', () => {
  const dc = { id: 'm', op: 'dc', deviceId: 'motor', value: 35, ramp: 0, seconds: 1 };
  const duplicate = { ...dc, id: 'copy' };
  const missing = { ...dc, id: 'missing', deviceId: null };
  const frame = withSelection([dc, duplicate, missing], duplicate);
  const remaining = removeBlock(frame, frame.selected);
  assert.deepEqual(remaining.blocks, [dc, missing]);
  assert.equal(remaining.selected, missing.id);
  assert.deepEqual(removeBlock(remaining, missing.id).blocks, [dc]);
});

test('consecutive deletions restore the original branch, cursor and selection one undo at a time', () => {
  const initial = startDraft(script('s', 'Цикл', nested()));
  const afterChild = record(initial, removeBlock(initial.now, 'grip'));
  assert.equal(afterChild.now.selected, 'check');
  assert.deepEqual(afterChild.now.target, slot('check', 'body'));
  const afterParent = record(afterChild, removeBlock(afterChild.now, afterChild.now.selected));
  assert.deepEqual(afterParent.now.blocks[0].body, []);
  const step = historyStep(afterParent, 'undo');
  assert.deepEqual(step.now, afterChild.now);
  assert.deepEqual(historyStep(step, 'undo').now, initial.now);
  assert.deepEqual(historyStep(step, 'redo').now, afterParent.now);
});

test('removing a command uses its own position and keeps the gap open for a replacement', () => {
  const tree = [wait('start'), parallel('fork', [wait('a'),wait('b'),wait('c')], [wait('other')]), wait('end')];
  const frame = withSelection(tree, tree[0]);
  // The dragged block is not necessarily the highlighted one.
  const middle = removeBlock(frame, 'b');
  assert.equal(middle.selected, 'c');
  assert.deepEqual(middle.target, slot('fork', 0, 1));
  const replaced = dropBlock(middle.blocks, wait('new'), middle.target);
  assert.deepEqual(replaced[1].branches, [[wait('a'),wait('new'),wait('c')], [wait('other')]]);
  assert.equal(middle.blocks[1].branches[1], tree[1].branches[1]);
  const last = removeBlock(middle, 'c');
  assert.equal(last.selected, 'a');
  assert.deepEqual(last.target, slot('fork', 0, 1));
  const empty = removeBlock(last, 'a');
  assert.equal(empty.selected, 'fork');
  assert.deepEqual(empty.target, slot('fork', 0));
  assert.deepEqual(empty.blocks[1].branches, [[], [wait('other')]]);
  assert.equal(removeBlock(empty, 'a'), empty);
  assert.deepEqual(tree[1].branches[0], [wait('a'),wait('b'),wait('c')]);
});

test('removing a whole subtree records one reversible change in the active program', () => {
  const a = startDraft(script('one', 'Тест', [parallel('both', nested(), [wait('r')]),wait('end2')]));
  const b = startDraft(script('two', 'Другая', [wait('both')]));
  for (const id of ['both','loop','check','again','inside','grip']) {
    const after = record(a, removeBlock(a.now, id));
    assert.equal(after.past.length, 1);
    assert.equal(locate(after.now.blocks, id), undefined);
    assert.deepEqual(after.now.target, locate(a.now.blocks, id));
    const restored = historyStep(after, 'undo');
    assert.equal(restored.now, a.now);
    assert.deepEqual(historyStep(restored, 'redo'), after);
    assert.deepEqual(b.now.blocks, [wait('both')]);
  }
  assert.deepEqual(removeBlock(a.now, 'both').blocks, [wait('end2')]);
  const alternate = removeBlock(a.now, 'again');
  assert.equal(alternate.selected, 'pause');
  assert.deepEqual(alternate.target, slot('check', 'otherwise', 1));
  assert.deepEqual(listAt(alternate.blocks, alternate.target), [wait('pause')]);
});

test('deleting the last block returns to a usable empty canvas and supports undo', () => {
  const script1 = startDraft(script('p1', 'Цикл', [nested()[0]]));
  const empty = record(script1, removeBlock(script1.now, 'loop'));
  assert.deepEqual(empty.now, { blocks: [], selected: undefined, target: rootSlot(0) });
  assert.deepEqual(dropBlock(empty.now.blocks, wait('new'), empty.now.target), [wait('new')]);
  assert.equal(historyStep(empty, 'undo').now, script1.now);
});

test('parallel selection starts with branch zero, fills the first empty branch and then continues outside', () => {
  const fork = newBlock('parallel', [], 'split');
  assert.deepEqual(fork, parallel('split', [], []));
  assert.notEqual(fork.branches[0], fork.branches[1]);
  const initial = startDraft(script('s', 'Параллельно', [fork]));
  assert.deepEqual(initial.now.target, slot('split', 0));
  assert.equal(slotKey(initial.now.target), 'split/0/0');
  assert.equal(slotKey(slot('split', 11, 2)), 'split/11/2');
  assert.equal(slotKey(rootSlot(0)), '/body/0');
  const a = wait('a'), b = wait('b');
  const left = dropBlock(initial.now.blocks, a, initial.now.target);
  assert.deepEqual(withSelection(left, a).target, slot('split', 0, 1));
  const half = record(initial, withSelection(left, fork));
  assert.deepEqual(half.now.target, slot('split', 1));
  const full = dropBlock(left, b, half.now.target);
  const final = record(half, withSelection(full, full[0]));
  assert.deepEqual(final.now.target, rootSlot(1));
  assert.deepEqual(historyStep(final, 'undo').now, half.now);
  assert.deepEqual(historyStep(historyStep(final, 'undo'), 'redo'), final);
  assert.deepEqual(initial.now.blocks, [parallel('split', [], [])]);
  assert.deepEqual(withSelection(full, wait('missing')), { blocks: full, selected: undefined, target: rootSlot(1) });
  const more = parallel('more', [a], [b], [], []);
  assert.deepEqual(withSelection([more], more).target, slot('more', 2));
  assert.deepEqual(withSelection(updateBlock(full, 'a'), full[0]).target, slot('split', 0));
});

test('parallel edits address the original gaps, preserve untouched branches and move through loops and conditions', () => {
  const a = wait('a'), b = wait('b'), c = wait('c');
  const fork = parallel('fork', [a,b,c], [], nested());
  const tree = [fork], original = structuredClone(tree);
  assert.equal(dropBlock(tree, b, slot('fork', 0, 2)), tree);
  const reordered = dropBlock(tree, a, slot('fork', 0, 3));
  assert.deepEqual(reordered[0].branches[0], [b,c,a]);
  assert.equal(reordered[0].branches[2], fork.branches[2]);
  const moved = dropBlock(reordered, c, slot('fork', 1));
  assert.deepEqual(locate(moved, 'c'), slot('fork', 1));
  assert.deepEqual(listAt(moved, slot('fork', 0)), [b,a]);
  assert.deepEqual(locate(moved, 'loop'), slot('fork', 2));
  const inElse = dropBlock(moved, a, slot('check', 'otherwise', 1));
  assert.deepEqual(locate(inElse, 'a'), slot('check', 'otherwise', 1));
  const inLoop = dropBlock(inElse, b, slot('again', 'body', 1));
  assert.deepEqual(locate(inLoop, 'b'), slot('again', 'body', 1));
  const edited = updateBlock(inLoop, 'b', wait('b', 8));
  assert.equal(listAt(edited, slot('again', 'body'))[1].seconds, 8);
  const back = dropBlock(edited, b, slot('fork', 1, 1));
  // A move using the old object must not undo changes made during the drag.
  assert.deepEqual(back[0].branches[1], [c,wait('b',8)]);
  const inner = parallel('inner', [wait('x')], [wait('y')]);
  const nestedFork = dropBlock(back, inner, slot('check', 'body', 1));
  const outside = dropBlock(nestedFork, inner, rootSlot(1));
  assert.deepEqual(locate(outside, 'inner'), rootSlot(1));
  assert.deepEqual(locate(outside, 'y'), slot('inner', 1));
  assert.deepEqual(updateBlock(outside, 'x')[1].branches, [[], [wait('y')]]);
  assert.deepEqual(tree, original);
});

test('parallel drop rejects cycles, stale branches and invalid indices without losing the source', () => {
  const inner = parallel('inner', [wait('x')], [wait('y')]);
  const fork = parallel('outer', [inner], nested(), []);
  const action = wait('action');
  const tree = [fork, action];
  for (const to of [slot('outer', 2), slot('inner', 1), slot('check', 'otherwise'), slot('again', 'body')]) {
    assert.equal(dropBlock(tree, fork, to), tree);
  }
  const removed = updateBlock(tree, 'outer', { ...fork, branches:fork.branches.slice(0,2) });
  for (const to of [slot('outer', 2), slot('outer', 'body'), slot('outer', 'otherwise'), slot('check', 0),
    slot('loop', 0), slot(null, 0), slot(null, 'otherwise'), slot('unknown', 0), slot('inner', -1),
    slot('inner', 1.5), slot('inner', '0'), slot('inner', 0, 2), slot('inner', 0, -1), slot('inner', 0, .1),
    slot('inner', 0, NaN), slot('inner', 0, Infinity)]) {
    assert.equal(dropBlock(removed, action, to), removed, JSON.stringify(to));
    assert.equal(dropBlock(removed, wait('new'), to), removed, JSON.stringify(to));
  }
  assert.deepEqual(listAt(removed, slot('outer', 2)), []);
  assert.equal(updateBlock(removed,'unknown'),removed);
  let deep = wait('deep');
  for (let i=0;i<maxDepth;i++) deep = parallel('level'+i, [wait('side'+i)], [deep]);
  const atLimit = dropBlock([], deep, rootSlot(0));
  assert.deepEqual(atLimit, [deep]);
  const deeper = [newBlock('parallel', [], 'extra'),deep];
  assert.equal(dropBlock(deeper, deep, slot('extra', 0)), deeper);
});

test('duplicates own independent parallel branches, including empty lists and nested descendants', () => {
  const fork = parallel('step1', nested(), [parallel('step4', [wait('step2')], [])], []);
  const original = [fork];
  const copy = cloneBlock(fork, idSource(original));
  const ids = [...walk([fork,copy])].map(b=>b.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const variant of [copy, newScript([], script('original','Тест',original)).blocks[0]]) {
    assert.notEqual(variant.branches, fork.branches);
    variant.branches.forEach((list,i)=>assert.notEqual(list,fork.branches[i]));
    assert.notEqual(variant.branches[1][0].branches[1],fork.branches[1][0].branches[1]);
    variant.branches[1][0].branches[0][0].seconds = 33;
    variant.branches[0][0].body[0].otherwise.length = 0;
  }
  assert.equal(fork.branches[1][0].branches[0][0].seconds,1);
  assert.deepEqual(fork.branches[0],nested());
});

test('drive suggestions consider only writes in sibling branches at every parallel ancestor', () => {
  const devices = [
    { id:'left', kind:'dc', limit:100 }, { id:'grip', kind:'servo', max:180, speed:90 },
    { id:'right', kind:'dc', limit:100 }, { id:'fan', kind:'bldc', limit:6000 },
    { id:'arm', kind:'servo', max:120, speed:45 }, { id:'aux', kind:'dc', limit:70 },
  ];
  const stop = deviceId => ({ id:'stop-'+deviceId, op:'stop', deviceId });
  const check = { ...newBlock('if', [], 'check'), deviceId:'right', otherwise:[stop('grip')] };
  const loop = { ...newBlock('repeat', [], 'loop'), body:[stop('right')] };
  const inside = parallel('inner', [check], [loop], [stop('fan')]);
  const tree = [stop('arm'), parallel('outer', [stop('left')], [inside]),stop('aux')];
  const before = structuredClone(devices);
  const ranked = devicesForSlot(tree, slot('loop', 'body', 1), devices);
  assert.deepEqual(ranked.map(d=>d.id), ['right','arm','aux','left','grip','fan']);
  assert.equal(newBlock('dc', ranked, 'm').deviceId, 'right');
  assert.equal(newBlock('servo', ranked, 's').deviceId, 'arm');
  assert.equal(newBlock('bldc', ranked, 'f').deviceId, 'fan');
  assert.deepEqual(devicesForSlot(tree, slot('outer', 1), devices).map(d=>d.id),
    ['grip','right','fan','arm','aux','left']);
  assert.deepEqual(devicesForSlot(tree, slot('inner', 0), devices).map(d=>d.id),
    ['grip','arm','aux','left','right','fan']);
  assert.deepEqual(devicesForSlot(tree, slot('outer', 0), devices).map(d=>d.id),
    ['left','arm','aux','grip','right','fan']);
  assert.deepEqual(devicesForSlot(tree, rootSlot(1), devices), before);
  assert.deepEqual(devicesForSlot(tree, slot('inner', 9), devices), before);
  assert.deepEqual(devices, before);
});

test('undo and redo restore insertion slots and selections separately for scripts sharing block IDs', () => {
  const first = startDraft(script('a', 'Первая', nested()));
  const second = startDraft(script('b', 'Вторая', nested()));
  const old = first.now.blocks[0].body[0].otherwise[0];
  const selected = { ...first, now: withSelection(first.now.blocks, old) };
  const added = wait('added', .5);
  const inserted = dropBlock(selected.now.blocks, added, selected.now.target);
  const a = record(selected, withSelection(inserted, added));
  const b = record(second, withSelection(updateBlock(second.now.blocks, old.id)));
  assert.deepEqual(a.now.target, { parent: 'check', branch: 'otherwise', index: 2 });
  assert.equal(b.now.blocks[0].body[0].otherwise.length, 1);
  const undone = historyStep(a, 'undo');
  assert.equal(undone.now.selected, 'pause');
  assert.deepEqual(undone.now.target, { parent: 'check', branch: 'otherwise', index: 1 });
  assert.deepEqual(undone.now, selected.now);
  assert.equal(historyStep(undone, 'undo'), undone);
  assert.deepEqual(historyStep(undone, 'redo'), a);
  assert.equal(historyStep(a, 'redo'), a);
  assert.deepEqual(historyStep(b, 'undo').now, second.now);
  const revised = record(undone, withSelection([wait('replacement')]));
  assert.equal(revised.future.length, 0);
  assert.equal(historyStep(revised, 'redo'), revised);
  assert.deepEqual(asScript(a), script('a', 'Первая', inserted));
  assert.equal(b.now.blocks[0].body[0].otherwise.length, 1);
});

test('the 80-entry history keeps the newest complete frames and replays them in order', () => {
  let draft = startDraft(script('s', 'Отладка'));
  for (let i = 1; i <= 90; i++) {
    const step = wait('w' + i, i);
    draft = record(draft, withSelection([step], step));
  }
  assert.equal(draft.past.length, 80);
  for (let i = 89; i >= 10; i--) {
    draft = historyStep(draft, 'undo');
    assert.equal(draft.now.selected, 'w' + i);
  }
  assert.equal(historyStep(draft, 'undo'), draft);
  for (let i = 11; i <= 90; i++) {
    draft = historyStep(draft, 'redo');
    assert.equal(draft.now.blocks[0].seconds, i);
    assert.deepEqual(draft.now.target, rootSlot(1));
  }
});

// The panel needs 16 horizontal points around the columns and 65 vertical
// points around the rows. ModuleGrid scales these logical sizes into its box.
const needed = (count, columns) => ({ width: 16 + 336 * columns, height: 65 + 64 * Math.ceil(count / columns) });
function assertFits(count, width, height, scale) {
  const label = count + ' scripts in ' + width + ' × ' + height;
  assert.ok(scale > 0 && scale <= 1, label);
  // ProgramPanel picks columns using its dimensions before the transform.
  const { columns } = programGrid(count, width / scale, height / scale);
  assert.ok(Number.isInteger(columns) && columns >= 1 && columns <= count, label);
  const size = needed(count, columns);
  assert.ok(size.width * scale <= width + 1e-5, label);
  assert.ok(size.height * scale <= height + 1e-5, label);
}

test('program grids adapt to aspect ratio and use the largest fitting scale, including incomplete last rows', () => {
  assert.deepEqual(programGrid(6, 352, 449), { columns: 1, scale: 1 });
  assert.deepEqual(programGrid(6, 1024, 193), { columns: 3, scale: 1 });
  assert.deepEqual(programGrid(6, 2032, 129), { columns: 6, scale: 1 });
  const sizes = [[64, 47], [335.5, 130.3], [352, 129], [388, 896], [688, 129],
    [900, 650], [1024, 180], [1500, 100], [1200, 680], [2160, 1600]];
  for (const count of [1, 2, 3, 5, 8, 17, 31, 64, 127, 513, 2048, 10001]) {
    for (const [w, h] of sizes) {
      const { columns, scale } = programGrid(count, w, h);
      assertFits(count, w, h, scale);
      let best = 0;
      for (let n = 1; n <= count; n++) {
        const size = needed(count, n);
        best = Math.max(best, Math.min(1, w / size.width, h / size.height));
      }
      assert.ok(Math.abs(scale - best) <= 1e-6);
      assert.ok(needed(count, columns).width * scale <= w + 1e-5);
      assert.ok(needed(count, columns).height * scale <= h + 1e-5);
    }
  }
});

test('program cards on a mixed dashboard keep every scaled row and column within the allocated bounds', () => {
  const board = [makeModule('dc'), makeModule('sensors')];
  for (const count of [1, 13, 144]) {
    const programs = Array.from({ length: count }, (_, i) => script('p' + i, 'Пуск ' + i, [wait('w')]));
    const card = { ...makeModule('program', board), programs };
    assert.equal(cardSize(card).programCount, count);
    board.push(card);
  }
  for (const [width, height] of [[1024, 645], [768, 984], [560, 330]]) {
    for (const editing of [false, true]) {
      const { boxes, scales } = arrange(board, width, height, editing);
      for (const [i, m] of board.entries()) {
        if (m.kind !== 'program') continue;
        const box = boxes[i];
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1e-5 && box.y + box.height <= height + 1e-5);
        assertFits(m.programs.length, box.width, box.height, scales[i]);
      }
    }
  }
});
