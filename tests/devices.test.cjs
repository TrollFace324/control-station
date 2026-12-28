const test = require('node:test');
const assert = require('node:assert/strict');
const { withDevices, suggestDevice, putDevice, disconnectDevice, availableDrives,
  deviceModules, driveOutput, meterOutput, newOutput, outputForDevice, cameraOutput, isEncoder } = require('../.check/test-lib/devices');
const { defaultWorkspace, removeCard, selectSection, putModule, singleSection, screenBoard } = require('../.check/test-lib/sections');
const { readStation, readProfile, exportProfile } = require('../.check/test-lib/profile');
const { copyModule, getField, getCamera, validateModule, wheel, withServoOutputs } = require('../.check/test-lib/model');
const { Controller } = require('../.check/test-lib/controller');
const { valuesOf } = require('../.check/test-lib/simulation');
const { installWheel } = require('../.check/test-lib/wheels');
const { demoLink, offline } = require('../.check/test-lib/connections/demo');
const demo = () => withDevices(defaultWorkspace(), true);
const connected = (panel, port) => panel.devices.find(d => d.port === port);
const group = (panel, kind) => panel.modules.find(m => m.kind === kind);
const connect = (panel, kind, props) => putDevice(panel, { ...suggestDevice(panel.devices, kind), ...props });
const round = panel => readProfile(exportProfile(panel));

test('the simulated link searches, connects and disconnects on either selected channel', () => {
  for (const method of ['Bluetooth', 'Wi-Fi']) {
    const idle = demoLink(offline, { type: 'choose', method });
    assert.deepEqual(idle, { method, phase: 'offline' });
    const search = demoLink(idle, { type: 'connect' });
    assert.deepEqual(search, { method, phase: 'searching' });
    const pending = demoLink(search, { type: 'advance', request: search });
    assert.deepEqual(pending, { method, phase: 'connecting' });
    const online = demoLink(pending, { type: 'advance', request: pending });
    assert.deepEqual(online, { method, phase: 'connected' });
    assert.equal(demoLink(online, { type: 'choose', method }), online);
    assert.deepEqual(demoLink(online, { type: 'disconnect' }), idle);
    const other = method === 'Wi-Fi' ? 'Bluetooth' : 'Wi-Fi';
    assert.deepEqual(demoLink(online, { type: 'choose', method: other }), { method: other, phase: 'searching' });
  }
});

test('a late response cannot restore a cancelled, superseded or retried demo connection', () => {
  const search = demoLink(offline, { type: 'connect' });
  const pending = demoLink(search, { type: 'advance', request: search });
  for (const request of [search, pending]) {
    const cancelled = demoLink(request, { type: 'disconnect' });
    const other = demoLink(request, { type: 'choose', method: 'Wi-Fi' });
    const retry = demoLink(cancelled, { type: 'connect' });
    assert.equal(cancelled.phase, 'offline');
    assert.equal(other.phase, 'searching');
    for (const state of [cancelled, other, retry]) assert.equal(demoLink(state, { type: 'advance', request }), state);
  }
});

test('old panels migrate once, retaining shared outputs, per-meter settings, camera, wheel calibration and RPM links', () => {
  const panel = defaultWorkspace();
  const field = getField(panel.modules);
  field.odometry.left = { ...wheel('E1'), diameter: 48, ticks: 901, inverted: true };
  field.odometry.right = wheel('Right 5');
  const sensor = group(panel, 'sensors');
  sensor.meters.push({ ...sensor.meters[0], name: 'Шкала питания', view: 'bar' },
    { ...sensor.meters[1], name: 'Счётчик', source: 'Right 5' }, { ...sensor.meters[2], source: 'M1' });
  const result = readStation(panel);
  const items = group(result, 'sensors').meters;
  assert.equal(items[0].deviceId, items[3].deviceId);
  assert.equal(items[3].name, 'Шкала питания');
  assert.equal(items[3].view, 'bar');
  assert.equal(items[4].deviceId, getField(result.modules).odometry.right.deviceId);
  assert.equal(items[5].deviceId, connected(result, 'M1').id);
  assert.equal(connected(result, 'E1').motorId, connected(result, 'M1').id);
  assert.deepEqual(getField(result.modules).odometry.left, { ...field.odometry.left, deviceId: connected(result,'E1').id });
  assert.equal(group(result, 'cameraInfo').deviceId, getCamera(result.modules).deviceId);
  assert.deepEqual(result.sections, panel.sections);
  assert.equal(withDevices(result), result);
  assert.deepEqual(round(result), result);
  assert.deepEqual(readStation({version: 1, modules: panel.modules}), readStation(panel.modules));
  assert.equal(panel.devices, undefined);
});

test('horizontal sliders stay implicit in old panels and orientation only accepts booleans', () => {
  const original = demo();
  const saved = round(original);
  assert.deepEqual(saved, original);
  for (const kind of ['dc','bldc']) {
    for (const motor of group(saved,kind).motors) assert.equal('vertical' in motor, false);
    for (const value of ['true', 1, null]) {
      const bad = structuredClone(saved);
      group(bad,kind).motors[0].vertical = value;
      assert.throws(() => readStation(bad), /vertical/);
    }
  }
});

for (const kind of ['dc', 'bldc']) test(kind + ' link button visibility is local to the module and independent of startup linking', () => {
  const panel = round(demo());
  const original = group(panel, kind);
  assert.equal('showLinkButton' in original, false);
  assert.throws(() => readStation(putModule(panel, { ...original, showLinkButton: 'false' })), /showLinkButton/);

  for (const linked of [true, false]) {
    const hidden = { ...original, linked, showLinkButton: false };
    const copy = copyModule(hidden, panel.modules);
    assert.equal(copy.showLinkButton, false);
    const saved = round(putModule(putModule(panel, hidden), { ...copy, showLinkButton: true }));
    const [first, second] = screenBoard(saved).filter(m => m.kind === kind);
    assert.equal(first.showLinkButton, false);
    assert.equal(second.showLinkButton, true);
    assert.equal(first.linked, linked);
    assert.equal(second.linked, linked);
    const controller = new Controller(saved.modules, false, saved.devices);
    controller.toggleLink(second);
    assert.equal(controller.snapshot().linked[first.id], linked);
    const [a, b] = first.motors;
    controller.set(first, 0, a.limit);
    assert.equal(controller.snapshot().commands[b.port], linked ? b.limit : 0);
  }
});

for (const kind of ['dc','bldc']) test(kind + ' slider orientation is local to each output through binding, copy and refresh', () => {
  const panel = defaultWorkspace();
  group(panel,kind).motors[0].vertical = true;
  const bound = readStation(panel);
  const original = group(bound,kind);
  const drive = connected(bound,original.motors[0].port);
  const copy = copyModule(original,bound.modules);
  assert.deepEqual(copy.motors,original.motors);
  copy.motors[0].vertical = false;
  copy.motors[1].vertical = true;
  const check = (station,port,channel) => {
    const outputs = deviceModules(station.modules,drive.id).filter(m => m.kind === kind);
    assert.deepEqual(outputs.map(m => m.motors.map(d => d.vertical)), [[true,undefined],[false,true]]);
    assert.equal('vertical' in outputs[0].motors[1],false);
    assert.ok(station.devices.every(d => !('vertical' in d)));
    const fresh = driveOutput(connected(station,port),station.devices);
    assert.equal('vertical' in fresh,false);
    assert.equal(fresh.encoder,channel);
    for (const m of outputs) {
      const { vertical, ...hardware } = m.motors[0];
      assert.deepEqual(hardware,fresh);
    }
  };
  let saved = round(putModule(bound,copy));
  check(saved,drive.port,original.motors[0].encoder);
  saved = putDevice(saved,{ ...drive, name:'Захват', port:'Привод 04', reverse:true });
  const encoder = saved.devices.find(d => d.motorId === drive.id) ?? suggestDevice(saved.devices,'encoder');
  saved = round(putDevice(saved,{ ...encoder, motorId:drive.id, port:'Канал 04' }));
  check(saved,'Привод 04','Канал 04');
  check(round(disconnectDevice(saved,encoder.id)),'Привод 04','');
  assert.equal(original.motors[0].port,drive.port);
  assert.equal(original.motors[0].vertical,true);
});

function servoStation() {
  let panel = withDevices(singleSection([]));
  for (const port of ['SV1','SV2','SV3']) panel = connect(panel,'servo',{ port });
  const module = newOutput('servo',panel.modules,panel.devices);
  return putModule(panel,withServoOutputs(module,panel.devices.map(d => d.id)));
}

test('servo profiles keep horizontal defaults implicit and reject invalid vertical selections', () => {
  const panel = servoStation();
  const original = group(panel,'servo');
  const [a,b,c] = original.deviceIds;
  assert.equal('verticalIds' in original,false);
  assert.deepEqual(round(panel),panel);
  assert.deepEqual(round(putModule(panel,{ ...original, verticalIds:[] })),panel);
  for (const verticalIds of [[a,a],[c],['unknown']]) {
    const invalid = { ...original, deviceIds:[a,b], verticalIds };
    assert.ok(validateModule(invalid));
    assert.throws(() => readStation(putModule(panel,invalid)), /Вертикальный ползунок/);
  }
  for (const verticalIds of [a,null,[42],['bad id']]) {
    assert.throws(() => readStation(putModule(panel,{ ...original, verticalIds })), /verticalIds/);
  }
});

test('editing a servo module retains only selected vertical outputs and never mutates prior settings', () => {
  const original = group(servoStation(),'servo');
  const [a,b,c] = original.deviceIds;
  const mixed = withServoOutputs(original,[a,b,c],[a,a,c,'unknown']);
  assert.deepEqual(mixed.verticalIds,[a,c]);
  const changed = withServoOutputs(mixed,[b,a]);
  assert.deepEqual(changed.verticalIds,[a]);
  assert.deepEqual(changed.deviceIds,[b,a]);
  const horizontal = withServoOutputs(changed,[b]);
  assert.equal('verticalIds' in horizontal,false);
  assert.equal('verticalIds' in withServoOutputs(horizontal,[a,b]),false);
  assert.deepEqual(withServoOutputs(mixed,mixed.deviceIds,[]),original);
  assert.deepEqual(mixed.verticalIds,[a,c]);
  assert.equal('verticalIds' in original,false);
});

test('servo copies keep independent slider directions through port edits, export, and disconnection', () => {
  const panel = servoStation();
  const base = group(panel,'servo');
  const [a,b,c] = base.deviceIds;
  const original = withServoOutputs(base,base.deviceIds,[a,c]);
  const copy = copyModule(original,panel.modules);
  assert.deepEqual(copy.verticalIds,original.verticalIds);
  assert.notEqual(copy.verticalIds,original.verticalIds);
  const second = withServoOutputs(copy,[c,b,a],[b]);
  const both = putModule(putModule(panel,original),second);
  const saved = round(putDevice(both,{ ...connected(panel,'SV1'), port:'Захват 01', name:'Захват' }));
  assert.equal(connected(saved,'Захват 01').id,a);
  assert.deepEqual(deviceModules(saved.modules,a),[original,second]);
  assert.ok(saved.devices.every(d => !('verticalIds' in d)));
  assert.deepEqual(readStation(JSON.parse(exportProfile(saved))),saved);
  const partial = round(disconnectDevice(saved,a));
  assert.deepEqual(partial.modules.map(m => m.verticalIds),[[c],[b]]);
  const last = disconnectDevice(partial,c);
  assert.equal('verticalIds' in last.modules[0],false);
  assert.deepEqual(last.modules[1].verticalIds,[b]);
  assert.deepEqual(round(last),last);
  assert.deepEqual(round(disconnectDevice(last,b)).modules,[]);
  assert.deepEqual(saved.modules,[original,second]);
});

test('connections outlive placements, including an empty station and an unplaced device after import', () => {
  let panel = withDevices(singleSection([]));
  for (const kind of ['dc', 'bldc', 'camera', 'encoder', 'sensor']) panel = connect(panel, kind);
  assert.deepEqual(panel.modules, []);
  assert.equal(round(panel).devices.length, 5);
  const m = connected(panel, 'M1');
  panel = putModule(panel, { ...newOutput('dc', panel.modules, panel.devices), motors: [driveOutput(m, panel.devices)] });
  assert.deepEqual(availableDrives(panel.devices, 'dc'), [m]);
  panel = round(removeCard(panel, 'dc'));
  assert.equal(panel.modules.length, 0);
  assert.deepEqual(connected(panel, 'M1'), m);
  assert.equal(availableDrives(panel.devices, 'dc').length, 1);
  for (const d of panel.devices) panel = disconnectDevice(panel, d.id);
  assert.deepEqual(readStation(round(panel)).devices, []);
});

test('one port edit updates every dependent module and stays local to the draft', () => {
  const original = demo();
  const drive = connected(original, 'M1'), input = connected(original, 'S1');
  let panel = putModule(original, { ...group(original, 'sensors'), meters: [
    meterOutput(drive), meterOutput(input), { ...meterOutput(input), name:'Свой текст', unit:'мВ', precision:3 },
  ] });
  panel = putModule(selectSection(panel,'map'),group(panel,'sensors'));
  const sections = panel.sections;
  panel = putDevice(panel, { ...drive, name: 'Тяга', port:'  Привод / 1  ' });
  panel = round(putDevice(panel, { ...input, port: '01', name: 'Питание', unit: 'V' }));
  assert.equal(group(panel, 'dc').motors[0].port, 'Привод / 1');
  assert.equal(group(panel, 'dc').motors[0].name, 'Тяга');
  assert.equal(group(panel, 'dc').motors[0].encoder, 'E1');
  assert.equal(group(original, 'dc').motors[0].port, 'M1');
  assert.equal(deviceModules(panel.modules, drive.id).length, 2);
  assert.deepEqual(panel.sections, sections);
  for (const section of ['main','map']) {
    const m = screenBoard(selectSection(panel,section)).find(m => m.kind === 'sensors').meters;
    assert.equal(m[0].source, 'rpm:Привод / 1');
    assert.equal(m[1].source, '01');
    assert.equal(m[1].name, 'Питание');
    assert.equal(m[1].unit, 'V');
    assert.equal(m[2].name, 'Свой текст');
    assert.equal(m[2].unit, 'мВ');
    assert.equal(m[2].precision, 3);
  }
});
test('connection IDs remain unique even with identical creation timestamps', () => {
  const now = Date.now;
  try {
    Date.now = () => 1713711111111;
    let panel = withDevices(singleSection([]));
    for (let i = 0; i < 16; i++) panel = connect(panel,'sensor');
    assert.equal(new Set(round(panel).devices.map(d => d.id)).size,16);
  } finally { Date.now = now; }
});

test('duplicate ports, duplicate ids, missing or incompatible references and invalid sources are rejected', () => {
  const p = demo();
  for (const kind of ['dc','bldc','sensor','encoder','camera']) {
    assert.throws(() => connect(p, kind, {port:' M1 '}), /занят/);
    assert.throws(() => connect(p, kind, {port:'  '}), /порт/);
  }
  assert.throws(() => connect(p, 'camera', {source:'url',url:'file:///tmp/foo.jpg'}), /HTTP/);
  assert.throws(() => connect(p, 'encoder', {motorId:connected(p,'M1').id}), /уже есть/);
  assert.throws(() => connect(p, 'encoder', {motorId:connected(p,'S1').id}), /мотор/);
  assert.throws(() => readStation({ ...p, devices:[...p.devices,p.devices[0]] }), /идентификатора/);
  assert.throws(() => readStation({ ...p, devices:[] }), /отсутствующее|мотор/);
  const bad = structuredClone(p);
  group(bad,'dc').motors[0].deviceId = connected(p,'B1').id;
  assert.throws(() => readStation(bad), /не подходит/);
  assert.throws(() => readStation({ ...p, devices:[{...p.devices[0],limit:1e6}] }));
  const withLeadingZero = connect(connect(p, 'dc', {port:'01'}), 'dc', {port:'1'});
  assert.equal(round(withLeadingZero).devices.length, p.devices.length+2);
});

test('connected encoder ports follow the intended motor, wheel and reading, with no synthetic wheel when all are busy', () => {
  let panel = demo();
  const map = getField(panel.modules);
  const attached = panel.devices.filter(isEncoder);
  let od = map.odometry;
  assert.equal(installWheel(od, 'new','left',[]), od);
  od = installWheel(od,'new','right',attached);
  od = installWheel(od,'new','left',attached);
  assert.equal(od.left.channel,'E1');
  assert.equal(od.right.channel,'E2');
  assert.equal(installWheel(od,'new','side',attached.slice(0,2)),od);
  od.left.diameter=100;
  const encoder=connected(panel,'E1');
  panel = putModule(panel, { ...map, odometry: od });
  panel = putModule(panel, { ...group(panel,'sensors'), meters:[meterOutput(encoder)] });
  panel = round(putDevice(panel, { ...encoder, port:'Левая ось 01' }));
  assert.equal(getField(panel.modules).odometry.left.channel, 'Левая ось 01');
  assert.equal(getField(panel.modules).odometry.left.diameter, 100);
  const dc=group(panel,'dc');
  assert.equal(dc.motors[0].encoder, 'Левая ось 01');
  const controller = new Controller(panel.modules, false, panel.devices);
  const home=controller.snapshot().track;
  controller.set(dc,0,50);
  controller.tick(1000);
  controller.tick(1200);
  const now=controller.snapshot();
  assert.ok(now.data.encoders['Левая ось 01'] > 0);
  assert.equal(now.data.encoders.E2,0);
  assert.notDeepEqual(now.track.pose,home.pose);
  assert.equal(valuesOf(now.data)[group(panel,'sensors').meters[0].source],now.data.encoders['Левая ось 01']);
  controller.changeMode(true);
  assert.equal(controller.snapshot().commands.M1,0);
  const removed = round(disconnectDevice(panel,encoder.id));
  assert.equal(getField(removed.modules).odometry.left,null);
  assert.equal(group(removed,'dc').motors[0].encoder,'');
  assert(!group(removed,'sensors'));
  controller.changeMode(false, removed.modules, removed.devices);
  assert.equal(controller.snapshot().track.previous,null);
});

test('simulator accepts unplaced sensors and encoders, retains readings by ID and drops disconnected inputs', () => {
  const p = connect(connect(withDevices(singleSection([])), 'sensor', {port:'Input A'}),'encoder',{port:'E23'});
  const c = new Controller(p.modules,false,p.devices);
  c.setSensor('Input A',3.75);
  c.addCounts({E23:47});
  c.setSensor('S5',100);
  assert.deepEqual(c.snapshot().data.sensors,{'Input A':3.75});
  assert.deepEqual(c.snapshot().data.encoders,{E23:47});
  const changed=putDevice(putDevice(p,{...connected(p,'Input A'),port:'Вход 1'}),{...connected(p,'E23'),port:'09'});
  c.changeMode(true);
  c.changeMode(false,changed.modules,changed.devices);
  assert.deepEqual(c.snapshot().data.sensors,{'Вход 1':3.75});
  assert.deepEqual(c.snapshot().data.encoders,{'09':47});
  const empty=disconnectDevice(changed,connected(changed,'Вход 1').id);
  c.changeMode(false,empty.modules,empty.devices);
  assert.deepEqual(c.snapshot().data.sensors,{});
  c.resetSimulator();
  assert.deepEqual(c.snapshot().data.encoders,{'09':0});
});

test('camera selection, info and removal follow a shared camera across sections without deleting other devices', () => {
  const initial = demo();
  let panel = connect(initial,'camera',{source:'url',url:'http://example.test/shot.jpg',refresh:850});
  const device = connected(panel,'CAM2');
  const video = { ...getCamera(panel.modules), ...cameraOutput(device), mirror: true };
  panel = round(putModule(panel,video));
  assert.equal(group(panel,'cameraInfo').deviceId,device.id);
  panel = round(putDevice(panel,{ ...device,name:'Камера сверху',url:'https://example.test/2.png'}));
  assert.equal(getCamera(panel.modules).url,'https://example.test/2.png');
  assert.equal(getCamera(panel.modules).mirror,true);
  const after = round(disconnectDevice(panel,device.id));
  assert.equal(getCamera(after.modules),undefined);
  assert.equal(group(after,'cameraInfo'),undefined);
  assert.equal(after.sections.find(s => s.id==='video').cards.length,0);
  assert.ok(connected(after,'CAM1'));
  assert.ok(getField(after.modules));
  assert.equal(group(after,'dc').motors.length,2);
  assert.deepEqual(round(panel),panel);
});
test('additional drive wheels leave E3 free for a lateral encoder and speed follows a renamed wheel', () => {
  let panel = connect(demo(), 'encoder', {port:'E4'});
  panel = connect(panel,'sensor',{port:'S5',name:'Скорость',unit:'м/с'});
  const field = getField(panel.modules);
  let od = { ...field.odometry, chassis: { ...field.odometry.chassis, cells:['left','right','leftRear','side'] } };
  for (const slot of ['left','right','leftRear','side']) od = installWheel(od,'new',slot,panel.devices.filter(isEncoder));
  assert.equal(od.leftRear.channel,'E4');
  assert.equal(od.side.channel,'E3');
  panel = round(putModule(panel,{ ...field, odometry: od }));
  const c = new Controller(panel.modules,false,panel.devices);
  c.set(group(panel,'dc'),0,100);
  c.tick(1000);
  const speed = c.snapshot().data.sensors.S5;
  assert.ok(speed>0);
  const changed=round(putDevice(panel,{...connected(panel,'E1'),port:'Вал'}));
  c.changeMode(true);
  c.changeMode(false,changed.modules,changed.devices);
  c.set(group(changed,'dc'),0,100);
  c.tick(1200);
  assert.equal(c.snapshot().data.sensors.S5,speed);
  assert.ok(c.snapshot().data.encoders['Вал']>0);
});

test('a gallery shortcut selects only the newly connected device and keeps the existing modules intact', () => {
  for (const [type, kind] of [['servo', 'servo'], ['dc', 'dc'], ['bldc', 'bldc'], ['sensor', 'sensors'],
    ['encoder', 'sensors'], ['camera', 'camera'], ['camera', 'cameraInfo']]) {
    const before = demo();
    const device = suggestDevice(before.devices, type);
    const panel = putDevice(before, device);
    const unchanged = structuredClone(panel);
    const output = outputForDevice(kind, panel, device.id);
    assert.equal(output.kind, kind);
    assert.deepEqual(panel, unchanged);
    const saved = round(putModule(panel, output));
    assert.deepEqual(deviceModules(saved.modules, device.id).map(m => m.id), [output.id]);
    assert.equal(outputForDevice(kind, panel, 'missing'), undefined);
    assert.equal(outputForDevice(kind === 'camera' || kind === 'cameraInfo' ? 'dc' : 'camera', panel, device.id), undefined);
  }
});
