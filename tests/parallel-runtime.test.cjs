const test = require('node:test');
const assert = require('node:assert/strict');
const { Controller } = require('../.check/test-lib/controller');
const { suggestDevice } = require('../.check/test-lib/devices');
const { makeModule } = require('../.check/test-lib/model');
const { readStation } = require('../.check/test-lib/profile');
const { maxDepth } = require('../.check/test-lib/program/blocks');
const { programKey } = require('../.check/test-lib/program/runtime');
const { singleSection } = require('../.check/test-lib/sections');

const device = (kind, id, port, props = {}) => ({ ...suggestDevice([], kind), id, port, ...props });
const devices = [
  device('dc', 'left', 'M1'), device('dc', 'right', 'M2'), device('bldc', 'fan', 'B1'),
  device('servo', 'grip', 'SV1'), device('sensor', 'switch', 'Контакт'), device('sensor', 'battery', 'S1'),
  device('encoder', 'wheel', 'E1', { motorId: 'left' }), device('encoder', 'wheelR', 'E2', { motorId: 'right' }),
  device('encoder', 'rotor', 'E3', { motorId: 'fan' }),
];
const parallel = (id, ...branches) => ({ id, op: 'parallel', branches });
const repeat = (id, count, ...body) => ({ id, op: 'repeat', count, body });
const drive = (id, deviceId, value, seconds = 0, ramp = 0) =>
  ({ id, op: deviceId === 'fan' ? 'bldc' : 'dc', deviceId, value, seconds, ramp });
const servo = (id, angle, speed = 100, wait = true) => ({ id, op: 'servo', deviceId: 'grip', angle, speed, wait });
const wait = (id, seconds) => ({ id, op: 'wait', seconds });
const stop = (id, deviceId) => ({ id, op: 'stop', deviceId });
const until = (id, deviceId, value, timeout) => ({ id, op: 'until', deviceId, operator: '≥', value, timeout });
const choose = (id, body, otherwise = []) => ({ id, op: 'if', deviceId: 'switch', operator: '=', value: 1, body, otherwise });
const near = (x, expected) => assert.ok(Math.abs(x - expected) < 1e-6, x + ' != ' + expected);

function station(blocks, other) {
  const programs = [{ id: 'main', title: 'Основная', blocks }];
  if (other) programs.push({ id: 'other', title: 'Другая', blocks: other });
  const card = { ...makeModule('program'), programs };
  const p = readStation({ ...singleSection([card]), devices });
  const c = new Controller(p.modules, false, p.devices);
  let now = 0;
  c.tick(now);
  return {
    c, state: c.snapshot,
    run(id = 'main') { assert.equal(c.runProgram(card.id, id), true); },
    progress(id = 'main') { return c.snapshot().programs.get(programKey(card.id, id)); },
    advance(ms) { c.tick(now += ms); },
  };
}

test('branches start together, share one program clock, and join only after the longest finishes', () => {
  const { run, state, advance, progress } = station([
    parallel('move', [drive('a', 'left', 50, .2)], [drive('b', 'right', -100, .4)]),
    drive('after', 'fan', 1200, .1),
  ]);
  run();
  assert.equal(state().commands.M1, 50);
  assert.equal(state().commands.M2, -100);
  assert.equal(state().programs.size, 1);
  assert.deepEqual([...state().owners.values()], Array(3).fill('program:main'));
  advance(100);
  assert.equal(progress().blockId, 'move');
  near(progress().elapsed, .1);
  near(progress().fraction, (.5 + .25) / 2);
  near(progress().overall, .1875);
  assert.deepEqual(state().data.encoders, { E1: 84, E2: -168, E3: 0 });
  advance(100);
  assert.equal(state().commands.M1, 0);
  assert.equal(state().commands.M2, -100);
  assert.equal(state().commands.B1, 0);
  near(progress().fraction, .75);
  advance(200);
  assert.equal(progress().blockId, 'after');
  near(progress().overall, .5);
  assert.equal(state().commands.M2, 0);
  assert.equal(state().commands.B1, 1200);
  assert.deepEqual(state().data.encoders, { E1: 168, E2: -672, E3: 0 });
  advance(100);
  assert.equal(progress().status, 'done');
  near(progress().elapsed, .5);
  assert.equal(state().owners.size, 0);
});

test('parallel ramps and short pulses respect their own boundaries across irregular UI updates', () => {
  for (const frames of [[250, 150], [77, 104, 119, 100], [100, 100, 100, 100]]) {
    const s = station([
      wait('before', .1),
      parallel('group',
        [drive('a', 'left', 100, .05, .1)],
        [drive('b', 'fan', 2400, .05, .15)],
        [servo('angle', 105)],
        [wait('later', .1), drive('pulse', 'right', -40, .025, .025)]),
      wait('after', .1),
    ]);
    const clock = station([wait('reference', .4)]);
    s.run();
    clock.run();
    frames.forEach(s.advance);
    frames.forEach(clock.advance);
    assert.equal(s.progress().status, 'done');
    near(s.progress().elapsed, .4);
    near(s.state().data.sensors.S1, clock.state().data.sensors.S1);
    assert.equal(s.state().data.servos.SV1, 105);
    assert.deepEqual(s.state().data.encoders, { E1: 168, E2: -25, E3: 2800 });
  }
});

test('a repeated parallel block rebuilds its nested branches, rechecks if and never moves progress backwards', () => {
  const s = station([repeat('outside', 2, parallel('both',
    [choose('choice', [parallel('inside', [drive('out', 'left', 50, .1)], [servo('raise', 105, 150)])],
      [drive('back', 'left', -50, .1)])],
    [repeat('pulses', 2, drive('right', 'right', 100, .05))],
    [drive('fan', 'fan', 1500, .1)],
  ))]);
  s.c.setSensor('Контакт', 1);
  s.run();
  let last = 0;
  for (let i = 1; i <= 8; i++) {
    s.advance(25);
    if (i === 2) s.c.setSensor('Контакт', 0);
    const p = s.progress();
    assert.ok(p.overall >= last && p.overall <= 1);
    last = p.overall;
    if (i === 4) {
      assert.equal(p.iteration, '2 / 2');
      near(p.overall, .5);
      assert.equal(s.state().commands.M1, -50);
      assert.equal(s.state().data.encoders.E1, 84);
      assert.equal(s.state().data.servos.SV1, 105);
    }
  }
  assert.equal(s.progress().status, 'done');
  near(s.progress().elapsed, .2);
  near(s.state().data.encoders.E1, 0);
  assert.equal(s.state().data.encoders.E2, 336);
  assert.equal(s.state().data.encoders.E3, 2800);
});

test('a waiting branch reads a sibling encoder and a manual input can release another at the same instant', () => {
  const s = station([parallel('observe',
    [until('counts', 'wheel', 84, .1), drive('spin', 'fan', 1200, .1)],
    [drive('move', 'left', 50, .2)],
    [until('input', 'switch', 1, .3), servo('grip', 115)],
  )]);
  s.run();
  s.advance(100);
  assert.equal(s.state().commands.B1, 1200);
  assert.equal(s.state().data.servoTargets.SV1, 90);
  s.c.setSensor('Контакт', 1);
  assert.equal(s.state().data.servoTargets.SV1, 115);
  near(s.progress().elapsed, .1);
  s.advance(100);
  near(s.state().data.servos.SV1, 100);
  assert.equal(s.state().commands.M1, 0);
  assert.equal(s.state().commands.B1, 0);
  s.advance(150);
  near(s.progress().elapsed, .35);
  assert.equal(s.progress().status, 'done');
});

test('a sibling sees a ramp endpoint and a timed stop at the exact deadline regardless of branch order', () => {
  const motor = [drive('ramp', 'left', 50, .1, .1)];
  const observer = [
    until('atSpeed', 'left', 90, .1),
    { ...until('stopped', 'left', 0, .1), operator: '=' },
    drive('spin', 'fan', 1500, .1),
  ];
  for (const branches of [[motor, observer], [observer, motor]]) {
    const s = station([parallel('watch', ...branches)]);
    s.run();
    s.advance(100);
    assert.equal(s.state().data.rpm.M1, 90);
    assert.equal(s.progress().status, 'running');
    s.advance(100);
    assert.equal(s.state().data.rpm.M1, 0);
    assert.equal(s.state().commands.B1, 1500);
    s.advance(100);
    assert.equal(s.progress().status, 'done');
    near(s.progress().elapsed, .3);
  }
});

test('a short pulse can release a chain of sibling waits at the same instant even in reverse dependency order', () => {
  const first = [drive('left', 'left', 50, .01)];
  const second = [until('watchLeft', 'left', 90, .1), drive('right', 'right', 50, .01)];
  const third = [until('watchRight', 'right', 90, .1), drive('fan', 'fan', 1200, .01)];
  for (const branches of [[first, second, third], [third, second, first]]) {
    const s = station([parallel('start', ...branches)]);
    s.run();
    assert.equal(s.state().commands.B1, 1200);
    s.advance(100);
    near(s.progress().elapsed, .01);
    assert.equal(s.progress().status, 'done');
    assert.deepEqual(s.state().data.encoders, { E1: 8, E2: 8, E3: 112 });
  }
});

test('a wait can be satisfied by a new sibling command exactly at its timeout', () => {
  const s = station([parallel('start',
    [until('deadline', 'left', 90, .1), drive('spin', 'fan', 1200, .1)],
    [wait('before', .1), drive('go', 'left', 50, .1)],
  )]);
  s.run();
  s.advance(100);
  assert.equal(s.state().commands.B1, 1200);
  s.advance(100);
  near(s.progress().elapsed, .2);
  assert.equal(s.progress().status, 'done');
});

test('a retry starts with fresh branches and one shared input releases both waits without advancing time twice', () => {
  const s = station([parallel('observe',
    [until('first', 'switch', 1, .1), drive('left', 'left', 100, .1)],
    [until('second', 'switch', 1, .1), drive('right', 'right', 50, .1)],
  )]);
  s.run();
  s.advance(100);
  assert.equal(s.progress().status, 'error');
  assert.equal(s.state().owners.size, 0);
  s.run();
  assert.equal(s.progress().error, undefined);
  assert.equal(s.progress().elapsed, 0);
  s.advance(50);
  s.c.setSensor('Контакт', 1);
  assert.equal(s.state().commands.M1, 100);
  assert.equal(s.state().commands.M2, 50);
  near(s.progress().elapsed, .05);
  s.advance(100);
  near(s.progress().elapsed, .15);
  assert.equal(s.progress().status, 'done');
  assert.deepEqual(s.state().data.encoders, { E1: 168, E2: 84, E3: 0 });
});

test('every supported nesting level starts at the same instant and shares the innermost deadline', () => {
  let step = drive('inner', 'left', 50, .2);
  for (let depth = 1; depth <= maxDepth; depth++) {
    step = parallel('level' + depth, [step], [wait('delay' + depth, .1)]);
  }
  const s = station([step]);
  s.run();
  assert.equal(s.state().commands.M1, 50);
  s.advance(200);
  near(s.progress().elapsed, .2);
  assert.equal(s.progress().status, 'done');
  assert.equal(s.state().data.encoders.E1, 168);
});

test('a branch returning early leaves zero-duration motors and non-blocking servos active until the program ends', () => {
  const s = station([
    parallel('group', [drive('start', 'left', 50)], [servo('travel', 130, 100, false)], [wait('delay', .1)]),
    drive('after', 'right', 100, .1),
  ]);
  s.run();
  s.advance(100);
  assert.equal(s.state().commands.M1, 50);
  assert.equal(s.state().commands.M2, 100);
  near(s.state().data.servos.SV1, 100);
  s.advance(100);
  assert.equal(s.progress().status, 'running');
  assert.equal(s.state().commands.M1, 50);
  assert.equal(s.state().commands.M2, 0);
  near(s.progress().overall, .5);
  s.advance(200);
  assert.equal(s.progress().status, 'done');
  near(s.progress().elapsed, .4);
  assert.equal(s.state().data.servos.SV1, 130);
  assert.equal(s.state().data.encoders.E1, 336);
  assert.equal(s.c.hasMotion(), false);
});

test('the continuation can replace an asynchronous servo target and stop a held motor before it finishes', () => {
  const s = station([
    parallel('group', [drive('start', 'left', -50)], [servo('travel', 170, 100, false)], [wait('delay', .1)]),
    stop('brake', 'left'), servo('return', 90),
  ]);
  s.run();
  s.advance(100);
  assert.equal(s.state().data.servoTargets.SV1, 90);
  assert.equal(s.state().commands.M1, 0);
  s.advance(100);
  near(s.progress().elapsed, .2);
  assert.equal(s.progress().status, 'done');
  assert.equal(s.state().data.encoders.E1, -84);
});

test('pause freezes every nested branch, including ramps, and resumes the shared timeline without losing reservations', () => {
  const s = station([parallel('group',
    [parallel('inner', [drive('ramp', 'left', 80, .1, .2)], [servo('raise', 130)])],
    [drive('hold', 'right', 50)],
  )], [stop('conflict', 'left')]);
  s.run();
  s.advance(100);
  assert.equal(s.state().commands.M1, 40);
  const before = s.state().data;
  s.c.pauseProgram('program', 'main');
  s.advance(250);
  assert.equal(s.c.runProgram('program', 'other'), false);
  assert.equal(s.progress().status, 'paused');
  near(s.progress().elapsed, .1);
  assert.deepEqual(s.state().data.encoders, before.encoders);
  assert.deepEqual(s.state().data.servos, before.servos);
  assert.equal(s.state().commands.M1, 0);
  assert.equal(s.state().commands.M2, 0);
  s.c.pauseProgram('program', 'main');
  assert.equal(s.state().commands.M1, 40);
  assert.equal(s.state().commands.M2, 50);
  s.advance(100);
  assert.equal(s.state().commands.M1, 80);
  s.advance(200);
  assert.equal(s.progress().status, 'done');
  near(s.progress().elapsed, .4);
  assert.deepEqual(s.state().data.encoders, { E1: 269, E2: 336, E3: 0 });
  s.run('other');
  assert.equal(s.progress('other').status, 'done');
});

test('a nested timeout stops the entire failed program, reports the failing block and leaves another script running', () => {
  const s = station([
    parallel('outer',
      [drive('held', 'left', 50)],
      [parallel('nested', [servo('move', 150)], [until('timeout', 'switch', 1, .1)])],
      [drive('otherMotor', 'right', 70, .5)],
    ),
    drive('mustNotRun', 'left', 100, 1),
  ], [drive('independent', 'fan', 900, .3)]);
  s.run();
  s.run('other');
  s.advance(150);
  assert.equal(s.progress().status, 'error');
  assert.equal(s.progress().blockId, 'timeout');
  assert.match(s.progress().error, /Контакт/);
  near(s.progress().elapsed, .1);
  assert.equal(s.state().commands.M1, 0);
  assert.equal(s.state().commands.M2, 0);
  assert.equal(s.state().commands.B1, 900);
  assert.deepEqual([...s.state().owners], [['fan', 'program:other']]);
  s.advance(150);
  near(s.state().data.servos.SV1, 100);
  assert.equal(s.state().data.encoders.E1, 84);
  assert.equal(s.progress('other').status, 'done');
  assert.equal(s.c.hasMotion(), false);
});

test('an immediate failure prevents later branches and the continuation from dispatching', () => {
  const s = station([
    parallel('group', [drive('first', 'left', 50)], [choose('missing', [wait('wait', 1)])], [servo('later', 160)]),
    drive('after', 'right', 60, .1),
  ]);
  s.run();
  assert.equal(s.progress().status, 'error');
  assert.equal(s.progress().blockId, 'missing');
  assert.equal(s.progress().elapsed, 0);
  assert.equal(s.state().owners.size, 0);
  assert.equal(s.c.hasMotion(), false);
  s.advance(200);
  assert.equal(s.state().data.servos.SV1, 90);
  assert.deepEqual(s.state().data.encoders, { E1: 0, E2: 0, E3: 0 });
});

test('stop, emergency cancellation and edit mode cannot leave parallel branches running', () => {
  for (const reason of ['stop', 'emergency', 'edit']) {
    const s = station([parallel('group', [drive('held', 'left', 80)], [servo('move', 170)], [wait('later', .3)])]);
    s.run();
    s.advance(100);
    if (reason === 'stop') s.c.stopProgram('program', 'main');
    if (reason === 'emergency') s.c.halt(true);
    if (reason === 'edit') s.c.changeMode(true);
    assert.equal(s.progress().status, 'stopped');
    assert.equal(s.state().owners.size, 0);
    s.c.release();
    if (reason === 'edit') s.c.changeMode(false);
    s.advance(250);
    near(s.state().data.servos.SV1, 100);
    assert.equal(s.state().data.encoders.E1, 134);
    assert.equal(s.c.hasMotion(), false);
  }
});

test('a huge nested repeat yields without starving another branch of the same program', () => {
  const s = station([parallel('outer',
    [repeat('many', 9999, parallel('inner',
      [repeat('more', 9999, drive('hold', 'left', 10))], [stop('brake', 'grip')]))],
    [repeat('normal', 2, drive('pulse', 'right', 100, .05))],
  )]);
  s.run();
  s.advance(100);
  assert.equal(s.progress().status, 'running');
  assert.equal(s.state().data.encoders.E2, 168);
  assert.equal(s.state().commands.M2, 0);
  s.c.stopProgram('program', 'main');
  assert.equal(s.c.hasMotion(), false);
});
