const test = require('node:test');
const assert = require('node:assert/strict');
const { Controller } = require('../.check/test-lib/controller');
const { makeModule } = require('../.check/test-lib/model');
const { Simulator } = require('../.check/test-lib/simulation');
const { handshake, writer } = require('../.check/test-lib/connections/link');
const { buttonPacket, drivePacket, parsePacket } = require('../.check/test-lib/connections/protocol');

const a = 'BTN-0123456789', b = 'BTN-ABCDEF0123';
const panel = (id, button) => ({ ...makeModule('buttons'), id, buttons: [{ id: button, title: 'Захват' }] });
const frame = '{"sensors":{"S1":10}}';

test('each tap reaches the simulator exactly once as a standalone packet without changing motion', t => {
  const receive = t.mock.method(Simulator.prototype, 'receiveButton');
  const motor = makeModule('dc');
  const controller = new Controller([motor, panel('left', a), panel('right', b)]);
  controller.set(motor, 0, 40);
  const before = controller.snapshot();
  assert.equal(controller.sendButton('left', b), false);
  assert.equal(controller.sendButton(motor.id, a), false);
  assert.equal(controller.sendButton('missing', a), false);
  assert.equal(controller.snapshot(), before);

  const events = [];
  const unsubscribe = controller.subscribe(() => events.push(controller.snapshot().lastButton));
  const send = controller.sendButton;
  assert.equal(send('left', a), true);
  assert.equal(send('left', a), true);
  assert.equal(send('right', b), true);
  unsubscribe();
  assert.deepEqual(events, [a, a, b].map((id, i) => ({ id, sequence: i + 1, simulated: true })));
  assert.equal(controller.snapshot().commands, before.commands);
  assert.equal(controller.snapshot().data, before.data);
  assert.equal(controller.programActive, false);
  controller.tick();
  assert.equal(controller.snapshot().lastButton, events[2]);
  assert.deepEqual(receive.mock.calls.map(call => JSON.parse(call.arguments[0])),
    [a, a, b].map(id => ({ type: 'button', id })));
});

test('bad IDs, stale references, editing and a latched STOP cannot send commands', () => {
  const bad = 'BTN-012345678a';
  const controller = new Controller([panel('left', a), panel('malformed', bad)]);
  assert.equal(controller.sendButton('malformed', bad), false);
  const simulator = new Simulator();
  for (const raw of ['{', frame, '{"type":"drive","id":"' + a + '"}', '{"type":"button","id":"' + bad + '"}']) {
    assert.equal(simulator.receiveButton(raw), undefined);
  }
  assert.equal(parsePacket(buttonPacket(a)), null);
  assert.equal(controller.sendButton('left', a), true);
  controller.halt(true);
  assert.equal(controller.snapshot().lastButton, undefined);
  assert.equal(controller.sendButton('left', a), false);
  controller.release();
  assert.equal(controller.sendButton('left', a), true);
  controller.changeMode(true);
  assert.equal(controller.snapshot().lastButton, undefined);
  assert.equal(controller.sendButton('left', a), false);
  controller.changeMode(false, [panel('left', b)]);
  assert.equal(controller.sendButton('left', a), false);
  assert.equal(controller.sendButton('left', b), true);
});

async function connected(send) {
  let sink;
  const { link, first } = await handshake('Wi-Fi', 'mock', new AbortController().signal, input => {
    sink = input;
    input.receive(frame);
    return { send, close() {} };
  });
  const controller = new Controller([panel('left', a)], true);
  controller.connect(link, first);
  return { controller, sink };
}

test('link requires write access, arming and recent telemetry, and never repeats taps on drive', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { controller: readonly } = await connected();
  readonly.arm();
  assert.equal(readonly.sendButton('left', a), false);
  const sent = [];
  const { controller, sink } = await connected(raw => sent.push(JSON.parse(raw)));
  assert.equal(controller.sendButton('left', a), false);
  controller.arm();
  now += 701;
  assert.equal(controller.sendButton('left', a), false);
  sink.receive(frame);
  assert.equal(controller.sendButton('left', a), true);
  assert.deepEqual(controller.snapshot().lastButton, { id: a, sequence: 1, simulated: false });
  controller.tick();
  controller.tick(now + 100);
  controller.halt(true);
  controller.release();
  assert.equal(controller.sendButton('left', a), false);
  assert.deepEqual(sent[0], { type: 'button', id: a });
  assert.deepEqual(sent.map(packet => packet.type), ['button', 'drive', 'drive', 'stop']);
  assert.ok(sent.slice(1).every(packet => !('id' in packet)));
});

test('a failed write disconnects and cannot fall back to a simulated button press', async () => {
  const { controller } = await connected(() => { throw new Error('offline'); });
  controller.arm();
  assert.equal(controller.sendButton('left', a), false);
  assert.ok(controller.snapshot().fault);
  assert.equal(controller.snapshot().link, undefined);
  assert.equal(controller.snapshot().lastButton, undefined);
  controller.release();
  assert.equal(controller.sendButton('left', a), false);
});

function slowWriter() {
  let resume;
  const gate = new Promise(resolve => { resume = resolve; });
  const sent = [], failures = [];
  const send = writer(async bytes => { sent.push(Buffer.from(bytes).toString()); await gate; },
    { closed: () => !!failures.length, fail: message => failures.push(message) });
  return { send, sent, failures, flush: async () => { resume(); await new Promise(resolve => setImmediate(resolve)); } };
}

test('BLE retains repeated button taps in order while coalescing speeds and keeping the heartbeat', async () => {
  const { send, sent, flush, failures } = slowWriter();
  const first = buttonPacket(a), second = buttonPacket(b);
  const drive = value => drivePacket([makeModule('dc')], { M1: value }, false);
  send(first); send(second); send(second); send(drive(20)); send(drive(40)); send(first);
  await flush();
  assert.deepEqual(sent, [first, drive(40), second, second, first].map(raw => raw + '\n'));
  assert.deepEqual(failures, []);
});

test('BLE STOP preempts every pending tap and drive and cannot be overwritten by a later drive', async () => {
  const { send, sent, flush } = slowWriter();
  const tap = buttonPacket(a), drive = drivePacket([], {}, false), stop = drivePacket([], {}, true);
  send(tap); send(tap); send(drive); send(tap); send(stop); send(drive);
  await flush();
  assert.deepEqual(sent, [tap, stop, drive].map(raw => raw + '\n'));
});

test('a delayed BLE write never replays expired button commands', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { send, sent, flush, failures } = slowWriter();
  send(buttonPacket(a)); send(buttonPacket(b));
  now += 701;
  await flush();
  assert.deepEqual(sent, [buttonPacket(a) + '\n']);
  assert.equal(failures.length, 1);
});

test('a burst of button taps behind a BLE write preserves every repeated ID', async () => {
  const { send, sent, flush } = slowWriter();
  const taps = Array.from({ length: 64 }, (_, i) => buttonPacket(i % 3 ? a : b));
  taps.forEach(send);
  await flush();
  assert.deepEqual(sent, taps.map(raw => raw + '\n'));
});
