const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../.check/test-lib/model');
const { center, cells, project, plan, hitCell, cellAt, integrate, resetTrack, advanceTrack, isTracking } = require('../.check/test-lib/odometry');
const { installWheel, removeWheel, wheelLayout, wheelTarget } = require('../.check/test-lib/wheels');
const { Controller } = require('../.check/test-lib/controller');
const { Simulator, setMotor, outputs, motionCounts, valuesOf, addHistory, historyFor } = require('../.check/test-lib/simulation');
const { arrange, dragCenter, dropIndex, previewMove } = require('../.check/test-lib/layout');
const { parsePacket, drivePacket } = require('../.check/test-lib/connections/protocol');
const { lines, handshake, writer } = require('../.check/test-lib/connections/link');
const sections = require('../.check/test-lib/sections');
const { closedEditor, editorReducer } = require('../.check/test-lib/history');
const { exportProfile, readProfile, readBoard, readWorkspace } = require('../.check/test-lib/profile');

const close = (x, y, delta = 1e-6) => assert.ok(Math.abs(x - y) < delta, x + ' ≉ ' + y);
const empty = { x: 0, y: 0, angle: 0 };
const zero = { E1: 0, E2: 0, E3: 0 };
const emptyChassis = () => model.makeModule('field').odometry;
const withPair = () => installWheel(installWheel(emptyChassis(), 'new', 'left'), 'new', 'right');
const od = withPair();
const mm = Math.PI * od.left.diameter;

test('panel transfer preserves settings, removes runtime state and rejects invalid imports', () => {
  const board = model.defaultBoard();
  const field = model.getField(board);
  field.odometry.side = model.wheel('E5');
  field.alliance = 'red';
  const panel = sections.singleSection(board);
  const file = exportProfile(panel);
  assert.deepEqual(readProfile(file), panel);
  assert.deepEqual(readBoard([{ ...field, commands: { M1: 100 }, armed: true }]), [field]);
  assert.throws(() => readProfile('{"version":123,"modules":[]}'));
  assert.throws(() => readBoard([field, field]));
  assert.throws(() => readBoard([{ ...field, starts: {} }]));
  assert.throws(() => readBoard([{ ...field, odometry: { ...field.odometry, track: 0 } }]));
  assert.throws(() => readBoard([{ ...field, span: 7 }]));
  assert.throws(() => readBoard([{ ...field, odometry: { ...field.odometry, left: model.wheel('E5') } }]));
});

test('all 36 top-down tiles remain tappable with margins, including the centre structure', () => {
  const { side } = plan;
  for (const [w, h] of [[780, 430], [280, 510], [1274, 346], [612, 612]]) {
    const scale = Math.min(w, h) / side;
    const screen = ({ x, y }) => ({ x: (x - side / 2) * scale + w / 2, y: (y - side / 2) * scale + h / 2 });
    for (const cell of cells) {
      const { x, y } = center(cell);
      for (const dx of [-0.46, 0, 0.46]) for (const dy of [-0.46, 0, 0.46]) {
        const tap = screen(project(x + dx, y + dy));
        assert.equal(hitCell(tap, w, h), cell);
      }
    }
    assert.equal(hitCell({ x: 0, y: 0 }, w, h), null);
  }
  assert.equal(cellAt(3600, 600, 600), null);
  assert.equal(cellAt(NaN, 0), null);
});
test('picking a coloured start switches alliance and restores the corresponding heading', () => {
  const initial = model.fieldDefaults();
  const blue = model.patchStart(model.setStartCell(initial, 'F4'), { heading: 141 });
  const red = model.setStartCell(blue, 'B5');
  assert.equal(red.alliance, 'red');
  assert.deepEqual(model.activeStart(red), { cell: 'B5', heading: 45 });
  const changed = model.patchStart(model.setStartCell(red, 'A3'), { heading: 87 });
  const switched = model.setStartCell(changed, 'F4');
  assert.equal(switched.alliance, 'blue');
  assert.deepEqual(model.activeStart(switched), { cell: 'F4', heading: 141 });
  assert.deepEqual(switched.starts.red, { cell: 'A3', heading: 87 });
  assert.deepEqual(initial.starts, { blue: { cell: 'E2', heading: 225 }, red: { cell: 'B5', heading: 45 } });
});
test('only the eight coloured tiles set a start, regardless of the previous alliance', () => {
  const expected = { A3: 'red', D2: 'red', B5: 'red', A6: 'red', C5: 'blue', E2: 'blue', F1: 'blue', F4: 'blue' };
  for (const alliance of ['blue', 'red']) {
    const initial = { ...model.fieldDefaults(), alliance };
    for (const cell of [...cells, 'A0', 'G7', '']) {
      const owner = expected[cell];
      assert.equal(model.cellAlliance(cell), owner);
      const field = model.setStartCell(initial, cell);
      if (!owner) {
        assert.equal(field, initial);
        continue;
      }
      const other = owner === 'blue' ? 'red' : 'blue';
      assert.equal(field.alliance, owner);
      assert.deepEqual(model.activeStart(field), { cell, heading: initial.starts[owner].heading });
      assert.equal(field.starts[other], initial.starts[other]);
      assert.equal(model.setStartCell(field, cell), field);
    }
  }
});
test('old panels retain only the selected cell and heading for each alliance on import and save', () => {
  const starts = {
    blue: { points: [{ cell: 'E2', heading: 225 }, { cell: 'F1', heading: 197 }], selected: 1 },
    red: { points: [{ cell: 'A6', heading: 30 }, { cell: 'C5', heading: 45 }, { cell: 'D2', heading: 0 }], selected: 2 },
  };
  const field = { ...model.fieldDefaults(), alliance: 'red', starts };
  const expected = { blue: { cell: 'F1', heading: 197 }, red: { cell: 'D2', heading: 0 } };
  for (const input of [[field], { version: 1, modules: [field] }, sections.singleSection([field])]) {
    const restored = readWorkspace(input);
    const map = model.getField(restored.modules);
    assert.deepEqual(map.starts, expected);
    assert.equal(map.alliance, 'red');
    assert.deepEqual(model.setStartCell(map, 'A6').starts.red, { cell: 'A6', heading: 0 });
    const json = exportProfile(restored);
    assert.deepEqual(JSON.parse(json).modules[0].starts, expected);
    assert.deepEqual(readProfile(json), restored);
  }
  for (const blue of [{ points: [], selected: 0 }, { ...starts.blue, selected: 2 },
    { cell: 'G6', heading: 45 }, { cell: 'E2', heading: 360 }]) {
    assert.throws(() => readBoard([{ ...field, starts: { ...starts, blue } }]));
  }
});
test('pre-colour-rule panels repair grey or mismatched starts without losing headings or other settings', () => {
  const field = { ...model.fieldDefaults(), alliance: 'red', title: 'Поле 2', showTower: false };
  for (const [blue, red] of [['C3', 'F1'], ['B5', 'D4']]) {
    const starts = { blue: { cell: blue, heading: 109 }, red: { cell: red, heading: 289 } };
    const expected = { ...field, starts: { blue: { cell: 'E2', heading: 109 }, red: { cell: 'B5', heading: 289 } } };
    assert.ok(model.validateModule({ ...field, starts }));
    assert.deepEqual(readBoard([{ ...field, starts }]), [expected]);
    const old = { blue: { points: [starts.blue], selected: 0 }, red: { points: [starts.red], selected: 0 } };
    assert.deepEqual(readBoard([{ ...field, starts: old }]), [expected]);
    assert.deepEqual(readBoard([expected]), [expected]);
  }
});
test('drive mode confirms a shared start without wheels and keeps both headings, layouts and the other start', async () => {
  const panel = sections.selectSection(sections.defaultWorkspace(), 'map');
  const initial = model.getField(panel.modules);
  initial.starts.red.heading = 113;
  const controller = new Controller(panel.modules);
  let saved;
  const persist = async modules => { saved = readWorkspace({ ...panel, modules }); };
  const board = await controller.confirmStart('D2', persist);
  assert.deepEqual(saved.sections, panel.sections);
  assert.equal(saved.active, 'map');
  assert.equal(model.getField(saved.modules).span, initial.span);
  assert.equal(model.getField(sections.screenBoard(saved)).span, 12);
  assert.deepEqual(model.getField(board), { ...initial, alliance: 'red',
    starts: { red: { cell: 'D2', heading: 113 }, blue: initial.starts.blue } });
  assert.equal(initial.alliance, 'blue');
  assert.equal(initial.starts.red.cell, 'B5');
  assert.deepEqual(controller.snapshot().track, resetTrack(model.getField(board)));
  await controller.confirmStart('F4', persist);
  const restored = readProfile(exportProfile(saved));
  assert.deepEqual(model.getField(restored.modules).starts, {
    red: { cell: 'D2', heading: 113 }, blue: { cell: 'F4', heading: 225 },
  });
  assert.equal(model.getField(restored.modules).alliance, 'blue');
});
test('only a successful start confirmation rebases the trail on the latest counts without changing motor state', async () => {
  const field = { ...model.fieldDefaults(), odometry: od };
  const group = model.makeModule('dc');
  const controller = new Controller([field, group]);
  controller.addCounts({ E1: 560, E2: 560 });
  controller.toggleLink(group);
  controller.set(group, 0, 25);
  const before = controller.snapshot();
  assert.ok(before.track.path.length > 1);
  await assert.rejects(controller.confirmStart('D2', async () => { throw Error('full'); }), /full/);
  assert.equal(controller.snapshot(), before);
  let done;
  const pending = controller.confirmStart('A3', () => new Promise(resolve => { done = resolve; }));
  assert.equal(controller.snapshot(), before);
  assert.equal(await controller.confirmStart('F4', assert.fail), undefined);
  controller.addCounts({ E1: 60, E2: 90 });
  const moving = controller.snapshot();
  done();
  const board = await pending;
  const expected = resetTrack(model.setStartCell(field, 'A3'), moving.data.encoders);
  assert.deepEqual(controller.snapshot(), { ...moving, track: expected, tracks: new Map([[field.id, expected]]) });
  assert.deepEqual(model.getField(board).starts.red, { cell: 'A3', heading: 45 });
  controller.addCounts({ E1: 560, E2: 560 });
  close(controller.snapshot().track.pose.x, expected.pose.x + mm / Math.sqrt(2));
  assert.equal(controller.snapshot().track.path.length, 2);
  controller.halt(true);
  await controller.confirmStart('A3', async () => {});
  assert.equal(controller.snapshot().stop, true);
  assert.deepEqual(controller.snapshot().track, resetTrack(model.getField(board), controller.snapshot().data.encoders));
  controller.addCounts({ E1: 200, E2: 200 });
  controller.reset();
  assert.deepEqual(controller.snapshot().track.pose, expected.pose);
});
test('grey cells, disabled interaction, editing and a missing map cannot confirm or reset the start', async () => {
  const field = { ...model.fieldDefaults(), odometry: od };
  const controller = new Controller([field]);
  controller.addCounts({ E1: 110, E2: 110 });
  const before = controller.snapshot();
  for (const cell of [...cells.filter(c => !model.cellAlliance(c)), 'F7', '']) {
    assert.equal(await controller.confirmStart(cell, assert.fail), undefined);
  }
  assert.equal(controller.snapshot(), before);
  controller.changeMode(true);
  assert.equal(await controller.confirmStart('D2', assert.fail), undefined);
  controller.changeMode(false, [{ ...field, interactive: false }]);
  assert.equal(await controller.confirmStart('D2', assert.fail), undefined);
  assert.deepEqual(controller.snapshot().track, before.track);
  assert.equal(await new Controller([]).confirmStart('A3', assert.fail), undefined);
});
test('wheel sockets accept a module in any order, never replace one on a tray drop and preserve calibration on swaps', () => {
  for (const slots of [['left','right','side'], ['left','side','right'], ['right','left','side'],
    ['right','side','left'], ['side','right','left'], ['side','left','right']]) {
    let cfg = emptyChassis();
    assert.deepEqual(model.mountedPorts(cfg), []);
    for (const slot of slots) {
      const before = cfg;
      cfg = installWheel(cfg, 'new', slot);
      assert.equal(before[slot], null);
      assert.equal(isTracking(cfg), !!(cfg.left && cfg.right));
      assert.equal(installWheel(cfg, 'new', slot), cfg);
      assert.deepEqual(readBoard([{ ...model.fieldDefaults(), odometry: cfg }])[0].odometry, cfg);
    }
    assert.deepEqual(model.mountedPorts(cfg), ['E1', 'E2', 'E3']);
  }
  const tuned = { ...od, left: { ...od.left, diameter: 48.5, ticks: 901, inverted: true, channel: 'E3' } };
  const full = installWheel(tuned, 'new', 'side');
  assert.equal(full.side.channel, 'E1');
  const swapped = installWheel(full, 'left', 'side');
  assert.equal(swapped.side, tuned.left);
  assert.equal(swapped.left, full.side);
  assert.deepEqual(installWheel(swapped, 'side', 'left'), full);
  const withoutSide = removeWheel(swapped, 'side');
  assert.equal(withoutSide.side, null);
  assert.equal(removeWheel(withoutSide, 'side'), withoutSide);
  const moved = installWheel(withoutSide, 'right', 'side');
  assert.equal(moved.right, null);
  assert.equal(moved.side, tuned.right);
  assert.equal(isTracking(moved), false);
  assert.equal(installWheel(moved, 'right', 'left'), moved);
});
test('an incomplete assembly stays stationary and shares no baseline with a newly installed wheel', () => {
  for (const cfg of [emptyChassis(), removeWheel(od, 'left'), removeWheel(od, 'right'), installWheel(emptyChassis(), 'new', 'side')]) {
    assert.equal(isTracking(cfg), false);
    const reset = resetTrack({ ...model.fieldDefaults(), odometry: cfg }, zero);
    assert.equal(reset.previous, null);
    assert.equal(advanceTrack(reset, cfg, { E1: 120, E2: 120, E3: 120 }), reset);
    assert.equal(integrate(empty, cfg, { E1: 120, E2: 120, E3: 120 }, zero), empty);
    assert.deepEqual(motionCounts(cfg, 100, 30, 45), {});
  }
  const field = model.makeModule('field');
  const engine = new Controller([field]);
  const home = engine.snapshot().track.pose;
  engine.addCounts({ E1: 80, E2: 160, E3: 990 });
  engine.changeMode(false, [{ ...field, odometry: od }]);
  engine.addCounts({ E3: 550 });
  assert.deepEqual(engine.snapshot().track.pose, home);
  const third = installWheel(od, 'new', 'side');
  engine.changeMode(false, [{ ...field, odometry: third }]);
  assert.deepEqual(engine.snapshot().track.pose, home);
  engine.addCounts({ E3: 560 });
  close(engine.snapshot().track.pose.x, home.x - mm / Math.SQRT2);
  close(engine.snapshot().track.pose.y, home.y - mm / Math.SQRT2);
  engine.changeMode(false, [{ ...field, odometry: removeWheel(third, 'side') }]);
  engine.addCounts({ E3: 560 });
  assert.deepEqual(engine.snapshot().track.pose, home);
});
test('custom wheel ports survive a profile round trip, work on the first simulated step and accept manual counts', () => {
  const cfg = { ...od, left: model.wheel('  Левый / 1  '), right: model.wheel('07'), side: model.wheel('Ось:3') };
  const field = { ...model.fieldDefaults(), odometry: cfg };
  const panel = readProfile(exportProfile(sections.singleSection([field])));
  const saved = model.getField(panel.modules).odometry;
  assert.deepEqual(saved, model.cleanWheels(cfg));
  assert.deepEqual(model.mountedPorts(saved), ['Левый / 1', '07', 'Ось:3']);
  const engine = new Controller(model.defaultBoard());
  engine.changeMode(false, panel.modules);
  const home = engine.snapshot().track.pose;
  engine.addCounts({ 'Левый / 1': 560, '07': 560 });
  close(engine.snapshot().track.pose.x, home.x - mm / Math.SQRT2);
  close(engine.snapshot().track.pose.y, home.y + mm / Math.SQRT2);
  engine.addCounts({ 'Ось:3': 560 });
  close(engine.snapshot().track.pose.y, home.y);
  assert.equal(engine.snapshot().data.encoders['Ось:3'], 560);
  assert.equal(valuesOf(engine.snapshot().data)['Ось:3'], 560);
  assert.equal(parsePacket('{"encoders":{"Ось:3":120}}').encoders['Ось:3'], 120);
  assert.equal(valuesOf({sensors:{ S1: 11 }, rpm:{}, encoders:{ S1: 500 }}).S1, 11);
  for (const bad of [{ channel: '07 ' }, { channel: '   ' }, { channel: 'x'.repeat(41) }, { diameter: 0 }, { ticks: -1 }]) {
    const invalid = { ...field, odometry: { ...cfg, left: { ...cfg.left, ...bad } } };
    assert.ok(model.validateModule(invalid));
    assert.throws(() => readBoard([invalid]));
  }
});
test('wheel drop targets cover the openings, tolerate a small miss, and reject drops outside the chassis', () => {
  for (const width of [276, 320, 379, 527, 596, 597, 638, 702]) {
    const layout = wheelLayout(width);
    for (const slot of model.wheelSlots) {
      const {left, top, width: w, height: h} = layout.slots[slot];
      for (const x of [left-5, left+w/2, left+w+5]) for (const y of [top-5, top+h/2, top+h+5]) {
        assert.equal(wheelTarget(layout, x, y), slot);
      }
    }
    const { left, top, width: w, height: h } = layout.tray;
    assert.equal(wheelTarget(layout, left+w/2, top+h/2), undefined);
    assert.equal(wheelTarget(layout, -10, -10), undefined);
    assert.equal(wheelTarget(layout, width+20, 200), undefined);
  }
});
test('forward, reverse, heading, roll and in-place turn', () => {
  const forward = integrate(empty, od, { E1: 560, E2: 560 }, zero);
  close(forward.y, -mm); close(forward.x, 0);
  const backward = integrate(forward, od, zero, { E1: 560, E2: 560 });
  close(backward.y, 0);
  const right = integrate({ ...empty, angle: Math.PI / 2 }, od, { E1: 560, E2: 560 }, zero);
  close(right.x, mm); close(right.y, 0);
  const spin = integrate(empty, od, { E1: 560, E2: -560 }, zero);
  close(spin.angle, 2 * mm / od.track); close(spin.x, 0); close(spin.y, 0);
});
test('finite-radius integration uses an arc, not a straight chord of the same length', () => {
  const n = Math.PI / 2 * od.track / mm * 560;
  const pose = integrate(empty, od, { E1: n, E2: 0 }, zero);
  close(pose.angle, Math.PI / 2); close(pose.x, od.track / 2); close(pose.y, -od.track / 2);
});
test('independent wheel calibration, reverse counts, selectable ports and perpendicular offset', () => {
  const cfg = { ...od, left: { ...od.left, channel: 'E8', ticks: 1120, inverted: true }, right: { ...od.right, channel: 'E6' } };
  const pose = integrate(empty, cfg, { E8: -1120, E6: 560 }, { E8: 0, E6: 0 });
  close(pose.y, -mm); close(pose.angle, 0);
  const lateral = { ...od, side: model.wheel('E3'), offset: 75 };
  const slide = integrate(empty, lateral, { ...zero, E3: 560 }, zero);
  close(slide.x, mm); close(slide.y, 0);
  const turn = 2 * mm / od.track;
  const spin = integrate(empty, lateral, { E1: 560, E2: -560, E3: 560 * 75 * turn / mm }, zero);
  close(spin.x, 0); close(spin.y, 0);
  const f = model.fieldDefaults();
  assert.ok(model.validateModule({ ...f, odometry: { ...od, right: od.left } }));
});
test('missing samples, enabling and re-zeroing cannot create false jumps', () => {
  const f = { ...model.fieldDefaults(), odometry: od };
  const first = resetTrack(f);
  const base = advanceTrack(first, od, { E1: 10000, E2: -90000 });
  assert.deepEqual(first.pose, base.pose);
  const gap = advanceTrack(base, od, { E1: 80 });
  assert.deepEqual(gap.missing, ['E2']);
  const resume = advanceTrack(gap, od, zero);
  assert.deepEqual(resume.pose, base.pose);
  const frozen = advanceTrack(resume, { ...od, enabled: false }, { E1: 560, E2: 560 });
  assert.equal(frozen, resume);
  assert.equal(advanceTrack(resume, od, zero), resume);
});
test('signed motor limits, group ratios, BLDC minimum and encoder simulation', () => {
  const dc = model.makeModule('dc');
  dc.motors[1].limit = 70;
  dc.motors[1].reverse = true;
  const values = setMotor({}, dc, 0, 150, true);
  assert.deepEqual(values, { M1: 100, M2: 70 });
  assert.equal(outputs([dc], values).M2, -70);
  const bl = model.makeModule('bldc');
  assert.equal(setMotor({}, bl, 0, -100, false).B1, 0);
  const sim = new Simulator();
  const read = sim.read([dc], values, 0.1);
  assert.equal(read.encoders.E1, 168);
  assert.equal(read.encoders.E2, -118);
  assert.equal(read.rpm.M1, 180);
});
test('typed ports round-trip with the old motor settings and reject blank or repeated addresses', () => {
  const dc = model.makeModule('dc'), bl = model.makeModule('bldc');
  Object.assign(dc.motors[0], { port: '  Привод / 1  ', name: ' Левый ', limit: 75, reverse: true });
  bl.motors[0].port = 'CAN:2-A';
  bl.motors[1].port = '09';
  const file = exportProfile(sections.singleSection([dc, bl]));
  const restored = readProfile(file).modules;
  assert.deepEqual(restored[0].motors[0], { name: 'Левый', port: 'Привод / 1', limit: 75, reverse: true, encoder: 'E1' });
  assert.deepEqual(restored[1].motors.map(d => d.port), ['CAN:2-A', '09']);
  for (const invalid of ['', '   ', 'CAN:2-A ', ' M2', 'a'.repeat(model.motorPortLength + 1), 'A\nB']) {
    bl.motors[1].port = invalid;
    assert.ok(model.boardIssue([dc, bl]));
    assert.throws(() => readBoard([dc, bl]));
  }
});

test('renaming ports preserves simulated wheel motion, independent control, linking and stop', () => {
  const board = model.defaultBoard();
  const dc = board.find(m => m.kind === 'dc'), bl = board.find(m => m.kind === 'bldc');
  const expected = new Simulator().read(board, { M1: 50, M2: 50 }, 0.1);
  dc.motors[0].port = 'L-7';
  dc.motors[1].port = '8';
  bl.motors[0].port = 'Шина 1:вал';
  const controller = new Controller(board);
  controller.toggleLink(dc);
  controller.set(dc, 0, 50);
  controller.set(bl, 0, 1500);
  const commands = controller.snapshot().commands;
  assert.equal(commands['L-7'], 50);
  assert.equal(commands['8'], 50);
  assert.equal(commands.B2, 0);
  const sample = new Simulator().read(board, commands, 0.1);
  assert.deepEqual(sample.encoders, expected.encoders);
  close(sample.sensors.speed, expected.sensors.speed);
  assert.equal(sample.rpm['Шина 1:вал'], 1500);
  const frame = JSON.parse(drivePacket(board, commands, false));
  assert.deepEqual(frame.dc, { 'L-7': 50, '8': 50 });
  assert.equal(frame.bldc['Шина 1:вал'], 1500);
  controller.halt(true);
  for (const port of ['L-7', '8', 'Шина 1:вал']) assert.equal(controller.snapshot().commands[port], 0);
  controller.changeMode(true);
  const changed = model.makeModule('bldc');
  changed.motors[0].port = 'ESC/R';
  controller.changeMode(false, [changed]);
  assert.equal(controller.snapshot().commands['ESC/R'], 0);
});

test('arbitrary motor ports cannot overwrite sensor or encoder readings', () => {
  const bl = model.makeModule('bldc');
  bl.motors[0].port = 'battery';
  bl.motors[1].port = 'E1';
  const sample = new Simulator().read([bl], { battery: 1200, E1: 3600 }, 0.1);
  const readings = valuesOf(sample);
  assert.equal(readings.battery, sample.sensors.battery);
  assert.equal(readings.E1, 0);
  assert.equal(readings[model.rpmSource('battery')], 1200);
  assert.equal(readings[model.rpmSource('E1')], 3600);
  const sensors = model.makeModule('sensors');
  sensors.meters = model.signalsFor([bl]).filter(s => s.source === model.rpmSource('E1'));
  assert.equal(sensors.meters.length, 1);
  assert.deepEqual(readBoard([bl, sensors]), [bl, sensors]);
  const raw = parsePacket(JSON.stringify({ rpm: { 'Мотор 1': 125, '09': 400, 'bad': 'oops' } }));
  assert.deepEqual(raw.rpm, { 'Мотор 1': 125, '09': 400 });
});

test('new motors get unique defaults after renames or exhausting the original port list', () => {
  const dc = model.makeModule('dc');
  dc.motors[0].port = 'left';
  const drive = model.nextMotor([dc], 'dc');
  assert.equal(drive.port, 'M1');
  assert.equal(drive.encoder, 'E3');
  const board = [];
  for (let i = 0; i < 5; i++) board.push(model.makeModule('bldc', board));
  assert.equal(board.at(-1).motors[0].port, 'B9');
  assert.deepEqual(readBoard(board), board);
});

test('stop latch, editor and resume always start with neutral outputs', () => {
  const board = model.defaultBoard();
  const engine = new Controller(board);
  const group = board.find(m => m.kind === 'dc');
  engine.set(group, 1, 60);
  assert.equal(engine.snapshot().commands.M2, 60);
  engine.halt(true);
  engine.set(group, 1, 50);
  assert.equal(engine.snapshot().commands.M2, 0);
  engine.release();
  engine.changeMode(true);
  engine.set(group, 1, 80);
  assert.equal(engine.snapshot().commands.M2, 0);
  engine.changeMode(false, board);
  assert.equal(engine.snapshot().commands.M2, 0);
});

test('default build stays in simulation, including if a transport is offered', () => {
  const engine = new Controller(model.defaultBoard());
  let closed = false;
  const fake = { kind: 'BLE', close: () => { closed = true; }, send: assert.fail, listen: assert.fail };
  engine.connect(fake, { sensors: {}, encoders: {}, rpm: {} });
  engine.arm();
  assert.ok(closed);
  assert.equal(engine.snapshot().link, undefined);
  assert.equal(engine.snapshot().armed, false);
  assert.ok(engine.snapshot().data.sensors.battery > 0);
});
test('simulator injects custom and built-in readings and resets counts and overrides', () => {
  const engine = new Controller(model.defaultBoard());
  engine.setSensor('battery', 10.77);
  engine.setSensor('pressure', 156.5);
  engine.setSensor('E1', 42);
  engine.tick();
  assert.equal(engine.snapshot().data.sensors.pressure, 156.5);
  assert.equal(engine.snapshot().data.sensors.battery, 10.77);
  assert.equal(engine.snapshot().data.encoders.E1, 0);
  engine.addCounts({ E1: 118 });
  engine.resetSimulator();
  assert.deepEqual(engine.manualSensors, {});
  assert.equal(engine.snapshot().data.encoders.E1, 0);
  assert.equal(engine.snapshot().track.pose.x, 2700);
});
test('typed sensor ports survive editing and profile transfer without changing display options', () => {
  const panel = sections.defaultWorkspace();
  const sensors = panel.modules.find(m => m.kind === 'sensors');
  const template = { ...sensors.meters[0], name: ' Давление ', unit: 'кПа', view: 'bar', min: -10, max: 150 };
  const ports = ['09', '9', 'I2C-1', 'Вход 2', 'CAN:3/12', 'x'.repeat(40), '09', 'rpm:01', 'sensor:12'];
  sensors.meters = ports.map(port => model.cleanMeter({ ...template, source: model.sourceForPort(' ' + port + ' ', panel.modules) }, panel.modules));
  const saved = readProfile(exportProfile(panel)).modules.find(m => m.kind === 'sensors');
  assert.deepEqual(saved.meters.map(m => model.meterPort(m.source)), ports);
  for (const meter of saved.meters) assert.deepEqual(meter, { ...template, name: 'Давление', source: meter.source });
  for (const source of ['', '   ', 'S\n3', 'x'.repeat(41)]) {
    const invalid = { ...sensors, meters: [{ ...template, source }] };
    assert.match(model.validateModule(invalid), /порт устройства/);
    assert.throws(() => readBoard([invalid]));
  }
});

test('new sensor port suggestions skip occupied inputs and work even with an empty row', () => {
  const board = model.defaultBoard();
  const group = board.find(m => m.kind === 'sensors');
  assert.deepEqual(group.meters.map(m => m.source), ['S1', 'S2', 'S3']);
  group.meters[0].source = 'battery';
  const fourth = model.nextMeter(board, group);
  assert.equal(fourth.source, 'S4');
  board.find(m => m.kind === 'dc').motors[0].port = 'S5';
  group.meters.push(fourth, { ...fourth, source: '' });
  assert.equal(model.nextMeter(board, group).source, 'S6');
});

test('simulator readings, history and incoming telemetry use the exact device port', () => {
  const simulator = new Simulator();
  const ports = ['09', '9', 'S1', 's1', 'I2C-1', 'Вход 2', 'CAN:3/12', 'toString', 'constructor', '__proto__', 'rpm:L', 'sensor:X'];
  const data = Object.fromEntries(ports.map((port, i) => [port, 100 + i]));
  for (const port of ports) simulator.setSensor(port, data[port]);
  const sample = simulator.read([], {}, 0);
  const incoming = parsePacket(JSON.stringify({ sensors: { ...data, '': 17, nope: 'NaN' }, rpm: { L: 42 } }));
  assert.deepEqual(incoming.sensors, data);
  const history = addHistory(addHistory({}, sample), incoming);
  for (const port of ports) {
    const source = model.sourceForPort(port, []);
    assert.equal(model.meterPort(source), port);
    assert.equal(valuesOf(sample)[source], data[port]);
    assert.equal(valuesOf(incoming)[source], data[port]);
    assert.deepEqual(historyFor(history, source), [data[port], data[port]]);
    simulator.setSensor(port, null);
  }
  assert.equal(valuesOf(incoming)[model.rpmSource('L')], 42);
  assert.deepEqual(historyFor({}, 'constructor'), []);
  const cleared = simulator.read([], {}, 0);
  for (const [port, name] of model.simulatorPorts) assert.equal(cleared.sensors[port], cleared.sensors[name]);
  assert.equal(cleared.sensors['09'], undefined);
});

test('named motor and encoder ports bind automatically and old sensor and RPM sources remain readable', () => {
  const bl = model.makeModule('bldc');
  bl.motors[0].port = 'Шина 1:вал';
  bl.motors[1].port = 'E1';
  const sensors = model.makeModule('sensors');
  const old = ['battery', 'temperature', 'distance', 'pressure', 'E1', 'B1', 'rpm:E1', 'rpm:Шина 1:вал'];
  sensors.meters = old.map(source => ({ ...sensors.meters[0], source }));
  assert.deepEqual(readBoard([bl, sensors]), [bl, sensors]);
  const sim = new Simulator();
  sim.setSensor('pressure', 3.25);
  sim.add({ E1: 87 });
  const values = valuesOf(sim.read([bl], { 'Шина 1:вал': 1400, E1: 2300 }, 0));
  assert.ok(old.every(source => Number.isFinite(values[source])));
  assert.equal(values[model.sourceForPort('Шина 1:вал', [bl])], 1400);
  assert.equal(values[model.sourceForPort('E1', [bl])], 87);
  assert.equal(values['rpm:E1'], 2300);
  assert.equal(model.meterPort('rpm:Шина 1:вал'), 'Шина 1:вал');
  const first = { ...sensors, meters: [{ ...sensors.meters[0], source: 'Шина 1:вал' }] };
  assert.equal(readBoard([first, bl])[0].meters[0].source, 'rpm:Шина 1:вал');
  assert.equal(first.meters[0].source, 'Шина 1:вал');
});

test('turn and strafe controls use the selected channels, signs and offset', () => {
  const cfg = { ...od, left: { ...od.left, channel: 'E6', inverted: true }, side: model.wheel('E5'), offset: -18 };
  const baseline = { E6: 0, E2: 0, E5: 0 };
  const counts = motionCounts(cfg, 0, 15);
  assert.ok(counts.E6 < 0 && counts.E2 < 0 && counts.E5 < 0);
  const turn = integrate(empty, cfg, counts, baseline);
  close(turn.angle * 180 / Math.PI, 15, 0.15); close(turn.x, 0, 0.4); close(turn.y, 0, 0.4);
  const slide = integrate(empty, cfg, motionCounts(cfg, 0, 0, 300), baseline);
  close(slide.x, 300, 0.3); close(slide.y, 0);
});
test('grid fits standard iPads and stays collision-free after changes', () => {
  for (const [w, h] of [[992, 680], [1162, 748], [1318, 793], [785, 1080], [350, 690]]) {
    let board = model.defaultBoard();
    const initial = arrange(board, w, h, false);
    if (w >= 940) assert.ok(initial.height <= h);
    for (let i = 0; i < 10; i++) {
      board = model.move(board, i % 6, (i + 2) % 6);
      board[0] = { ...board[0], span: [4, 6, 8, 12][i % 4] };
      const layout = arrange(board, w, h, i % 2 === 0);
      for (const b of layout.boxes) {
        assert.ok(b.x >= 0 && b.x + b.width <= w + 0.1);
        assert.ok(b.y + b.height <= layout.height + 0.1);
        assert.ok(!layout.boxes.some(other => other !== b && other.x < b.x + b.width && b.x < other.x + other.width &&
          other.y < b.y + b.height && b.y < other.y + other.height));
      }
    }
  }
});
test('transport accepts numeric telemetry only, including fragmented BLE packets', () => {
  assert.equal(parsePacket('no json'), null);
  assert.equal(parsePacket('{"sensors":{"v":"7"}}'), null);
  assert.equal(parsePacket('{"encoders":{"E1":1e9999}}'), null);
  const list = [];
  const input = lines(s => list.push(parsePacket(s)));
  input(Buffer.from('{"encoders":{"E1":3'));
  input(Buffer.from('00}}\r\n{"sensors":{"battery":12.3}}\n'));
  assert.equal(list.length, 2);
  assert.equal(list[0].encoders.E1, 300);
  assert.equal(list[1].sensors.battery, 12.3);
  assert.equal(JSON.parse(drivePacket(model.defaultBoard(), { M1: 50 }, true)).dc.M1, 0);
});
test('link requires explicit arming and recent telemetry, times out to a latched stop', async () => {
  const board = model.defaultBoard();
  const engine = new Controller(board, true);
  const sent = [];
  let closed = false;
  const session = await handshake('Wi-Fi', 'local', new AbortController().signal, sink => {
    sink.receive('{"encoders":{"E1":15,"E2":15}}');
    return { send: text => sent.push(JSON.parse(text)), close: () => { closed = true; } };
  });
  engine.connect(session.link, session.first);
  const group = board.find(m => m.kind === 'dc');
  engine.set(group, 0, 100);
  engine.tick();
  assert.equal(sent.length, 0);
  engine.arm();
  engine.set(group, 0, 50);
  engine.tick();
  assert.equal(sent.at(-1).dc.M1, 50);
  engine.tick(Date.now() + 1800);
  assert.equal(sent.at(-1).type, 'stop');
  assert.equal(sent.at(-1).dc.M1, 0);
  assert.equal(engine.snapshot().stop, true);
  assert.ok(closed);
  engine.tick();
  assert.deepEqual(engine.snapshot().data.sensors, {});
});
test('cancelled handshakes close the transport and ignore delayed telemetry', async () => {
  const job = new AbortController();
  let incoming;
  let closed = false;
  const promise = handshake('BLE', 'test', job.signal, sink => {
    incoming = sink.receive;
    return { close: () => { closed = true; } };
  });
  job.abort();
  incoming('{"encoders":{"E1":1}}');
  await assert.rejects(promise, /отменено/);
  assert.ok(closed);
});
test('BLE queue discards intermediate speeds while a write is in progress', async () => {
  const transmitted = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const send = writer(async bytes => { transmitted.push(Buffer.from(bytes).toString()); await gate; },
    { closed: () => false, fail: assert.fail });
  send('first'); send('stale'); send('stop');
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(transmitted, ['first\n', 'stop\n']);
});
test('a saved v1 array and old isometric profile migrate to one top-down screen', () => {
  const board = model.defaultBoard();
  model.getField(board).view = 'iso';
  const file = readProfile(JSON.stringify({version: 1, modules: board}));
  assert.deepEqual(file, readWorkspace(board));
  assert.equal(file.sections.length, 1);
  assert.equal(model.getField(file.modules).view, 'plan');
  assert.equal(model.getField(sections.screenBoard(file)).view, 'plan');
  assert.equal(sections.screenBoard(file).length, board.length);
  assert.equal(readWorkspace([]).sections.length, 1);
});
test('saving screen edits keeps position and counts, while changing the start or calibration restores the start pose', () => {
  const original = sections.defaultWorkspace();
  model.getField(original.modules).odometry = withPair();
  const engine = new Controller(original.modules);
  engine.addCounts({E1: 560, E2: 560});
  const moving = engine.snapshot().track;
  assert.notEqual(moving.pose.x, 2700);
  engine.changeMode(true);
  const draft = sections.putSection(original, {...sections.blankSection(original), title:'Датчики'});
  const after = readWorkspace(draft);
  const field = model.getField(after.modules);
  field.title = 'Вид сверху';
  field.showTower = false;
  engine.changeMode(false, after.modules);
  assert.deepEqual(engine.snapshot().track, moving);
  engine.addCounts({E1: 560, E2: 560});
  close(engine.snapshot().track.pose.x, 2700 + 2 * (moving.pose.x - 2700));
  const changed = model.setStartCell(field, 'B5');
  engine.changeMode(false, model.replaceModule(after.modules, changed));
  close(engine.snapshot().track.pose.x, 900);
  close(engine.snapshot().track.pose.y, 2700);
  close(engine.snapshot().track.pose.angle, Math.PI / 4);
  engine.addCounts({E1: 280, E2: 280});
  const calibrated = {...changed, odometry: {...changed.odometry, left: {...changed.odometry.left, diameter: 90}}};
  engine.changeMode(false, model.replaceModule(after.modules, calibrated));
  close(engine.snapshot().track.pose.x, 900);
  assert.equal(engine.snapshot().track.previous.E1, 1400);
});
test('screens share data, keep separate geometry and order, and survive import/export', () => {
  const initial = sections.defaultWorkspace();
  let panel = sections.putSection(initial, {...sections.blankSection(initial), title:'Моя карта'}, 1);
  const added = panel.active;
  assert.equal(panel.sections[1].id, added);
  assert.deepEqual(sections.screenBoard(panel), []);
  const field = model.getField(initial.modules);
  panel = sections.putModule(panel, {...field, span:8, alliance:'red'});
  panel = sections.putModule(panel, initial.modules.find(m => m.kind === 'sensors'));
  panel = sections.reorderCards(panel, 1, 0);
  assert.equal(sections.screenBoard(panel)[0].kind, 'sensors');
  assert.equal(model.getField(sections.screenBoard(panel)).span, 8);
  const original = sections.selectSection(panel,'main');
  assert.equal(model.getField(sections.screenBoard(original)).span, 6);
  assert.equal(model.getField(sections.screenBoard(original)).alliance,'red');
  assert.equal(model.getField(initial.modules).alliance,'blue');
  const moved = sections.putModule(original, original.modules.find(m => m.kind === 'dc'), added);
  assert.equal(moved.active,added);
  assert.ok(!sections.screenBoard(sections.selectSection(moved,'main')).some(m=>m.kind==='dc'));
  assert.ok(sections.screenBoard(moved).some(m=>m.kind==='dc'));
  const roundTrip = readProfile(exportProfile(moved));
  assert.deepEqual(roundTrip, moved);
  const removed = sections.removeSection(roundTrip,added);
  assert.ok(model.getField(removed.modules));
  assert.ok(!removed.modules.some(m=>m.kind==='dc'));
  assert.equal(removed.active,'map');
  assert.deepEqual(sections.removeCard(original, field.id).modules, original.modules);
});
test('moving an active or inactive tab inserts it without changing its cards, layouts or the active screen', () => {
  let panel = sections.selectSection(sections.defaultWorkspace(), 'video');
  panel = sections.setArrangement(panel, 'landscape', { mode: 'manual', root: { axis: 'y', parts: [1, 0], weights: [.4, .6] } });
  panel = sections.setArrangement(panel, 'portrait', { mode: 'grid' });
  const [main, map, video] = panel.sections;
  const front = sections.reorderSections(panel, 2, 0);
  assert.deepEqual(front.sections.map(s => s.id), ['video', 'main', 'map']);
  assert.equal(front.modules, panel.modules);
  assert.equal(sections.currentSection(front), video);
  const back = sections.reorderSections(front, 1, 2);
  assert.equal(back.active, 'video');
  assert.equal(back.sections[0], video);
  assert.equal(back.sections[1], map);
  assert.equal(back.sections[2], main);
  assert.deepEqual(panel.sections, [main, map, video]);
  assert.deepEqual(readProfile(exportProfile(back)), back);
});
test('a tab drag is one undoable edit and invalid or unchanged indices leave history untouched', () => {
  const panel = sections.defaultWorkspace();
  const start = editorReducer(closedEditor, { type: 'start', panel });
  for (const [from, to] of [[1, 1], [-1, 0], [3, 0], [1, 3], [0, -1], [1.5, 0], [0, NaN]]) {
    const unchanged = sections.reorderSections(panel, from, to);
    assert.equal(unchanged, panel);
    assert.equal(editorReducer(start, { type: 'change', panel: unchanged }), start);
  }
  const moved = sections.reorderSections(panel, 0, 2);
  assert.deepEqual(moved.sections.map(s => s.id), ['map', 'video', 'main']);
  const changed = editorReducer(start, { type: 'change', panel: moved });
  assert.equal(changed.past.length, 1);
  const undone = editorReducer(changed, { type: 'undo' });
  assert.equal(undone.draft, panel);
  assert.equal(editorReducer(undone, { type: 'redo' }).draft, moved);
});
test('reject invalid tabs, duplicate titles and missing or repeated card references', () => {
  const panel=sections.singleSection(model.defaultBoard());
  const first=panel.sections[0];
  assert.equal(sections.removeSection(panel, first.id),panel);
  assert.throws(()=>readWorkspace({...panel,active:'unknown'}));
  assert.throws(()=>readWorkspace({...panel,sections:[]}));
  assert.throws(()=>readWorkspace({...panel,sections:[first, {...first,id:'s',title:' ПУЛЬТ '}]}));
  assert.throws(()=>readWorkspace({...panel,sections:[{...first,cards:[...first.cards,first.cards[0]]}]}));
  assert.throws(()=>readWorkspace({...panel,sections:[{...first,cards:[...first.cards,{...first.cards[0],id:'unknown'}]}]}));
});
test('single-screen layout fits every card even in a short preview, editor or portrait window', () => {
  for (const [w,h] of [[586,610],[967,540],[780,953],[1280,662],[323,468],[414,192],[1610,900]]) {
    let board=model.defaultBoard();
    for(let i=0;i<20;i++) {
      if(i % 3===1)board.push(model.makeModule('sensors',board));
      const layout=arrange(board,w,h,i%2===0);
      assert.equal(layout.boxes.length,board.length);
      assert.ok(layout.scale>0 && layout.scale<=1);
      assert.ok(layout.height<=h);
      for (const b of layout.boxes) {
        assert.ok(b.x>=0 && b.y>=0 && b.width>0 && b.height>0);
        assert.ok(b.x+b.width<=w+0.001 && b.y+b.height<=h+0.001);
        assert.ok(!layout.boxes.some(other=>other!==b&&other.x<b.x+b.width&&b.x<other.x+other.width&&other.y<b.y+b.height&&b.y<other.y+other.height));
      }
      board=model.move(board,(i+2)%board.length,i%board.length);
    }
    assert.deepEqual(arrange([model.fieldDefaults()],w,h,false).boxes[0],{x:0,y:0,width:w,height:h});
  }
});
test('a map with one or two motor panels fills the screen without an empty side strip', () => {
  const modules = model.defaultBoard();
  for (const groups of [['field','dc'], ['field','dc','bldc'], ['field','sensors']]) {
    const board = modules.filter(m => groups.includes(m.kind));
    const { boxes, gap } = arrange(board, 1194, 680, false);
    const field = boxes[0];
    close(field.x, 0);
    close(field.height, 680);
    for (const motor of boxes.slice(1)) {
      close(field.width + gap, motor.x);
      close(motor.x + motor.width, 1194);
    }
    close(boxes.at(-1).y + boxes.at(-1).height, 680);
  }
});

test('drag preview matches the committed arrangement for every source and destination, including size changes', () => {
  const panel = sections.defaultWorkspace();
  const board = sections.screenBoard(panel);
  const before = JSON.stringify(panel);
  for (const [width, height] of [[1162, 683], [788, 1045], [587, 656], [368, 565]]) {
    const base = arrange(board, width, height, true);
    for (const [from, source] of base.boxes.entries()) {
      assert.equal(previewMove(board, base, width, from, -1), base);
      assert.equal(previewMove(board, base, width, from, from), base);
      for (const [to, dest] of base.boxes.entries()) {
        const x = dest.x + dest.width / 2, y = dest.y + dest.height / 2;
        assert.equal(dropIndex(base, width, x, y, from), to);
        const preview = previewMove(board, base, width, from, to);
        const final = sections.screenBoard(sections.reorderCards(panel, from, to));
        const actual = arrange(final, width, height, true);
        assert.equal(preview.scale, actual.scale);
        assert.deepEqual(preview.boxes[from], actual.boxes[to]);
        for (const [i, mod] of final.entries()) {
          const index = board.findIndex(item => item.id === mod.id);
          assert.deepEqual(preview.boxes[index], actual.boxes[i]);
        }
        assert.equal(base.boxes[from], source);
      }
    }
  }
  assert.equal(JSON.stringify(panel), before);
});

test('gaps retain the last destination and off-screen releases cancel while the card stays in view', () => {
  const bounds = { width: 1162, height: 683 };
  const base = arrange(model.defaultBoard(), bounds.width, bounds.height, true);
  const [a, b] = base.boxes;
  const between = (a.x + a.width + b.x) / 2;
  assert.equal(dropIndex(base, bounds.width, between, 50, 0), 0);
  assert.equal(dropIndex(base, bounds.width, between, 50, 1), 1);
  for (const [x, y] of [[-2, 24], [5, -12], [1200, 51], [35, 690], [-55, -78]]) {
    assert.equal(dropIndex(base, bounds.width, x, y, 0), -1);
    for (const box of base.boxes) {
      const center = dragCenter(x, y, box, bounds);
      assert.ok(center.x >= box.width / 2 && center.x <= bounds.width - box.width / 2);
      assert.ok(center.y >= box.height / 2 && center.y <= bounds.height - box.height / 2);
    }
  }
  assert.deepEqual(dragCenter(492, 325, a, bounds), { x: 492, y: 325 });
});
