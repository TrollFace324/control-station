const test = require('node:test');
const assert = require('node:assert/strict');
const { Controller } = require('../.check/test-lib/controller');
const { deviceModules, disconnectDevice, driveOutput, meterOutput, putDevice, suggestDevice } = require('../.check/test-lib/devices');
const { copyModule, makeModule } = require('../.check/test-lib/model');
const { exportProfile, readProfile, readStation } = require('../.check/test-lib/profile');
const { maxDepth, programIssue } = require('../.check/test-lib/program/blocks');
const { programKey } = require('../.check/test-lib/program/runtime');
const { singleSection } = require('../.check/test-lib/sections');
const { valuesOf } = require('../.check/test-lib/simulation');

const motor = { ...suggestDevice([], 'dc'), id: 'motor', port: 'Тяга 01' };
const brushless = { ...suggestDevice([], 'bldc'), id: 'fan' };
const axis = { ...suggestDevice([], 'servo'), id: 'axis', min: 10, max: 170, home: 90, speed: 60 };
const sensor = { ...suggestDevice([], 'sensor'), id: 'switch', port: 'Вход' };
const encoder = { ...suggestDevice([], 'encoder'), id: 'wheel', motorId: motor.id };
const devices = [motor, brushless, axis, sensor, encoder];
const script = (id, blocks, title = id) => ({ id, title, blocks });
const multi = (...programs) => ({ ...makeModule('program'), programs });
const program = (blocks, id = 'program') => ({ ...multi(script('p1', blocks, 'Программа 1')), id });
const panel = (...modules) => ({ ...singleSection(modules), devices });
const round = p => readProfile(exportProfile(p));
const dc = (value, seconds = 0, ramp = 0) => ({ id: 'dc', op: 'dc', deviceId: motor.id, value, seconds, ramp });
const fan = (value, seconds = 0, ramp = 0) => ({ id: 'fan', op: 'bldc', deviceId: brushless.id, value, seconds, ramp });
const servo = (angle, speed, wait = true) => ({ id: 'turn', op: 'servo', deviceId: axis.id, angle, speed, wait });
const wait = seconds => ({ id: 'wait', op: 'wait', seconds });
const stop = device => ({ id: 'stop', op: 'stop', deviceId: device.id });
const repeat = (count, body) => ({ id: 'loop', op: 'repeat', count, body });
const until = (device, value, timeout) => ({ id: 'until', op: 'until', deviceId: device.id, operator: '≥', value, timeout });
const branch = (device, value, body, otherwise = []) =>
  ({ id: 'if', op: 'if', deviceId: device.id, operator: '=', value, body, otherwise });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' != ' + expected);

// Use the simulator clock only. The first call establishes its baseline.
function station(p, start = 1000) {
  const c = new Controller(p.modules, false, p.devices);
  let now = start;
  c.tick(now);
  return {
    c, state: c.snapshot,
    advance(ms) { c.tick(now += ms); },
    run(id = 'program', scriptId) { assert.equal(c.runProgram(id, scriptId), true); },
    progress(id = 'program', scriptId = 'p1') { return c.snapshot().programs.get(programKey(id, scriptId)); },
  };
}

test('one button in the parallel example starts two motors together and waits for both branches before B1', () => {
  const saved = require('../docs/parallel.json');
  const panel = readStation(saved);
  assert.deepEqual(round(panel), saved);
  const card = panel.modules.find(m => m.kind === 'program');
  const [script] = card.programs;
  assert.equal(script.title, 'Два мотора');
  const { run, advance, progress, state } = station(panel);
  const tick = times => { for (let i = 0; i < times; i++) advance(100); };
  const commands = () => ['M1', 'M2', 'B1'].map(port => state().commands[port]);
  run(card.id, script.id);
  assert.deepEqual(commands(), [60, -40, 0]);
  tick(15);
  assert.deepEqual(commands(), [0, -40, 0]);
  tick(14);
  assert.deepEqual(commands(), [0, -40, 0]);
  tick(1);
  assert.deepEqual(commands(), [0, 0, 2400]);
  tick(10);
  assert.deepEqual(commands(), [0, 0, 0]);
  const result = progress(card.id, script.id);
  assert.equal(result.status, 'done');
  near(result.elapsed, 4);
  assert.equal(result.overall, 1);
  assert.equal(state().owners.size, 0);
});

test('the three-button profile runs independent ports in parallel and never queues a conflicting command', () => {
  const saved = require('../docs/programs.json');
  const panel = readStation(saved);
  assert.deepEqual(round(panel), saved);
  const card = panel.modules.find(m => m.kind === 'program');
  assert.deepEqual(card.programs.map(p => p.title), ['Подъём', 'Спуск', 'Разгон']);
  const [up, down, spin] = card.programs;
  const { c, run, advance, progress, state } = station(panel);
  run(card.id, up.id);
  run(card.id, spin.id);
  assert.equal(c.runProgram(card.id, down.id), false);
  for (let i = 0; i < 40; i++) advance(100);
  near(progress(card.id, up.id).elapsed, 4);
  assert.equal(progress(card.id, up.id).status, 'done');
  assert.equal(progress(card.id, down.id), undefined);
  assert.equal(state().commands.M1, 0);
  assert.equal(state().commands.B1, 2600);
  run(card.id, down.id);
  assert.equal(state().commands.M1, -50);
  for (let i = 0; i < 20; i++) advance(100);
  for (const program of card.programs) {
    assert.equal(progress(card.id, program.id).status, 'done');
    assert.equal(progress(card.id, program.id).overall, 1);
  }
  assert.equal(state().owners.size, 0);
  assert.equal(c.hasMotion(), false);
});

test('the legacy example migrates to one named script, imports idle and runs two grip cycles followed by the brushless motor', () => {
  const saved = require('../docs/servo-program.json');
  const expected = structuredClone(saved);
  const legacy = expected.modules.find(m => m.kind === 'program');
  assert.ok(Array.isArray(legacy.blocks));
  legacy.programs = [script('p1', legacy.blocks, legacy.title)];
  delete legacy.blocks;
  const p = readStation(saved);
  assert.deepEqual(p, expected);
  assert.deepEqual(readProfile(JSON.stringify(saved)), expected);
  const s = station(p);
  assert.equal(s.progress(), undefined);
  assert.equal(s.state().data.servos.SV1, 90);
  s.run();
  for (let pass = 1; pass <= 2; pass++) {
    for (let i = 0; i < 10; i++) s.advance(100);
    assert.equal(s.state().data.servos.SV1, 150);
    assert.equal(s.progress().iteration, pass + ' / 2');
    for (let i = 0; i < 6; i++) s.advance(100);
    assert.equal(s.state().commands.M1, 40);
    for (let i = 0; i < 20; i++) s.advance(100);
    assert.equal(s.state().commands.M1, 0);
    s.advance(100);
  }
  assert.equal(s.state().commands.B1, 1500);
  assert.equal(s.state().data.servos.SV1, 90);
  for (let i = 0; i < 10; i++) s.advance(100);
  assert.equal(s.state().commands.B1, 0);
  assert.equal(s.progress().status, 'done');
  assert.equal(s.progress().overall, 1);
  near(s.progress().elapsed, 25 / 3);
  assert.equal(s.state().owners.size, 0);
  assert.deepEqual(round(p), expected);
});

test('one card runs named scripts in parallel and requires an unambiguous ID to start, pause or stop one', () => {
  const card = multi(script('lift', [servo(140, 100)], 'Поднять захват'), script('spin', [fan(1800, .5)], 'Включить вентилятор'));
  const { c, run, state, progress, advance } = station(round(panel(card)));
  assert.equal(c.runProgram(card.id), false);
  assert.equal(c.runProgram(card.id, 'missing'), false);
  assert.equal(c.runProgram('missing', 'lift'), false);
  assert.equal(c.runProgram(card.id, 'Поднять захват'), false);
  run(card.id, 'spin');
  run(card.id, 'lift');
  assert.equal(c.runProgram(card.id, 'lift'), false);
  assert.deepEqual([...state().programs.keys()].sort(), ['program:lift', 'program:spin']);
  assert.equal(state().owners.get(axis.id), 'program:lift');
  assert.equal(state().owners.get(brushless.id), 'program:spin');
  c.pauseProgram(card.id);
  c.stopProgram(card.id);
  c.stopProgram(card.id, 'missing');
  advance(100);
  near(state().data.servos.SV1, 100);
  assert.equal(state().commands.B1, 1800);
  c.pauseProgram(card.id, 'lift');
  assert.equal(c.runProgram(card.id, 'lift'), false);
  advance(100);
  near(progress(card.id, 'lift').elapsed, .1);
  near(progress(card.id, 'spin').elapsed, .2);
  near(state().data.servos.SV1, 100);
  c.pauseProgram(card.id, 'lift');
  c.stopProgram(card.id, 'spin');
  assert.equal(progress(card.id, 'spin').status, 'stopped');
  assert.equal(state().commands.B1, 0);
  assert.equal(state().owners.size, 1);
  advance(200);
  advance(200);
  assert.equal(state().data.servos.SV1, 140);
  assert.equal(progress(card.id, 'lift').status, 'done');
  assert.equal(c.hasMotion(), false);
});

test('a paused script reserves its devices and clearing a motor group cancels only its owning sibling', () => {
  const group = { ...makeModule('dc'), motors: [driveOutput(motor, devices)] };
  const card = multi(script('carry', [dc(40), servo(150, 100)]), script('other', [fan(1200, 1)]),
    script('return', [servo(40, 100)]), script('reverse', [dc(-40, .1)]));
  const { c, run, state, progress, advance } = station(round(panel(card, group)));
  run(card.id, 'carry');
  run(card.id, 'other');
  advance(100);
  c.pauseProgram(card.id, 'carry');
  assert.equal(c.runProgram(card.id, 'return'), false);
  assert.equal(c.runProgram(card.id, 'reverse'), false);
  assert.equal(state().owners.get(motor.id), programKey(card.id, 'carry'));
  c.clear(group);
  assert.equal(progress(card.id, 'carry').status, 'stopped');
  assert.equal(progress(card.id, 'other').status, 'running');
  assert.equal(state().commands.B1, 1200);
  assert.equal(state().owners.has(axis.id), false);
  assert.equal(state().owners.has(motor.id), false);
  run(card.id, 'return');
  run(card.id, 'reverse');
  advance(100);
  near(state().data.servos.SV1, 90);
  assert.equal(progress(card.id, 'reverse').status, 'done');
  assert.equal(state().owners.get(brushless.id), programKey(card.id, 'other'));
});

test('module copies can use the same local script and block IDs while keeping different owners and histories', () => {
  const original = multi(script('p_1', [dc(60, .3)], 'Подъём'));
  const copy = copyModule(original, [original]);
  copy.programs[0].blocks = [{ ...fan(2000, .2), id: 'dc' }];
  const { c, run, state, progress, advance } = station(round(panel(original, copy)));
  assert.equal(programKey(copy.id, 'p_1'), 'program-2:p_1');
  run(original.id);
  run(copy.id, 'p_1');
  assert.equal(state().owners.get(motor.id), 'program:p_1');
  assert.equal(state().owners.get(brushless.id), 'program-2:p_1');
  c.pauseProgram(copy.id);
  advance(200);
  near(progress(original.id, 'p_1').elapsed, .2);
  near(progress(copy.id, 'p_1').elapsed, 0);
  c.pauseProgram(copy.id, 'p_1');
  c.stopProgram(original.id);
  advance(200);
  assert.equal(progress(original.id, 'p_1').status, 'stopped');
  assert.equal(progress(copy.id, 'p_1').status, 'done');
  assert.equal(state().owners.size, 0);
});

test('a detached device or a timeout affects only that script and restarting it preserves sibling progress', () => {
  const card = multi(script('missing', [servo(150, 60)]), script('watch', [dc(50), until(sensor, 5, .1)]),
    script('cool', [fan(2100, .4)]));
  const p = round(disconnectDevice(panel(card), axis.id));
  const { c, run, state, progress, advance } = station(p);
  run(card.id, 'cool');
  assert.equal(c.runProgram(card.id, 'missing'), false);
  run(card.id, 'watch');
  advance(100);
  assert.equal(progress(card.id, 'watch').status, 'error');
  assert.match(progress(card.id, 'watch').error, /Вход/);
  assert.equal(state().commands[motor.port], 0);
  assert.equal(state().commands.B1, 2100);
  near(progress(card.id, 'cool').overall, .25);
  run(card.id, 'watch');
  assert.equal(progress(card.id, 'watch').error, undefined);
  c.setSensor(sensor.port, 5);
  assert.equal(progress(card.id, 'watch').status, 'done');
  near(progress(card.id, 'cool').overall, .25);
  advance(100);
  advance(200);
  assert.equal(progress(card.id, 'cool').status, 'done');
  assert.equal(c.hasMotion(), false);
});

test('global stop covers running and paused siblings and neither release nor reloading restores execution', () => {
  const card = multi(script('drive', [dc(75, 1)]), script('lift', [servo(150, 100)]), script('clock', [wait(1)]));
  const p = panel(card);
  const { c, run, state, progress, advance } = station(p);
  for (const script of card.programs) run(card.id, script.id);
  advance(100);
  c.pauseProgram(card.id, 'drive');
  const reloaded = station(round(p));
  assert.equal(reloaded.state().programs.size, 0);
  assert.equal(reloaded.c.hasMotion(), false);
  c.halt(true);
  assert.equal(state().owners.size, 0);
  for (const script of card.programs) {
    assert.equal(progress(card.id, script.id).status, 'stopped');
    assert.equal(c.runProgram(card.id, script.id), false);
  }
  c.release();
  advance(200);
  assert.equal(c.hasMotion(), false);
  near(state().data.servos.SV1, 100);
  assert.equal(state().commands[motor.port], 0);
});

test('servo manual motion respects calibrated limits and default speed, survives a port rename and resets to home', () => {
  const p = panel({ ...makeModule('servo'), deviceIds: [axis.id] });
  const { c, state, advance } = station(round(p));
  assert.equal(state().data.servos.SV1, 90);
  c.setServo(axis.id, 1000);
  c.setServo(axis.id, NaN);
  assert.equal(state().data.servoTargets.SV1, 170);
  assert.ok(c.hasMotion());
  advance(200);
  assert.equal(valuesOf(state().data)[meterOutput(axis).source], 102);
  c.setServo(axis.id, -1);
  assert.equal(state().data.servoTargets.SV1, 10);
  advance(100);
  near(state().data.servos.SV1, 96);
  const renamed = round(putDevice(p, { ...axis, port: 'Захват' }));
  c.changeMode(true);
  c.changeMode(false, renamed.modules, renamed.devices);
  assert.deepEqual(state().data.servos, { Захват: 96 });
  assert.equal(c.hasMotion(), false);
  c.resetSimulator();
  assert.deepEqual(state().data.servos, { Захват: 90 });
});

test('a blocking servo command uses degrees per second, finishes at the target, and releases the next block', () => {
  const { c, state, advance, run, progress } = station(panel(program([servo(60, 120), dc(30, .1)])));
  run();
  c.setServo(axis.id, 160);
  assert.equal(state().data.servoTargets.SV1, 60);
  advance(100);
  near(state().data.servos.SV1, 78);
  near(progress().fraction, .4);
  assert.equal(state().commands[motor.port], 0);
  advance(150);
  assert.equal(state().data.servos.SV1, 60);
  assert.equal(state().commands[motor.port], 30);
  advance(100);
  assert.equal(progress().status, 'done');
  near(progress().elapsed, .35);
  assert.equal(state().owners.size, 0);
  assert.equal(c.hasMotion(), false);
  c.setServo(axis.id, 170);
  advance(100);
  near(state().data.servos.SV1, 66);
});

test('a non-blocking servo moves alongside a motor and can be held or allowed to finish', () => {
  const { state, advance, run, progress } = station(panel(
    program([servo(170, 100, false), dc(-50, .1), stop(axis), wait(.2)]),
    program([servo(120, 100, false)], 'finish'),
  ));
  run();
  assert.equal(state().data.rpm[motor.port], -90);
  advance(100);
  near(state().data.servoTargets.SV1, 100);
  advance(200);
  near(state().data.servos.SV1, 100);
  assert.equal(progress().status, 'done');
  run('finish');
  advance(100);
  near(state().data.servos.SV1, 110);
  assert.equal(progress('finish').status, 'running');
  advance(100);
  assert.equal(progress('finish').status, 'done');
  assert.equal(state().data.servos.SV1, 120);
});

test('a zero-duration motor command stays active until the last asynchronous servo reaches its target', () => {
  const { c, state, run, advance, progress } = station(panel(program([dc(50), servo(130, 100, false)])));
  run();
  near(progress().overall, .5);
  advance(100);
  near(progress().overall, .625);
  assert.equal(state().commands[motor.port], 50);
  c.pauseProgram('program');
  advance(100);
  near(progress().overall, .625);
  assert.equal(state().commands[motor.port], 0);
  c.pauseProgram('program');
  advance(200);
  near(progress().overall, .875);
  assert.equal(state().commands[motor.port], 50);
  advance(100);
  assert.equal(progress().status, 'done');
  assert.equal(progress().overall, 1);
  assert.equal(state().commands[motor.port], 0);
  assert.equal(state().data.encoders.E1, 336);
});

test('stop, cancellation and timeout immediately hold unfinished asynchronous travel and release the motor', () => {
  for (const reason of ['emergency', 'cancel', 'timeout']) {
    const blocks = [dc(50), servo(150, 100, false)];
    if (reason === 'timeout') blocks.push(until(sensor, 1, .1));
    const { c, state, run, advance, progress } = station(panel(program(blocks)));
    run();
    advance(100);
    if (reason === 'emergency') c.halt(true);
    if (reason === 'cancel') c.stopProgram('program');
    assert.equal(progress().status, reason === 'timeout' ? 'error' : 'stopped');
    const fraction = progress().overall;
    advance(250);
    assert.equal(progress().overall, fraction);
    assert.equal(state().commands[motor.port], 0);
    assert.equal(state().owners.size, 0);
    near(state().data.servos.SV1, 100);
    assert.equal(state().data.encoders.E1, 84);
  }
});

test('DC and BLDC run without sliders, with a timed ramp, explicit stop, and zero-duration hold', () => {
  const p = putDevice(panel(program([dc(100), fan(3000, 0, .2), stop(motor), wait(.1)])), { ...motor, reverse: true });
  const { state, advance, run, progress } = station(round(p));
  run();
  assert.equal(state().commands[motor.port], 100);
  assert.equal(state().data.rpm[motor.port], -180);
  advance(100);
  assert.equal(state().data.rpm.B1, 1500);
  advance(100);
  assert.equal(state().data.encoders.E1, -336);
  assert.equal(state().data.rpm[motor.port], 0);
  assert.equal(state().data.rpm.B1, 3000);
  advance(100);
  assert.equal(progress().status, 'done');
  assert.equal(state().data.rpm.B1, 0);
});

test('short pulses, ramps and repeats integrate the same counts across irregular UI frame boundaries', () => {
  for (const frames of [[250], [99, 73, 78], [100, 100, 50]]) {
    const p = panel(program([repeat(10, [dc(100, .015)]), { ...dc(100, 0, .1), id: 'ramp' }]));
    const { state, advance, run, progress } = station(round(p));
    run();
    frames.forEach(advance);
    // 150 ms at 180 RPM and 100 ms of linear acceleration at 90 RPM on average.
    assert.equal(state().data.encoders.E1, 336);
    assert.equal(state().commands[motor.port], 0);
    assert.equal(progress().status, 'done');
    near(progress().elapsed, .25);
  }
});

test('ramp reaches the target once and holds it precisely alongside a program with different deadlines', () => {
  for (const frames of [[100, 50], [130, 20], [150]]) {
    const { state, advance, run, progress } = station(panel(
      program([dc(40, .05, .1)]),
      program([servo(100, 90), fan(3000, .03)], 'arm'),
    ));
    run();
    run('arm');
    frames.forEach(advance);
    // Ramping 0–40% for 100 ms then 40% for 50 ms gives 67.2 encoder ticks.
    assert.equal(state().data.encoders.E1, 67);
    near(progress().elapsed, .15);
    near(progress('arm').elapsed, 10 / 90 + .03);
    assert.equal(state().owners.size, 0);
  }
});

test('zero is a valid starting timestamp and long frame stalls do not fast-forward the simulator', () => {
  const { advance, run, progress } = station(panel(program([wait(1)])), 0);
  run();
  advance(100);
  near(progress().elapsed, .1);
  advance(60000);
  near(progress().elapsed, .35);
});

test('if sees the current motor speed after an immediate command and again after a stop in the same frame', () => {
  const whenStopped = { ...branch(motor, 0, [fan(2100, .1)]), id: 'off' };
  const { state, run, advance, progress } = station(panel(program([dc(50), branch(motor, 90, [stop(motor), whenStopped])])));
  run();
  assert.equal(state().data.rpm.B1, 2100);
  assert.equal(state().data.rpm[motor.port], 0);
  advance(100);
  assert.equal(progress().status, 'done');
});

test('repeat re-evaluates if against live sensor values and until uses the attached encoder at the timeout boundary', () => {
  const loop = repeat(2, [branch(sensor, 1, [dc(50, .1)], [fan(1600, .1)])]);
  const p = round(panel(program([loop, { ...dc(100), id: 'move' }, until(encoder, 252, .1)])));
  const { c, state, run, advance, progress } = station(p);
  c.setSensor(sensor.port, 1);
  run();
  assert.equal(progress().iteration, '1 / 2');
  assert.equal(state().commands[motor.port], 50);
  c.setSensor(sensor.port, 0);
  advance(100);
  assert.equal(progress().iteration, '2 / 2');
  assert.equal(state().commands.B1, 1600);
  advance(100);
  assert.equal(progress().blockId, 'until');
  assert.equal(state().data.encoders.E1, 84);
  advance(100);
  assert.equal(state().data.encoders.E1, 252);
  assert.equal(progress().status, 'done');
  assert.equal(c.hasMotion(), false);
});

test('overall progress gives each repetition and selected branch its share and never jumps back on a new iteration', () => {
  const choice = branch(sensor, 1, [wait(.1), { ...wait(.1), id: 'later' }], [{ ...wait(.2), id: 'otherwise' }]);
  const { c, run, advance, progress } = station(round(panel(program([repeat(2, [choice]), dc(50, .2)]))));
  c.setSensor(sensor.port, 1);
  run();
  near(progress().overall, 0);
  for (let frame = 1; frame <= 12; frame++) {
    if (frame === 4) c.setSensor(sensor.port, 0);
    advance(50);
    near(progress().overall, frame <= 8 ? frame / 16 : .5 + (frame - 8) / 8);
    if (frame === 4) {
      assert.equal(progress().iteration, '2 / 2');
      assert.equal(progress().blockId, 'otherwise');
      near(progress().fraction, 0);
    }
  }
  assert.equal(progress().status, 'done');
  run();
  near(progress().overall, 0);
});

test('missing samples fail if immediately, until can receive a sample later or time out, and errors stop outputs', () => {
  const { c, state, run, advance, progress } = station(panel(
    program([dc(50), until(sensor, 5, .2)]),
    program([branch(sensor, 0, [wait(.1)])], 'check'),
  ));
  run('check');
  assert.equal(progress('check').status, 'error');
  assert.match(progress('check').error, /Вход/);
  run();
  advance(200);
  assert.equal(progress().status, 'error');
  assert.match(progress().error, /ожидания.*Вход/);
  assert.equal(state().commands[motor.port], 0);
  assert.equal(state().owners.size, 0);
  run();
  advance(100);
  c.setSensor(sensor.port, 5);
  advance(20);
  assert.equal(progress().status, 'done');
  assert.equal(progress().error, undefined);
});

test('manual sensor and encoder inputs release a waiting block without an extra pulse of motor travel', () => {
  const { c, state, run, progress, advance } = station(panel(
    program([dc(100), until(sensor, 1, .5)]),
    program([dc(100), until(encoder, 200, .5)], 'counts'),
  ));
  run();
  advance(100);
  c.setSensor(sensor.port, 1);
  assert.equal(progress().status, 'done');
  near(progress().elapsed, .1);
  run('counts');
  c.addCounts({ E1: 32 });
  assert.equal(progress('counts').status, 'done');
  advance(100);
  assert.equal(state().data.encoders.E1, 200);
});

test('pause freezes both drives and the interpreter while retaining reservations, resume restores targets and speed', () => {
  const { c, state, run, advance, progress } = station(panel(program([dc(50), servo(130, 100), wait(.1)])));
  run();
  advance(100);
  const before = state();
  c.pauseProgram('program');
  advance(250);
  assert.equal(before.programs.get(programKey('program', 'p1')).status, 'running');
  assert.equal(progress().status, 'paused');
  near(progress().elapsed, .1);
  assert.equal(state().owners.size, 2);
  assert.equal(state().commands[motor.port], 0);
  assert.deepEqual(state().data.encoders, before.data.encoders);
  assert.deepEqual(state().data.servos, before.data.servos);
  c.pauseProgram('program');
  assert.equal(state().commands[motor.port], 50);
  advance(200);
  near(state().data.servos.SV1, 120);
  advance(200);
  assert.equal(progress().status, 'done');
  near(progress().elapsed, .5);
  assert.equal(state().data.encoders.E1, 420);
});

test('independent programs share inputs but reserve all potential outputs, including nested branches and manual groups', () => {
  const other = { ...motor, id: 'other', port: 'M2' };
  const group = { ...makeModule('dc'), linked: true, motors: [driveOutput(motor, devices), driveOutput(other, devices)] };
  const p = putDevice(panel(group, program([dc(50, 1)]),
    program([branch(sensor, 0, [fan(1000, .2)], [stop(motor)])], 'conflict'),
    program([until(motor, 90, .1), fan(1200, .5)], 'parallel')), other);
  const { c, state, run, advance, progress } = station(round(p));
  c.setSensor(sensor.port, 0);
  run();
  assert.equal(c.runProgram('program'), false);
  assert.equal(c.runProgram('conflict'), false);
  run('parallel');
  assert.equal(state().commands.B1, 1200);
  c.set(group, 1, 100);
  assert.equal(state().commands.M2, 0);
  assert.equal(state().commands[motor.port], 50);
  c.pauseProgram('program');
  assert.equal(c.runProgram('conflict'), false);
  advance(250);
  c.clear(group);
  assert.equal(progress().status, 'stopped');
  assert.equal(progress('parallel').status, 'running');
  assert.equal(state().owners.get(brushless.id), programKey('parallel', 'p1'));
  advance(250);
  assert.equal(progress('parallel').status, 'done');
  run('conflict');
  c.stopProgram('conflict');
  assert.equal(state().commands.B1, 0);
  assert.equal(state().owners.size, 0);
});

test('emergency stop, entering edit mode, and simulator reset cancel runs without resuming after release or save', () => {
  const p = panel(program([dc(50), servo(130, 100), wait(.1)]));
  const { c, state, run, advance, progress } = station(p);
  run();
  advance(100);
  c.halt(true);
  assert.equal(state().stop, true);
  assert.equal(c.runProgram('program'), false);
  assert.equal(progress().status, 'stopped');
  c.setServo(axis.id, 170);
  c.release();
  advance(200);
  assert.equal(c.hasMotion(), false);
  near(state().data.servos.SV1, 100);
  run();
  c.changeMode(true);
  assert.equal(c.runProgram('program'), false);
  assert.equal(c.hasMotion(), false);
  c.changeMode(false, p.modules, p.devices);
  advance(100);
  assert.equal(progress(), undefined);
  assert.equal(c.programActive, false);
  run();
  c.resetSimulator();
  advance(100);
  assert.equal(progress(), undefined);
  assert.equal(state().data.servos.SV1, axis.home);
  assert.equal(state().data.encoders.E1, 0);
  assert.equal(c.hasMotion(), false);
});

test('a large nested repeat of instant actions yields and can be stopped without delaying another run', () => {
  const high = repeat(9999, [{ ...repeat(9999, [dc(10)]), id: 'inner' }]);
  const { c, run, advance, progress } = station(round(panel(program([high]), program([fan(600, .1)], 'parallel'))));
  run();
  run('parallel');
  advance(100);
  assert.equal(progress().status, 'running');
  assert.equal(progress('parallel').status, 'done');
  c.stopProgram('program');
  assert.equal(c.hasMotion(), false);
});

test('saved profiles contain only instructions, preserve nested bindings through rename and detach on device removal', () => {
  const p = panel(program([repeat(2, [branch(sensor, 0, [servo(125, 45)], [dc(30, .3)])])]));
  const initial = exportProfile(p);
  const { c, run, advance } = station(p);
  c.setSensor(sensor.port, 0);
  run();
  advance(100);
  assert.equal(exportProfile(p), initial);
  const restored = station(readProfile(initial));
  restored.advance(100);
  assert.equal(restored.progress(), undefined);
  assert.equal(restored.c.hasMotion(), false);
  assert.equal(restored.state().data.servos.SV1, axis.home);
  const renamed = round(putDevice(p, { ...axis, port: 'Захват' }));
  assert.deepEqual(deviceModules(renamed.modules, axis.id), renamed.modules);
  const removed = round(disconnectDevice(renamed, motor.id));
  const blocks = removed.modules[0].programs[0].blocks;
  assert.equal(blocks[0].body[0].otherwise[0].deviceId, null);
  assert.equal(programIssue(blocks, removed.devices).id, 'dc');
  assert.equal(station(removed).c.runProgram('program'), false);
});

test('invalid bindings, ranges, duplicate step IDs and excessive nesting are rejected before execution', () => {
  for (const blocks of [
    [servo(60, 0)], [fan(-10)], [dc(101)], [wait(.1), wait(.2)],
    [repeat(0, [wait(.1)])], [{ ...servo(80, 60), deviceId: motor.id }], [{ ...dc(10), deviceId: 'missing' }],
  ]) assert.throws(() => readStation(panel(program(blocks))));
  for (const blocks of [[], [repeat(3, [])], [servo(180, 90)], [fan(7000)], [{ ...dc(50), deviceId: null }]]) {
    assert.equal(station(panel(program(blocks))).c.runProgram('program'), false);
  }
  let nested = wait(.1);
  for (let i = 0; i < maxDepth; i++) nested = { ...repeat(2, [nested]), id: 'loop' + i };
  assert.deepEqual(round(panel(program([nested]))).modules[0].programs[0].blocks, [nested]);
  assert.throws(() => readStation(panel(program([repeat(1, [nested])]))));
});
