const test = require('node:test');
const assert = require('node:assert/strict');
const { kinds, labels, makeModule, copyModule, boardIssue, programNameIssue, getField, wheel, setStartCell } = require('../.check/test-lib/model');
const { withDevices, newOutput, cameraOutput, putDevice, suggestDevice, disconnectDevice, deviceModules } = require('../.check/test-lib/devices');
const { defaultWorkspace, singleSection, screenBoard, putModule, removeCard, selectSection } = require('../.check/test-lib/sections');
const { readBoard, readStation, readProfile, exportProfile } = require('../.check/test-lib/profile');
const { Simulator } = require('../.check/test-lib/simulation');
const { drivePacket } = require('../.check/test-lib/connections/protocol');
const { Controller } = require('../.check/test-lib/controller');
const { resetTrack } = require('../.check/test-lib/odometry');
const { arrange } = require('../.check/test-lib/layout');
const { validPlan } = require('../.check/test-lib/tiling');
const { operations, blockTitles, programIssue, issueForBlock, parallelIssue, targets, maxDepth, walk } = require('../.check/test-lib/program/blocks');
const { dropBlock, rootSlot, locate, updateBlock, cloneBlock, idSource, newBlock, rebind, example, optionsFor,
  listAt } = require('../.check/test-lib/program/editing');
const { numberText } = require('../.check/test-lib/program/display');
const { parseNumber, parameters } = require('../.check/test-lib/program/parameters');
const { branchIndent, blockOutline, strokePad, tabDepth } = require('../.check/test-lib/components/program/geometry');

const demo = () => withDevices(defaultWorkspace(), true);
const byId = (panel, id) => panel.modules.find(m => m.id === id);
const addCopy = (p, id) => putModule(p, copyModule(byId(p, id), p.modules));
const round = p => readProfile(exportProfile(p));
const withBlocks = (m, blocks) => ({ ...m, programs: [{ ...m.programs[0], blocks }, ...m.programs.slice(1)] });
const allKinds = (functional = 'program') => {
  let panel = demo();
  const servo = suggestDevice(panel.devices, 'servo');
  panel = putDevice(panel, servo);
  panel = putModule(panel, { ...makeModule('servo'), deviceIds: [servo.id] });
  if (functional === 'buttons') return putModule(panel, makeModule('buttons'));
  return putModule(panel, withBlocks(makeModule('program'), [
    { id: 'step1', op: 'servo', deviceId: servo.id, angle: 45, speed: 90, wait: true },
  ]));
};

test('a legacy block list migrates exactly once from each supported profile format', () => {
  const { programs, ...base } = makeModule('program');
  assert.deepEqual(programs, [{ id: 'p1', title: 'Программа 1', blocks: [] }]);
  const blocks = [{ id: 'cycle', op: 'repeat', count: 4, body: [newBlock('wait', [], 'pause')] }];
  const legacy = { ...base, title: 'Пробный запуск', blocks };
  const current = { ...base, title: legacy.title, programs: [{ id: 'p1', title: legacy.title, blocks }] };
  assert.deepEqual(readBoard([legacy]), [current]);
  for (const raw of [[legacy], { version: 1, modules: [legacy] }, singleSection([legacy]), { ...singleSection([legacy]), devices: [] }]) {
    const station = readStation(raw);
    assert.deepEqual(station.modules, [current]);
    assert.deepEqual(readProfile(JSON.stringify(raw)).modules, [current]);
    const file = exportProfile(station);
    assert.deepEqual(JSON.parse(file).modules, [current]);
    assert.equal(exportProfile(readProfile(file)), file);
    assert.deepEqual(readStation(JSON.parse(file)), station);
  }
  assert.ok('blocks' in legacy && !('programs' in legacy));
});

test('program names, script IDs and block IDs are scoped to their containing list', () => {
  const base = makeModule('program');
  const first = { id: 'p1', title: 'Захват', blocks: [newBlock('wait', [], 'pause')] };
  const second = { id: 'p2', title: 'Отпустить', blocks: [newBlock('wait', [], 'pause')] };
  const module = { ...base, programs: [first, second] };
  assert.equal(programNameIssue(module.programs, { ...first, title: '  ЗАХВАТ  ' }), undefined);
  assert.equal(programNameIssue(module.programs, { ...second, title: 'Я'.repeat(40) }), undefined);
  assert.ok(programNameIssue(module.programs, { ...second, title: '  заХВАТ ' }));
  assert.ok(programNameIssue(module.programs, { ...second, title: '   ' }));
  assert.ok(programNameIssue(module.programs, { ...second, title: 'Я'.repeat(41) }));
  assert.deepEqual(readBoard([{ ...module, programs: [first, { ...second, title: '  Отпустить ' }] }]), [module]);
  for (const scripts of [[], [first, { ...second, title: '  ЗАХВАТ ' }], [first, { ...second, id: first.id }],
    [first, { ...second, blocks: [] }], [first, { ...second, title: ' ' }], [first, { ...second, title: 'Я'.repeat(41) }]]) {
    const invalid = { ...module, programs: scripts };
    assert.ok(boardIssue([invalid]));
    assert.throws(() => readBoard([invalid]));
  }
  for (const patch of [{ id: '' }, { id: 'неверный id' }, { blocks: [{ ...second.blocks[0], seconds: -1 }] },
    { blocks: [{ id: 'pause', op: 'repeat', count: 1, body: second.blocks }] }]) {
    assert.throws(() => readBoard([{ ...module, programs: [first, { ...second, ...patch }] }]));
  }
  assert.throws(() => readBoard([{ ...module, programs: [], blocks: first.blocks }]));
  const copy = copyModule(module, [module]);
  assert.deepEqual(copy.programs, module.programs);
  assert.deepEqual(readBoard([module, copy]), [module, copy]);
  copy.programs[1].title = 'Изменено';
  copy.programs[1].blocks[0].seconds = 25;
  assert.equal(second.title, 'Отпустить');
  assert.notEqual(second.blocks[0].seconds, 25);
});

test('all scripts retain nested bindings on rename and keep commands when a device is detached', () => {
  const panel = allKinds();
  const original = byId(panel, 'program');
  const [first] = original.programs;
  const servo = panel.devices.find(d => d.kind === 'servo');
  const sensor = panel.devices.find(d => d.kind === 'sensor');
  const second = { id: 'p2', title: 'Сброс', blocks: [
    { id: 'gate', op: 'if', deviceId: sensor.id, operator: '≥', value: 3, body: [newBlock('wait', [], 'idle')],
      otherwise: [{ id: 'cycle', op: 'repeat', count: 2, body: [{ ...first.blocks[0], angle: 125 }] }] },
  ] };
  const third = { id: 'p3', title: 'Пауза', blocks: [newBlock('wait', [], 'idle')] };
  const card = { ...original, programs: [first, second, third] };
  const linked = addCopy(putModule(panel, card), 'program');
  const modulesUsing = (p,id) => deviceModules(p.modules, id).filter(m => m.kind === 'program').map(m => m.id);
  for (const d of [servo,sensor]) assert.deepEqual(modulesUsing(linked,d.id), ['program','program-2']);
  const renamed = round(putDevice(linked, { ...servo, name: 'Поворот', port: 'Плечо 03' }));
  assert.deepEqual(round(renamed), renamed);
  for (const id of ['program','program-2']) assert.deepEqual(byId(renamed,id).programs, card.programs);
  for (const id of ['absent',sensor.id]) {
    const invalid = structuredClone(renamed);
    byId(invalid,'program-2').programs[1].blocks[0].otherwise[0].body[0].deviceId = id;
    assert.throws(() => readStation(invalid), /Сброс/);
  }
  const detached = round(disconnectDevice(renamed,servo.id));
  assert.deepEqual(modulesUsing(detached,servo.id), []);
  assert.deepEqual(modulesUsing(detached,sensor.id), ['program','program-2']);
  const expected = structuredClone(card.programs);
  expected[0].blocks[0].deviceId = null;
  expected[1].blocks[0].otherwise[0].body[0].deviceId = null;
  for (const id of ['program','program-2']) {
    assert.deepEqual(byId(detached,id).programs, expected);
    assert.deepEqual(byId(renamed,id).programs, card.programs);
  }
  const unbound = round(disconnectDevice(detached,sensor.id));
  expected[1].blocks[0].deviceId = null;
  assert.deepEqual(byId(unbound,'program').programs, expected);
  assert.deepEqual(byId(unbound,'program-2').programs, expected);
});

test('each module kind can be added repeatedly, retains its own title, and reuses a free ID', () => {
  const panel = allKinds('buttons');
  for (const kind of kinds) {
    const second = newOutput(kind, panel.modules, panel.devices);
    assert.equal(second.id, kind + '-2');
    assert.equal(second.title, labels[kind] + ' 2');
    const third = newOutput(kind, [...panel.modules, second], panel.devices);
    assert.equal(third.id, kind + '-3');
    assert.equal(newOutput(kind, [...panel.modules, third], panel.devices).id, second.id);
    assert.ok(boardIssue([second, second]), 'same ID remains invalid');
  }
  const m = { ...getField(panel.modules), title:'Д'.repeat(40) };
  assert.equal(copyModule(m, [m]).title.length, 40);
  const copy = copyModule(m, [m]);
  copy.odometry.chassis.cells.pop();
  copy.starts.red.cell = 'D2';
  assert.equal(m.starts.red.cell, 'B5');
  assert.equal(copy.odometry.chassis.cells.length + 1, m.odometry.chassis.cells.length);
});

test('large mixed dashboards persist and fit in a single viewport in either orientation', () => {
  let panel = allKinds('buttons');
  for (let n = 1; n < 60; n++) for (const kind of kinds) panel = addCopy(panel, kind);
  const board = screenBoard(round(panel));
  assert.equal(board.length, 60 * kinds.length);
  assert.equal(new Set(board.map(m => m.title)).size, board.length);
  assert.deepEqual(board, screenBoard(panel));
  for (const [w,h] of [[1162,683], [768,1024]]) {
    for (const setting of [undefined, {mode:'grid'}, {mode:'focus', primary:333}]) {
      const layout = arrange(board, w, h, false, setting);
      assert.ok(validPlan(layout.root, board.length));
      assert.equal(layout.boxes.length, board.length);
      for (const [i, box] of layout.boxes.entries()) {
        assert.ok(box.width > 0 && box.height > 0 && box.x >= 0 && box.y >= 0);
        assert.ok(box.x + box.width <= w + 1e-5 && box.y + box.height <= h + 1e-5);
        for (let j = 0; j < i; j++) {
          const b = layout.boxes[j];
          assert.ok(box.x + box.width <= b.x || b.x + b.width <= box.x || box.y + box.height <= b.y || b.y + b.height <= box.y);
        }
      }
    }
  }
});

test('repeated drives share their commands, load and encoder counts without accepting conflicting hardware', () => {
  const original = demo();
  const panel = round(addCopy(addCopy(original, 'dc'), 'bldc'));
  const commands = { M1: 85, M2: -45, B1: 5500, B2: 900 };
  const expected = new Simulator(original.devices).read(original.modules, commands, .2);
  assert.deepEqual(new Simulator(panel.devices).read(panel.modules, commands, .2), expected);
  assert.equal(drivePacket(panel.modules, commands, false), drivePacket(original.modules, commands, false));
  const engine = new Controller(panel.modules, false, panel.devices);
  engine.set(byId(panel,'dc-2'), 0, 40);
  assert.equal(engine.snapshot().commands.M1, 40);
  engine.clear(byId(panel,'dc'));
  assert.equal(engine.snapshot().commands.M1, 0);
  const group = byId(panel,'dc');
  const motor = group.motors[0];
  const repeated = m => ({ ...group, id:'other', motors:[m] });
  assert.ok(boardIssue([{ ...group, motors:[motor, motor] }]));
  for (const patch of [{ limit:80 }, { deviceId:'other' }, { encoder:'E9' }, { reverse:true }]) {
    assert.ok(boardIssue([group, repeated({ ...motor, ...patch })]));
  }
  assert.ok(boardIssue([group, repeated({ ...motor, port:'M4', deviceId:'other' })]));
  const device = panel.devices.find(d => d.id === motor.deviceId);
  const renamed = round(putDevice(panel, { ...device, port:'Левая ось' }));
  for (const id of ['dc','dc-2']) assert.equal(byId(renamed,id).motors[0].port, 'Левая ось');
  const removed = round(disconnectDevice(renamed, motor.deviceId));
  for (const id of ['dc','dc-2']) assert.deepEqual(byId(removed,id).motors.map(d => d.port), ['M2']);
});

test('per-map baselines survive other starts, reconfiguration, removal, and use of shared encoders', async () => {
  const a = makeModule('field');
  a.odometry.left = wheel('Left A');
  a.odometry.right = wheel('Right A');
  const b = setStartCell(copyModule(a, [a]), 'F4');
  b.odometry.left = wheel('Left B');
  b.odometry.right = wheel('Right B');
  const c = copyModule(a, [a,b]);
  c.odometry.left.diameter *= 2;
  c.odometry.right.diameter *= 2;
  const engine = new Controller([a,b,c]);
  const track = m => engine.snapshot().tracks.get(m.id);
  const before = track(b);
  engine.addCounts({ 'Left A':560, 'Right A':560 });
  assert.equal(track(b), before);
  assert.ok(Math.abs((2700-track(c).pose.x) - (2700-track(a).pose.x) * 2) < 1e-6);
  engine.addCounts({ 'Left B':560, 'Right B':560 });
  assert.notDeepEqual(track(b),before);
  const lastA = track(a), lastC = track(c);
  assert.equal(await engine.confirmStart('A3', assert.fail, 'missing'), undefined);
  const saved = await engine.confirmStart('A3', async () => {}, b.id);
  assert.equal(getField(saved, b.id).alliance,'red');
  assert.equal(getField(saved, a.id).alliance,'blue');
  assert.deepEqual(track(b), resetTrack(getField(saved,b.id), engine.snapshot().data.encoders));
  assert.equal(track(a), lastA);
  assert.equal(track(c), lastC);
  engine.reset(a.id);
  assert.equal(track(c),lastC);
  engine.changeMode(true);
  engine.changeMode(false,[c,{ ...a, title:'Другая карта' }]);
  assert.equal(track(b),undefined);
  assert.equal(track(c),lastC);
  assert.equal(engine.snapshot().tracks.size,2);
  assert.equal(engine.snapshot().track, lastC);
  engine.resetSimulator();
  assert.equal(track(c).path.length,1);
});

test('camera readouts can follow distinct previews or stay bound to a device through source changes and deletion', () => {
  let p = demo();
  const extra = suggestDevice(p.devices,'camera');
  p = putDevice(p, { ...extra, source:'url', url:'https://example.test/frame.png' });
  p = putModule(p, newOutput('camera', p.modules, p.devices));
  p = putModule(p, newOutput('cameraInfo', p.modules, p.devices));
  const original = byId(p,'cameraInfo');
  const info = byId(p,'cameraInfo-2');
  assert.equal(info.cameraId, 'camera-2');
  assert.equal(info.deviceId,extra.id);
  assert.notEqual(original.deviceId,extra.id);
  const fixed = { ...info, id:'fixed', cameraId:null };
  p = putModule(p, fixed);
  const updated = { ...byId(p,'camera-2'), ...cameraOutput(p.devices.find(d=>d.id===original.deviceId)) };
  p = round(putModule(p,updated));
  assert.equal(byId(p,'fixed').deviceId,extra.id);
  assert.equal(byId(p,'cameraInfo-2').deviceId,original.deviceId);
  assert.deepEqual(byId(p,'cameraInfo'),original);
  p = round(removeCard(p,'camera-2'));
  assert.equal(byId(p,'cameraInfo-2').cameraId,null);
  assert.equal(byId(p,'cameraInfo-2').deviceId,original.deviceId);
  const broken = putModule(p,{ ...original, cameraId:'missing' });
  assert.throws(()=>readStation(broken), /источник данных камеры/);
  const otherTab = selectSection(p,'video');
  assert.deepEqual(screenBoard(otherTab).map(m=>m.id), ['camera','cameraInfo']);
});

test('profiles without a registry migrate multiple camera sources without collapsing them', () => {
  const modules = [];
  for (const kind of ['camera','cameraInfo','camera','cameraInfo']) modules.push(makeModule(kind, modules));
  modules[2].source='url';
  modules[2].url='http://example.test/second.jpg';
  const restored = round(readStation(singleSection(modules)));
  const cameras = restored.devices.filter(d=>d.kind==='camera');
  assert.equal(cameras.length,2);
  assert.equal(byId(restored,'cameraInfo-2').deviceId, cameras[1].id);
  assert.equal(byId(restored,'camera-2').source,'url');
  assert.equal(byId(restored,'camera').source,'sample');
});

test('a saved single-camera profile retains automatic following, an explicit port selection stays pinned', () => {
  const old = demo();
  delete byId(old,'cameraInfo').cameraId;
  const migrated = readStation(old);
  assert.equal(byId(migrated,'cameraInfo').cameraId,'camera');
  const extra = suggestDevice(migrated.devices,'camera');
  const p = putDevice(migrated, extra);
  const pinned = putModule(p, { ...byId(p,'cameraInfo'), id:'pinned', cameraId:null });
  const updated = round(putModule(round(pinned), { ...byId(p,'camera'), ...cameraOutput(extra) }));
  assert.equal(byId(updated,'cameraInfo').deviceId,extra.id);
  assert.equal(byId(updated,'pinned').deviceId,byId(p,'camera').deviceId);
  assert.equal(byId(updated,'pinned').cameraId,null);
});

test('block moves use the original gap index and never modify a previous undo frame', () => {
  const [a,b,c] = ['a','b','c'].map(id => newBlock('wait', [], id));
  const start = [a,b,c];
  assert.equal(dropBlock(start, b, rootSlot(1)), start);
  assert.equal(dropBlock(start, b, rootSlot(2)), start);
  assert.deepEqual(dropBlock(start, c, rootSlot(0)), [c,a,b]);
  const result = dropBlock(start, a, rootSlot(3));
  assert.deepEqual(result, [b,c,a]);
  assert.deepEqual(dropBlock(result, a, rootSlot(1)), [b,a,c]);
  assert.equal(dropBlock(start, b, rootSlot(-1)), start);
  assert.equal(dropBlock(start, c, rootSlot(5)), start);
  assert.deepEqual(start, [a,b,c]);
});

// Compare the actual cubic control points in the drawn SVG after converting
// both edges to the same coordinate system, including the SVG stroke padding.
function drawnEdges(x, y, height, edges) {
  const path = blockOutline(420 - x, height, edges);
  return [...path.matchAll(/H([\d.]+) C([\d., ]+) H([\d.]+) C([\d., ]+)/g)].map(([,start,a,end,b]) => {
    const points = text => text.trim().split(' ').map(pair => pair.split(',').map(Number));
    const first = points(a), last = points(b);
    return [[Number(start), first[0][1]], ...first, [Number(end), first[2][1]], ...last]
      .map(([px,py]) => [x + px, y + py - strokePad]);
  });
}

test('flag, adjacent commands and end slot share a single seam at any row height', () => {
  const [start] = drawnEdges(0, 0, 43, { inlet: null });
  assert.equal(Math.max(...start.map(p => p[1])), 43 + tabDepth);
  for (const height of [50, 57.5, 95, 137.25]) {
    const [notch, pin] = drawnEdges(0, 43, height, {});
    assert.deepEqual(start, notch.reverse());
    const [slot] = drawnEdges(0, 43 + height, 40, { outlet: null });
    assert.deepEqual(pin, slot.reverse());
  }
});

test('each loop and conditional joins the indented branches, then returns to the parent track', () => {
  let x = 0;
  for (let depth = 0; depth < maxDepth; depth++) {
    const indent = branchIndent(depth);
    const [,head] = drawnEdges(x, 0, 50, { outlet: indent });
    const [inside, last] = drawnEdges(x + indent, 50, 80, {});
    const [midTop, midBottom] = drawnEdges(x, 130, 38, { inlet: indent, outlet: indent });
    const [alternate, lastAlt] = drawnEdges(x + indent, 168, 50, {});
    const [tail, exit] = drawnEdges(x, 218, 16, { inlet: indent });
    const [next] = drawnEdges(x, 234, 50, {});
    assert.deepEqual(head, inside.reverse());
    assert.deepEqual(last, midTop.reverse());
    assert.deepEqual(midBottom, alternate.reverse());
    assert.deepEqual(lastAlt, tail.reverse());
    assert.deepEqual(exit, next.reverse());
    x += indent;
  }
});

test('an entire branch can be moved, cloned and edited independently of the original', () => {
  const panel = allKinds();
  const condition = newBlock('if', panel.devices, 'condition');
  const source = example(panel.devices);
  const tree = [condition, ...source];
  const to = { parent: condition.id, branch: 'otherwise', index: 0 };
  // The target may never be the block itself or any of its descendants.
  assert.equal(dropBlock(tree, condition, to), tree);
  const nested = dropBlock(tree, source[0], to);
  assert.equal(nested.length, 1);
  assert.deepEqual(listAt(nested, to), source);
  assert.deepEqual(locate(nested, source[0].id), to);
  assert.equal(dropBlock(nested, nested[0], { ...to, parent: source[0].id, branch: 'body' }), nested);
  assert.equal(dropBlock(nested, source[0], { ...to, parent: 'missing' }), nested);
  assert.equal(dropBlock(nested, source[0].body[0], { ...to, parent: source[0].id }), nested);
  const next = idSource(nested);
  const copy = cloneBlock(nested[0], next);
  const both = dropBlock(nested, copy, rootSlot(1));
  const ids = [...walk(both)].map(b => b.id);
  assert.equal(new Set(ids).size, ids.length);
  const original = source[0].body[0];
  const copied = copy.otherwise[0].body[0];
  const edited = updateBlock(both, copied.id, { ...copied, angle: 45 });
  assert.equal(edited[0].otherwise[0].body[0].angle, original.angle);
  assert.equal(edited[1].otherwise[0].body[0].angle, 45);
  const moved = dropBlock(edited, edited[1].otherwise[0].body[0], { ...to, branch: 'body' });
  assert.equal(moved[0].body[0].id, copied.id);
  assert.equal(locate(moved, copied.id).branch, 'body');
  assert.deepEqual(updateBlock(moved, copied.id)[0].body, []);
  assert.deepEqual(condition.otherwise, []);
  assert.deepEqual(byId(round(putModule(panel, withBlocks(byId(panel, 'program'), moved))), 'program').programs[0].blocks, moved);
});

test('the editor and file reader enforce the same nesting boundary', () => {
  let list = [newBlock('wait', [], 'leaf')];
  for (let n = 0; n < maxDepth; n++) list = [{ ...newBlock('repeat', [], 'r'+n), body: list }];
  const root = newBlock('repeat', [], 'outer');
  const board = allKinds();
  const program = byId(board, 'program');
  assert.deepEqual(byId(round(putModule(board, withBlocks(program, list))), 'program').programs[0].blocks, list);
  const before = [root, ...list];
  assert.equal(dropBlock(before, list[0], { parent: root.id, branch: 'body', index: 0 }), before);
  assert.throws(() => round(putModule(board, withBlocks(program, [{ ...root, body: list }]))));
});

test('parallel drafts need two or more populated branches, with no artificial upper limit', () => {
  assert.equal(operations[operations.indexOf('repeat') + 1], 'parallel');
  assert.equal(blockTitles.parallel, 'Параллельно');
  const draft = newBlock('parallel', [], 'group');
  assert.deepEqual(draft, { op: 'parallel', id: 'group', branches: [[], []] });
  assert.deepEqual(parameters(draft), []);
  assert.match(issueForBlock(draft), /ветку 1/);
  draft.branches[0].push(newBlock('wait', [], 'hold'));
  assert.match(issueForBlock(draft), /ветку 2/);
  assert.equal(parallelIssue(draft, new Map()), issueForBlock(draft));
  assert.equal(programIssue([draft], []).id, draft.id);
  assert.ok(issueForBlock({ ...draft, branches: draft.branches.slice(0, 1) }));
  const many = { ...draft, branches: Array.from({ length: 256 }, (_, i) => [newBlock('wait', [], 'w' + i)]) };
  const card = withBlocks(makeModule('program'), [many]);
  assert.equal(programIssue([many], []), undefined);
  assert.deepEqual(round(singleSection([card])).modules, [card]);
  assert.equal([...walk([many])].length, 257);
});

test('parallel validation reserves writes and stops across branches but permits shared readings', () => {
  const { devices } = allKinds();
  const byDevice = new Map(devices.map(d => [d.id,d]));
  const gate = newBlock('if', devices, 'gate');
  const delay = newBlock('wait', devices, 'wait');
  for (const kind of ['dc','bldc','servo']) {
    const drive = newBlock(kind,devices,'move');
    const port = byDevice.get(drive.deviceId).port;
    const stop = { id: 'stop', op: 'stop', deviceId: drive.deviceId };
    const repeat = { op: 'repeat', id: 'loop', count: 3, body: [
      { ...gate, body: [delay], otherwise: [drive,stop] },
    ] };
    const observe = { ...newBlock('until',devices,'readAxis'), deviceId: drive.deviceId };
    const readTwice = { ...gate, id: 'test', body: [observe], otherwise: [] };
    const nest = { id: 'nested', op: 'parallel', branches: [
      [{ ...delay, id: 'other' }], [{ ...observe, id: 'monitor' }],
    ] };
    const valid = { id: 'outer', op: 'parallel', branches: [[repeat],[readTwice],[nest]] };
    assert.deepEqual([...targets([valid])], [drive.deviceId]);
    assert.equal(parallelIssue(valid,byDevice), undefined);
    assert.equal(programIssue([valid,{ ...drive, id: 'after' }],devices), undefined);
    for (const write of [stop,drive]) {
      const competing = { ...nest, branches: [nest.branches[0],[{ ...write, id: 'competing' }]] };
      const conflict = { ...valid, branches: [[repeat],[readTwice],[competing]] };
      const issue = programIssue([conflict],devices);
      assert.equal(issue.id,'outer');
      assert.match(issue.message,/1 и 3/);
      assert.ok(issue.message.includes(port));
      assert.ok(issue.message.endsWith(parallelIssue(conflict, byDevice)));
      const internal = { ...competing, branches: [[repeat],competing.branches[1]] };
      const deep = programIssue([{ ...valid, branches: [[readTwice],[internal]] }],devices);
      assert.equal(deep.id,'nested');
      assert.match(deep.message,/1 и 2/);
      assert.ok(deep.message.includes(port));
    }
  }
});

test('parallel blocks preserve branch order and nested device links through import and detach', () => {
  const panel = allKinds();
  const servo = newBlock('servo',panel.devices,'arm');
  const motor = newBlock('dc',panel.devices,'drive');
  const read = newBlock('until',panel.devices,'read');
  const fork = { id: 'outer', op: 'parallel', branches: [
    [read, motor],
    [{ op: 'parallel', id: 'inner', branches: [[newBlock('wait', [], 'hold')],[servo]] }],
  ] };
  const card = withBlocks(makeModule('program'), [fork]);
  const original = round(putModule(panel, card));
  assert.deepEqual(byId(original,'program'), card);
  assert.deepEqual([...walk([fork])].map(b=>b.id),['outer','read','drive','inner','hold','arm']);
  assert.deepEqual([...targets([fork])],[motor.deviceId, servo.deviceId]);
  for (const d of [servo,motor,read]) assert.deepEqual(deviceModules([card],d.deviceId),[card]);
  const changed = round(disconnectDevice(disconnectDevice(original,servo.deviceId),read.deviceId));
  const expected = structuredClone(card);
  const branches = expected.programs[0].blocks[0].branches;
  branches[0][0].deviceId = null;
  branches[1][0].branches[1][0].deviceId = null;
  assert.deepEqual(byId(changed,'program'),expected);
  assert.deepEqual(byId(original,'program'),card);
  assert.equal(programIssue(expected.programs[0].blocks,changed.devices).id,'read');
  for (const deviceId of ['unknown', motor.deviceId]) {
    const invalid = structuredClone(original);
    byId(invalid,'program').programs[0].blocks[0].branches[1][0].branches[1][0].deviceId = deviceId;
    assert.throws(() => readStation(invalid), /Проверьте устройство блока/);
  }
});

test('parallel import rejects malformed trees, duplicate IDs across branches and excessive nesting', () => {
  const wait = id => newBlock('wait', [], id);
  const block = branches => ({ id: 'group', op: 'parallel', branches });
  const board = command => [withBlocks(makeModule('program'),[command])];
  for (const branches of [
    undefined, null, {}, 'bad', [], [[wait('one')]], [[],[wait('one')]], [[wait('one')],[]],
    [wait('one'),wait('two')], [[wait('one')],null], [[null],[wait('two')]],
    [[wait('one')],[{ id: 'two', op: 'unknown' }]], [[wait('one')],[wait('one')]],
    [[wait('group')],[wait('two')]], [[wait('one')],[{ id:'loop',op:'repeat',count:1,body:[wait('one')] }]],
    [[wait('one')],[{ id:'bad',op:'parallel',branches:[[],[]] }]],
  ]) {
    assert.throws(() => readProfile(JSON.stringify(board(block(branches)))), /Проверьте параметры модуля/);
  }
  let tree = wait('leaf');
  for (let i=0;i<maxDepth;i++) tree = { ...block([[wait('w'+i)],[tree]]), id:'group'+i };
  assert.deepEqual(readBoard(board(tree)),board(tree));
  assert.throws(() => readBoard(board(block([[wait('more')],[tree]]))), /Проверьте параметры модуля/);
  const cyclic = block([[wait('once')],[]]);
  cyclic.branches[1].push(cyclic);
  assert.throws(() => readBoard(board(cyclic)), /Проверьте параметры модуля/);
});

test('commands use compatible devices and respect calibration when switching the selected device', () => {
  const { devices } = allKinds();
  const servo = devices.find(d => d.kind === 'servo');
  const alternate = { ...servo, id: 'alternate', port: 'tool', min: 20, max: 95, speed: 44 };
  const command = newBlock('servo', devices, 'a');
  assert.equal(command.deviceId, servo.id);
  assert.deepEqual(rebind(command, alternate), { ...command, deviceId: alternate.id, angle: 95, speed: 44 });
  assert.equal(rebind(command, devices.find(d => d.kind === 'dc')), command);
  const dc = newBlock('dc', devices, 'b');
  const small = { ...devices.find(d => d.kind === 'dc'), id: 'small', limit: 30 };
  assert.equal(rebind({ ...dc, value: -65 }, small).value, -30);
  assert.equal(newBlock('dc', [small], 'c').value, 30);
  for (const op of operations) {
    const choices = optionsFor(op, devices);
    assert.ok(!choices.some(d => d.kind === 'camera'));
    if (op === 'if' || op === 'until') assert.equal(choices[0].kind, 'sensor');
    if (op === 'stop') assert.ok(choices.every(d => ['servo','dc','bldc'].includes(d.kind)));
    if (op === 'repeat' || op === 'parallel' || op === 'wait') assert.deepEqual(choices, []);
    const newCommand = newBlock(op, [], 'block');
    if (op !== 'wait') assert.equal(programIssue([newCommand], []).id, newCommand.id);
  }
  for (const registry of [[], [servo], [small], devices, devices.filter(d => d.kind === 'bldc')]) {
    assert.equal(programIssue(example(registry), registry), undefined);
  }
});

test('short block labels keep integral zeros, short pulses, Russian decimal marks and large values', () => {
  assert.deepEqual([0, .001, .1, 1.25, 10, -70, 1000, 10000.25].map(numberText),
    ['0','0,001','0,1','1,25','10','-70','1.000','10.000,25']);
  assert.deepEqual(['-1,5','+.8',' 1.004 ','0'].map(parseNumber), [-1.5, .8, 1.004, 0]);
  for (const raw of ['','  ','-','1,3,2','1e2','0x80','NaN','1.1.1']) assert.ok(Number.isNaN(parseNumber(raw)));
});

test('invalid editor drafts cannot run and out-of-range values are not silently replaced', () => {
  const { devices } = allKinds();
  for (const op of operations) {
    const b = newBlock(op, devices, 'subject');
    if ('body' in b) b.body = [newBlock('wait', [], 'pause')];
    if (b.op === 'parallel') b.branches = [[newBlock('wait', [], 'one')],[newBlock('wait', [], 'two')]];
    const d = devices.find(item => b.deviceId === item.id);
    for (const { key, min, max, integer } of parameters(b, d)) {
      for (const endpoint of [min, max]) assert.equal(programIssue([{ ...b, [key]: endpoint }], devices), undefined);
      for (const outside of [min - 1, max + 1, NaN, Infinity, ...(integer ? [min + .5] : [])]) {
        const draft = { ...b, [key]: outside };
        assert.equal(programIssue([draft], devices).id, 'subject');
        assert.ok(Object.is(draft[key], outside));
      }
    }
  }
});
