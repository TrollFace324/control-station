const test = require('node:test');
const assert = require('node:assert/strict');
const { fieldDefaults, mountedPorts, wheel, validateModule, cleanWheels } = require('../.check/test-lib/model');
const { positions, addCell, canMoveCell, dropCell, moveCell, setPreset, displacedWheels, installed,
  slotAt, axle, slotsOf, defaultChassis, fitsPreset, chassisIssue } = require('../.check/test-lib/chassis');
const { installWheel, removeWheel, wheelLayout, wheelTarget, robotGeometry, positionTarget } = require('../.check/test-lib/wheels');
const { motionCounts, revolutionCounts } = require('../.check/test-lib/simulation');
const { readBoard, readProfile, exportProfile } = require('../.check/test-lib/profile');
const { singleSection } = require('../.check/test-lib/sections');
const { Controller } = require('../.check/test-lib/controller');
const { integrate, isTracking, sameTrackingSetup, advanceTrack, resetTrack } = require('../.check/test-lib/odometry');

const start = () => fieldDefaults().odometry;
const mapWith = odometry => ({ ...fieldDefaults(), odometry });
const mountAll = od => slotsOf(od.chassis).reduce((a, slot) => installWheel(a, 'new', slot), od);
const ports = od => mountedPorts(od).sort();
const origin = { x: 0, y: 0, angle: 0 };
const near = (a, b, d = 1e-8) => assert.ok(Math.abs(a - b) < d, a + ' expected ' + b);

test('old panels get a fresh three-opening chassis with all existing wheel data', () => {
  const full = mountAll(start());
  const old = { ...full, left: { ...full.left, diameter: 44.5, inverted: true }, offset: -94 };
  for (const key of ['chassis','leftRear','rightRear','leftFront','rightFront']) delete old[key];
  const loaded = readBoard([mapWith(old)])[0].odometry;
  assert.deepEqual(loaded, { ...start(), ...old });
  const a = readBoard([mapWith(old)])[0].odometry;
  a.chassis.cells.pop();
  assert.deepEqual(loaded.chassis, defaultChassis());
  const blank = setPreset(loaded, 0);
  assert.deepEqual(readBoard([mapWith(blank)])[0].odometry, blank);
  assert.equal(installWheel(blank, 'new', 'side'), blank);
  assert.equal(dropCell(blank, 'left'), blank);
  assert.equal(isTracking(blank), false);
});

test('moving an opening carries its module, while taking out a wheel leaves its opening available', () => {
  const full = mountAll(start());
  const custom = { ...full, left: { ...full.left, channel: 'Порт 2', diameter: 85, ticks: 1100, inverted: true } };
  const moved = moveCell(custom, 'left', 'leftRear');
  assert.equal(moved.leftRear, custom.left);
  assert.equal(moved.left, null);
  assert(!moved.chassis.cells.includes('left'));
  assert(isTracking(moved));
  assert.equal(installWheel(moved, 'right', 'left'), moved);
  assert.equal(canMoveCell(moved, 'leftRear', 'sideFront'), false);
  assert.equal(moveCell(moved, 'leftRear', 'sideFront'), moved);
  const switched = moveCell(moved, 'leftRear', 'right');
  assert.equal(switched.leftRear, moved.right);
  assert.equal(switched.right, moved.leftRear);
  assert.deepEqual(displacedWheels(moved, switched), []);
  const emptySeat = removeWheel(switched, 'right');
  assert(emptySeat.chassis.cells.includes('right'));
  assert(!isTracking(emptySeat));
  assert.equal(installWheel(emptySeat, 'new', 'right').right.channel, 'E4');
  const removed = dropCell(switched, 'leftRear');
  assert(!removed.chassis.cells.includes('leftRear'));
  assert.deepEqual(displacedWheels(switched, removed), [switched.leftRear]);
  assert.equal(removed.leftRear, null);
  assert(!isTracking(removed));
  assert.deepEqual(custom.chassis, defaultChassis());
});

test('one transverse module follows all three centre locations and disappears only with its seat or wheel', () => {
  const active = { ...mountAll(start()), offset: -88 };
  const back = addCell(active, 'sideRear');
  const front = moveCell(back, 'sideRear', 'sideFront');
  for (const od of [active, back, front]) {
    assert.equal(od.chassis.cells.filter(p => axle(p) === 'side').length, 1);
    assert.equal(od.side, active.side);
    assert.equal(od.offset, -88);
    assert.equal(motionCounts(od, 0, 0, 300).E3, 557);
    assert.deepEqual(readBoard([mapWith(od)])[0].odometry, od);
  }
  assert.equal(dropCell(front, 'sideRear'), front);
  const pair = dropCell(front, 'sideFront');
  assert(isTracking(pair));
  assert(!pair.side);
  assert.deepEqual(motionCounts(pair, 0, 0, 120), { E1: 0, E2: 0 });
  assert.equal(installWheel(pair, 'new', 'side'), pair);
  const newSite = addCell(pair, 'side');
  assert(!newSite.side);
  assert.equal(installWheel(newSite, 'new', 'side').side.channel, 'E3');
});

test('templates prefer existing mounts then the same rail, with precise displacement reporting', () => {
  const base = mountAll(start());
  const four = setPreset(base, 4);
  assert(fitsPreset(four.chassis, 4));
  assert.equal(four.leftFront, base.left);
  assert.equal(four.rightFront, base.right);
  assert.deepEqual(displacedWheels(base, four), [base.side]);
  const six = setPreset(mountAll(four), 6);
  assert.equal(six.leftFront, base.left);
  assert.equal(six.left, null);
  const seven = mountAll(addCell(six, 'sideFront'));
  assert.equal(new Set(ports(seven)).size, 7);
  const two = setPreset(seven, 2);
  assert.equal(two.left, seven.left);
  assert.equal(two.right, seven.right);
  assert.equal(displacedWheels(seven, two).length, 5);
  assert.equal(setPreset(two, 2), two);
  const none = setPreset(seven, 0);
  assert.equal(displacedWheels(seven, none).length, 7);
  assert.equal(ports(none).length, 0);
  assert(!isTracking(none));
});

test('all 256 legal chassis layouts retain modules, valid target geometry and left/right tracking rules', () => {
  const rails = positions.filter(p => axle(p) !== 'side');
  for (let mask = 0; mask < 64; mask++) for (const transverse of [null, 'side', 'sideRear', 'sideFront']) {
    const cells = rails.filter((_, n) => mask & (1 << n));
    if (transverse) cells.push(transverse);
    const built = cells.reduce(addCell, setPreset(start(), 0));
    const od = mountAll(built);
    assert.equal(chassisIssue(od), undefined);
    assert.equal(validateModule(mapWith(od)), undefined);
    assert.equal(new Set(ports(od)).size, cells.length);
    assert.equal(isTracking(od), cells.some(s => axle(s) === 'left') && cells.some(s => axle(s) === 'right'));
    assert.equal(!!od.side, !!transverse);
    const restored = readProfile(exportProfile(singleSection([mapWith(od)]))).modules[0].odometry;
    assert.deepEqual(restored, od);
    for (const from of cells) for (const to of positions) {
      const updated = moveCell(od, from, to);
      assert.equal(chassisIssue(updated), undefined);
      assert.deepEqual(ports(updated), ports(od));
      assert.equal(updated.chassis.cells.length, cells.length);
      if (canMoveCell(od, from, to)) assert.equal(updated[slotAt(to)], od[slotAt(from)]);
    }
    const layout = wheelLayout(700, od.chassis);
    assert.equal(Object.keys(layout.slots).length, cells.length);
    for (const p of cells) {
      const key = slotAt(p), box = layout.slots[key];
      assert.equal(wheelTarget(layout, box.left + box.width/2, box.top + box.height/2), key);
    }
  }
});

test('ordinary chassis proportions use a single drawing scale in both editors', () => {
  for (const [width, length] of [[300, 260], [320, 320], [300, 345], [320, 430], [475, 280]]) {
    for (const editing of [false, true]) {
      const body = robotGeometry({ ...defaultChassis(), width, length }, editing);
      near(body.width / body.height, width / length);
      const left = body.box('left'), right = body.box('right');
      near(left.left + left.width / 2 + right.left + right.width / 2, 380);
    }
  }
});

test('all outlines keep all touch targets inside the plate, distinct and reachable at both size limits', () => {
  const full = addCell(setPreset(start(), 6), 'sideFront');
  for (const shape of ['oval','box','cut']) for (const [width,length] of [[1,20000],[300,260],[400,400],[20000,1]]) {
    const body = { ...full.chassis, shape, width, length };
    const drawing = robotGeometry(body, true);
    for (const position of positions) {
      const a = drawing.box(position);
      assert(a.left >= 0 && a.top >= 0 && a.left + a.width <= 380 && a.top + a.height <= 320);
      for (const fx of [.01,.5,.99]) for (const fy of [.01,.5,.99]) {
        assert.equal(positionTarget(body, a.left + fx*a.width, a.top + fy*a.height), position);
      }
    }
    assert.equal(positionTarget(body,-1,50), undefined);
    for (const available of [278,375,520,684,702]) {
      const layout = wheelLayout(available, body);
      for (const [slot, box] of Object.entries(layout.slots)) {
        const { plate } = layout;
        assert(box.left >= plate.left && box.top >= plate.top);
        assert(box.left + box.width <= plate.left + plate.width);
        assert(box.top + box.height <= plate.top + plate.height);
        assert.equal(wheelTarget(layout, box.left + .95 * box.width, box.top + .05 * box.height), slot);
      }
    }
  }
});

test('invalid layouts, duplicate ports, calibration errors and hidden wheels fail validation', () => {
  const four = mountAll(setPreset(start(), 4));
  for (const patch of [{ shape: 'other' }, { width: 0 }, { length: 20001 }, { width: NaN }, { cells: ['unknown'] },
    { cells: ['left','left'] }, { cells: ['sideFront','sideRear'] }, { cells: ['side','sideRear'] }]) {
    assert.throws(() => readBoard([mapWith({ ...start(), chassis: { ...defaultChassis(), ...patch } })]));
  }
  for (const patch of [{left:wheel('xxx')}, {side:wheel('E3')}, {rightRear:{...four.leftFront}},
    {rightFront:wheel(' ')}, {rightFront:{...four.rightFront, ticks:0}}, {leftRear:{...four.leftRear, diameter:9999}}]) {
    const f = mapWith({ ...four, ...patch });
    assert.ok(validateModule(f));
    assert.throws(() => readBoard([f]));
  }
  const dirty = { ...four, leftFront: wheel('  Л-1  ') };
  assert.equal(cleanWheels(dirty).leftFront.channel, 'Л-1');
});

test('each rail averages travel in mm after independent calibration and inversion, ignoring empty openings', () => {
  const base = mountAll(setPreset(start(), 4));
  const od = { ...base,
    leftFront: { ...wheel('LF'), diameter: 80, ticks: 120, inverted: true },
    leftRear: { ...wheel('LR'), diameter: 40, ticks: 90 },
    rightFront: { ...wheel('RF'), diameter: 60, ticks: 60 },
    rightRear: null,
  };
  const prev = { LF: 0, LR: 0, RF: 0 };
  const pose = integrate(origin, od, { LF: -120, LR: 90, RF: 60 }, prev);
  near(pose.angle, 0);
  near(pose.y, -60*Math.PI);
  assert.deepEqual(revolutionCounts(od, 1), {LF:-120,LR:90,RF:60});
  assert.deepEqual(revolutionCounts(od, -1), {LF:120,LR:-90,RF:-60});
  const track = resetTrack(mapWith(od), prev);
  const missing = advanceTrack(track, od, {LF:-120,RF:60});
  assert.deepEqual(missing.missing, ['LR']);
  const recovered = advanceTrack(missing, od, {LF:-120,LR:90,RF:60});
  assert.deepEqual(recovered.pose, track.pose);
  const populated = mountAll(addCell(setPreset(start(), 6), 'sideRear'));
  const all = { ...populated, offset: -67.25 };
  const sample = motionCounts(all, 0, 90);
  assert.equal(Object.keys(sample).length, 7);
  const spin = integrate(origin, all, sample, Object.fromEntries(ports(all).map(k=>[k,0])));
  near(spin.angle, Math.PI/2, .002);
  near(spin.x, 0, .35); near(spin.y, 0, .35);
});

test('cosmetic changes and relocation along a rail keep the existing pose, changing rails resets the baseline', () => {
  const base = mountAll(start()), field = mapWith(base);
  const engine = new Controller([field]);
  engine.addCounts({E1:560,E2:560});
  const pose = engine.snapshot().track.pose;
  const changed = moveCell(base,'left','leftFront');
  const visual = mapWith({ ...changed, chassis:{...changed.chassis, shape:'oval', width:615} });
  assert.equal(sameTrackingSetup(field, visual), true);
  engine.changeMode(false,[visual]);
  assert.deepEqual(engine.snapshot().track.pose,pose);
  const swapped = moveCell(changed,'leftFront','right');
  assert.equal(sameTrackingSetup(visual,mapWith(swapped)), false);
  const more = installWheel(addCell(changed,'rightRear'),'new','rightRear');
  assert.equal(sameTrackingSetup(visual,mapWith(more)),false);
  assert.equal(installed(more,'right').length,2);
});
