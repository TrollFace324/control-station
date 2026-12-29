const test = require('node:test');
const assert = require('node:assert/strict');
const { kinds, labels, makeModule, copyModule, boardIssue } = require('../.check/test-lib/model');
const { buttonIssue, isButtonId, newButton, upgradeButtons } = require('../.check/test-lib/buttons');
const { singleSection, blankSection, putSection, putModule, removeCard, screenBoard } = require('../.check/test-lib/sections');
const { newOutput, deviceModules, disconnectDevice, putDevice, suggestDevice } = require('../.check/test-lib/devices');
const { openStation, readProfile, exportProfile } = require('../.check/test-lib/profile');
const { Controller } = require('../.check/test-lib/controller');

const open = panel => openStation(JSON.parse(exportProfile(panel)));
const group = () => newOutput('buttons', [], []);
const ids = m => m.buttons.map(b => b.id);

test('the example JSON and previous panels open through the same path as saved station data', () => {
  for (const name of ['buttons', 'parallel', 'programs', 'servo-program']) {
    const data = require('../docs/' + name + '.json');
    const panel = openStation(JSON.stringify(data));
    const functional = panel.modules.find(m => m.kind === 'buttons');
    assert.ok(functional);
    assert.ok(!panel.modules.some(m => m.kind === 'program'));
    assert.deepEqual(openStation(exportProfile(panel)), panel);
    if (name === 'buttons') {
      assert.deepEqual(functional.buttons[0], { title: 'Зажать', id: 'BTN-0123456789' });
      assert.equal(functional.buttons.length, 4);
    } else assert.ok(functional.archivedPrograms.length > 0);
  }
});

test('the gallery offers a command panel without requiring a connected device', () => {
  assert.deepEqual(kinds.filter(kind => labels[kind] === 'Функциональный модуль'), ['buttons']);
  const m = group();
  assert.equal(m.buttons.length, 1);
  assert.equal(m.buttons[0].title, 'Кнопка 1');
  assert.match(m.buttons[0].id, /^BTN-[A-Z0-9]{10}$/);
  assert.equal(boardIssue([m]), undefined);
  const panel = open(singleSection([m]));
  assert.deepEqual(panel.modules, [m]);
  assert.deepEqual(panel.devices, []);
});

test('IDs survive renaming, deletion of a sibling, reordering and export', () => {
  const m = group();
  const first = m.buttons[0];
  const second = newButton([], m.buttons);
  const third = newButton([], [first, second]);
  assert.equal(third.title, 'Кнопка 3');
  const replacement = newButton([m], [third, first]);
  assert.equal(replacement.title, second.title);
  assert.equal(new Set([first, second, third, replacement].map(b => b.id)).size, 4);
  m.buttons = [third, { ...first, title: ' Захват ' }, replacement];
  const saved = open(singleSection([m]));
  assert.deepEqual(ids(saved.modules[0]), [third.id, first.id, replacement.id]);
  assert.equal(saved.modules[0].buttons[1].title, 'Захват');
  assert.deepEqual(readProfile(exportProfile(saved)), saved);
  assert.equal(upgradeButtons(saved), saved);
});

test('a shared module retains the same commands across tabs and an independent copy gets new IDs', () => {
  const m = group();
  for (let i = 1; i < 80; i++) m.buttons.push(newButton([], m.buttons));
  let p = singleSection([m]);
  const section = { ...blankSection(p), title: 'Захват' };
  p = putSection(p, section);
  p = open(putModule(p, m));
  assert.equal(p.modules.length, 1);
  assert.equal(p.sections[0].cards[0].id, p.sections[1].cards[0].id);
  assert.deepEqual(ids(screenBoard(p)[0]), ids(m));
  const copy = copyModule(m, p.modules);
  assert.equal(new Set([...ids(m), ...ids(copy)]).size, m.buttons.length * 2);
  assert.deepEqual(copy.buttons.map(b => b.title), m.buttons.map(b => b.title));
  p = open(putModule(p, copy));
  p = open(removeCard(p, m.id));
  assert.deepEqual(ids(p.modules.find(x => x.id === m.id)), ids(m));
  assert.deepEqual(ids(screenBoard(p)[0]), ids(copy));
});

test('invalid commands and duplicate IDs cannot enter a dashboard through import', () => {
  const first = group();
  const button = first.buttons[0];
  for (const id of ['', 'BTN-123', 'BTN-abcdefghij', 'BTN-1234567890 ', 'BTN-0123456789\n', 'BTN-1234567890X']) {
    assert.equal(isButtonId(id), false);
    assert.throws(() => openStation([{ ...first, buttons: [{ ...button, id }] }]));
  }
  for (const list of [[], [button, button], [{ ...button, title: '  ' }], [{ ...button, title: 'я'.repeat(41) }]]) {
    assert.ok(buttonIssue(list));
    assert.throws(() => openStation([{ ...first, buttons: list }]));
  }
  const other = { ...copyModule(first, [first]), buttons: [{ ...button, title: 'Другая' }] };
  assert.throws(() => openStation([first, other]), /ID кнопки/);
});

test('old single-script files and multi-script modules become inert, stable buttons', () => {
  const { programs, ...legacy } = makeModule('program');
  const blocks = [{ id: 'a', op: 'wait', seconds: .5 }];
  const first = { ...legacy, title: 'Пробный запуск', blocks };
  const second = { ...legacy, id: 'next', programs: [
    { id: 'p1', title: 'Поворот', blocks }, { id: 'p2', title: 'Захват', blocks },
  ] };
  const panel = openStation([first, second]);
  const [a, b] = panel.modules;
  assert.equal(a.buttons[0].title, first.title);
  assert.deepEqual(b.buttons.map(x => x.title), ['Поворот', 'Захват']);
  assert.deepEqual(b.archivedPrograms, second.programs);
  assert.equal(new Set([...ids(a), ...ids(b)]).size, 3);
  assert.deepEqual(openStation([first, second]), panel);
  assert.deepEqual(open(panel), panel);
  assert.ok(!('archivedPrograms' in copyModule(b, panel.modules)));
  const controller = new Controller(panel.modules);
  assert.equal(controller.sendButton(b.id, b.buttons[0].id), true);
  assert.equal(controller.programActive, false);
  assert.deepEqual(openStation([a, second]).modules, panel.modules);
  const colliding = { ...group(), id: 'custom', buttons: [b.buttons[0]] };
  const migrated = openStation([second, colliding]);
  assert.equal(boardIssue(migrated.modules), undefined);
  assert.notEqual(migrated.modules[0].buttons[0].id, colliding.buttons[0].id);
});

test('archived actuator actions do not bind devices to the new panel or run on press', () => {
  const servo = suggestDevice([], 'servo');
  const old = makeModule('program');
  old.programs[0].blocks = [{ id: 'move', op: 'servo', deviceId: servo.id, angle: 45, speed: 90, wait: true }];
  const p = openStation(putDevice({ ...singleSection([old]), devices: [] }, servo));
  assert.deepEqual(deviceModules(p.modules, servo.id), []);
  const after = open(disconnectDevice(p, servo.id));
  assert.deepEqual(after.devices, []);
  assert.deepEqual(after.modules, p.modules);
  const control = new Controller(after.modules);
  assert.ok(control.sendButton(old.id, after.modules[0].buttons[0].id));
  assert.equal(control.programActive, false);
});
