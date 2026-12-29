import { allSlots, chassisIssue, defaultChassis, installed, standardSlots, type Chassis, type WheelSlot } from './chassis';
import { buttonIssue, copyButtons, newButton } from './buttons';
import type { Block } from './program/blocks';
export type { WheelSlot } from './chassis';

export type Alliance = 'red' | 'blue';
export type DriveKind = 'dc' | 'bldc';
export type Kind = DriveKind | 'sensors' | 'camera' | 'cameraInfo' | 'field' | 'servo' | 'buttons' | 'program';
export type CameraSource = 'sample' | 'device' | 'url';
export type CameraProperty = 'source' | 'resolution' | 'state' | 'fps' | 'delay';
export type Span = 4 | 6 | 8 | 12;
export type Size = 'compact' | 'normal' | 'large';

interface Base {
  id: string;
  title: string;
  span: Span;
  size: Size;
}
export interface Motor {
  deviceId?: string;
  // Slider direction belongs to this module output. Older profiles use horizontal sliders.
  vertical?: boolean;
  port: string;
  name: string;
  limit: number;
  reverse: boolean;
  encoder: string;
}
export interface Motors extends Base {
  kind: DriveKind;
  motors: Motor[];
  linked: boolean;
  showLinkButton?: boolean;
}
export interface Servos extends Base {
  kind: 'servo';
  deviceIds: string[];
  verticalIds?: string[];
}
export interface ProgramScript { id: string; title: string; blocks: Block[] }
export interface Program extends Base { kind: 'program'; programs: ProgramScript[] }
export interface CommandButton { id: string; title: string }
export interface ButtonModule extends Base {
  kind: 'buttons';
  buttons: CommandButton[];
  // Retained only when opening a project that used the old block editor.
  archivedPrograms?: ProgramScript[];
}
export interface Meter {
  deviceId?: string;
  // Kept as "source" in v2 profiles. The editor works with device ports.
  source: string;
  name: string;
  unit: string;
  precision: number;
  view: 'line' | 'bar' | 'number';
  min: number;
  max: number;
}
export interface Sensors extends Base { kind: 'sensors'; meters: Meter[] }
export interface Camera extends Base {
  deviceId?: string;
  kind: 'camera';
  source: CameraSource;
  url: string;
  facing: 'front' | 'back';
  crosshair: boolean;
  refresh: number;
  mirror: boolean;
}
export interface CameraInfo extends Base {
  kind: 'cameraInfo';
  properties: CameraProperty[];
  deviceId?: string;
  // A string follows a specific preview, null pins the device, absent in legacy files.
  cameraId?: string | null;
}
export interface Start { cell: string; heading: number }
export const wheelSlots = standardSlots;
export interface Wheel {
  deviceId?: string;
  channel: string;
  inverted: boolean;
  diameter: number;
  ticks: number;
}
export interface Odometry extends Record<WheelSlot, Wheel | null> {
  enabled: boolean;
  trail: boolean;
  tile: number;
  track: number;
  chassis: Chassis;
  offset: number;
}
export interface Field extends Base {
  kind: 'field';
  alliance: Alliance;
  starts: Record<Alliance, Start>;
  odometry: Odometry;
  interactive: boolean;
  view: 'plan';
  showTower: boolean;
  coordinates: boolean;
}
export type Module = Motors | Sensors | Camera | CameraInfo | Field | Servos | ButtonModule | Program;
export type Board = Module[];
export type Values = Record<string, number>;
export const encoders = Array.from({ length: 8 }, (_, i) => 'E' + (i + 1));
export const devicePortLength = 40;
export const motorPortLength = devicePortLength;
export const motorsPerGroup = 8;
const ports = (kind: DriveKind) => encoders.map((_, i) => (kind === 'dc' ? 'M' : 'B') + (i + 1));
export const allPorts = [...ports('dc'), ...ports('bldc')];
export function validDevicePort(value: string) {
  const port = value.trim();
  return port.length > 0 && port.length <= devicePortLength && !/[\x00-\x1f\x7f]/.test(port);
}
// Existing profiles use M1, B1 etc. directly. Keep other port names separate
// from sensor and encoder keys, even when a port is named "speed" or "E1".
export const rpmSource = (port: string) => allPorts.includes(port) ? port : 'rpm:' + port;
export function isRpmSource(source: string) {
  return allPorts.includes(source) || (source.startsWith('rpm:') && validDevicePort(source.slice(4)));
}
// Escape a literal port that begins like a stored RPM reference. Only the
// profile and history use these prefixes. The device and user see raw ports.
const sourcePrefix = /^(?:rpm|sensor):/;
export const sensorSource = (port: string) => sourcePrefix.test(port) ? 'sensor:' + port : port;
export const meterPort = (source: string) => source.replace(sourcePrefix, '');
export const validMeterSource = (source: string) => validDevicePort(meterPort(source));
// Each simulated input has a short port name. The original sensor names stay
// readable for profiles made before the port editor.
export const simulatorPorts = new Map([
  ['S1', 'battery'], ['S2', 'temperature'], ['S3', 'distance'], ['S4', 'current'], ['S5', 'speed'],
]);
const builtinPorts = new Set([...encoders, ...simulatorPorts.keys(), ...simulatorPorts.values()]);
export function sourceForPort(port: string, board: Board) {
  if (builtinPorts.has(port)) return port;
  const drive = board.some(m => isMotors(m) && m.motors.some(d => d.port === port));
  return drive ? rpmSource(port) : sensorSource(port);
}
export function cleanMeter(meter: Meter, board: Board): Meter {
  if (meter.deviceId) return { ...meter, name: meter.name.trim() };
  const port = meterPort(meter.source).trim();
  // Keep explicit RPM bindings from older profiles, even when the name is
  // also used by a built-in sensor. Resolve new ports against the whole board.
  const source = isRpmSource(meter.source) ? rpmSource(port) : sourceForPort(port, board);
  return { ...meter, name: meter.name.trim(), source };
}
export const alliances = { red: 'Красный', blue: 'Синий' };
export const defaultStartCell: Record<Alliance, string> = { blue: 'E2', red: 'B5' };
const zones = { red: ['A3', 'D2', 'B5', 'A6'], blue: ['C5', 'E2', 'F1', 'F4'] };
export function cellAlliance(cell: string): Alliance | undefined {
  if (zones.red.includes(cell)) return 'red';
  if (zones.blue.includes(cell)) return 'blue';
}
export const labels: Record<Kind, string> = {
  field: 'Карта поля', dc: 'Моторы', bldc: 'БЛДС-моторы',
  sensors: 'Датчики', camera: 'Камера', cameraInfo: 'Данные камеры',
  servo: 'Сервоприводы', buttons: 'Функциональный модуль', program: 'Функциональный модуль',
};
export const cameraFields: Record<CameraProperty, string> = {
  source: 'Источник', resolution: 'Разрешение', state: 'Состояние', fps: 'Частота', delay: 'Задержка',
};
export const cameraSources: Record<CameraSource, string> = {
  sample: 'Тестовый кадр', device: 'Камера устройства', url: 'Камера робота',
};
export const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
export const format = (v: number, decimals = 0) => {
  if (!Number.isFinite(v)) return '–';
  const [whole, fraction] = v.toFixed(decimals).split('.');
  return whole!.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction ? ',' + fraction : '');
};
export function wheel(channel: string): Wheel {
  return { channel, inverted: false, diameter: 96, ticks: 560 };
}
export function mountedPorts(od: Odometry): string[] {
  return installed(od).map(m => m.wheel.channel.trim());
}
export function cleanWheels(od: Odometry): Odometry {
  const result = { ...od };
  for (const slot of allSlots) {
    const config = od[slot];
    if (config) result[slot] = { ...config, channel: config.channel.trim() };
  }
  return result;
}
export function wheelIssue(od: Odometry, slot: WheelSlot): string | undefined {
  const w = od[slot];
  if (!w) return;
  const port = w.channel.trim();
  if (!validDevicePort(port)) return 'Укажите порт каждого установленного энкодера.';
  if (allSlots.some(other => other !== slot && od[other]?.channel.trim() === port)) return 'Укажите разные порты для энкодеров.';
  if (!(w.diameter >= 1 && w.diameter <= 2500)) return 'Укажите диаметр колеса от 1 до 2.500 мм.';
  if (!(w.ticks >= 1 && w.ticks <= 10000000)) return 'Укажите от 1 до 10.000.000 импульсов за оборот.';
}
// Suggest the next free port, without tying the type of drive to its text.
export function nextMotor(board: Board, kind: DriveKind): Motor {
  const configured = board.filter(isMotors).flatMap(m => m.motors);
  const used = new Set(configured.map(m => m.port.trim()));
  const dc = kind === 'dc';
  const prefix = dc ? 'M' : 'B';
  let n = 1;
  while (used.has(prefix + n)) n++;
  const free = encoders.filter(e => !configured.some(m => m.encoder === e));
  const preferred = encoders[n - 1];
  const encoder = dc ? (preferred && free.includes(preferred) ? preferred : free[0] ?? '') : '';
  let ordinal = n;
  const names = new Set(board.filter(isMotors).filter(m => m.kind === kind).flatMap(m => m.motors.map(d => d.name.trim())));
  while (names.has('Мотор ' + ordinal)) ordinal++;
  return { port: prefix + n, name: 'Мотор ' + ordinal, limit: dc ? 100 : 6000, reverse: false, encoder };
}
function meter(source: string, name: string, unit: string, precision: number, min: number, max: number): Meter {
  return { source, name, unit, precision, min, max, view: 'line' };
}
export const signals = [
  meter('S1', 'Напряжение', 'В', 2, 9, 13),
  meter('S2', 'Температура', '°C', 1, 0, 80),
  meter('S3', 'Расстояние', 'см', 1, 0, 300),
  meter('S4', 'Ток', 'А', 2, 0, 25),
  meter('S5', 'Скорость', 'м/с', 2, -1.5, 1.5),
  ...encoders.map(k => meter(k, 'Энкодер ' + k, 'имп.', 0, -5000, 5000)),
  ...allPorts.map(k => meter(k, 'Обороты ' + k, 'об/мин', 0, k[0] === 'M' ? -180 : -6000, k[0] === 'M' ? 180 : 6000)),
];
export function signalsFor(board: Board) {
  const choices = new Map(signals.map(signal => [signal.source, signal]));
  for (const group of board.filter(isMotors)) {
    for (const m of group.motors) {
      const source = rpmSource(m.port);
      const maximum = group.kind === 'dc' ? 180 : m.limit;
      choices.set(source, meter(source, 'Обороты ' + m.port, 'об/мин', 0, -maximum, maximum));
    }
  }
  return [...choices.values()];
}
export function nextMeter(board: Board, group: Sensors): Meter {
  const used = new Set([...board.filter(m => m.id !== group.id), group].flatMap(m =>
    m.kind === 'sensors' ? m.meters.map(d => meterPort(d.source).trim()) : isMotors(m) ? m.motors.map(d => d.port) : []));
  for (const [port, legacy] of simulatorPorts) if (used.has(legacy)) used.add(port);
  let n = 1;
  while (used.has('S' + n)) n++;
  const port = 'S' + n;
  const preset = signals.find(s => s.source === port);
  return preset ? { ...preset } : meter(port, 'Датчик ' + n, '', 1, 0, 100);
}
export function fieldDefaults(): Field {
  return {
    id: 'field', kind: 'field', title: labels.field, span: 6, size: 'normal',
    alliance: 'blue',
    starts: {
      blue: { cell: defaultStartCell.blue, heading: 225 },
      red: { cell: defaultStartCell.red, heading: 45 },
    },
    odometry: {
      enabled: true, trail: true, tile: 600, track: 320,
      chassis: defaultChassis(), left: null, right: null, side: null, offset: 0,
      leftFront: null, rightFront: null, leftRear: null, rightRear: null,
    },
    interactive: true, view: 'plan', showTower: true, coordinates: true,
  };
}
function moduleIdentity(kind: Kind, board: Board, title = labels[kind]) {
  const ids = new Set(board.map(m => m.id));
  const titles = new Set(board.map(m => m.title));
  let n = 1;
  while (ids.has(n === 1 ? kind : kind + '-' + n)) n++;
  const id = n === 1 ? kind : kind + '-' + n;
  const name = (i: number) => {
    const suffix = i === 1 ? '' : ' ' + i;
    return title.slice(0, 40 - suffix.length).trimEnd() + suffix;
  };
  while (titles.has(name(n))) n++;
  return { id, title: name(n) };
}
export function copyModule(source: Module, board: Board): Module {
  // Modules are plain profile data. Copy nested wheel slots, starts and meters,
  // keeping their references to the same connected devices.
  const copy: Module = JSON.parse(JSON.stringify(source));
  const title = source.title.replace(/ \d+$/, '') || source.title;
  const identity = moduleIdentity(source.kind, board, title);
  if (copy.kind === 'buttons') return copyButtons(copy, board, identity);
  return { ...copy, ...identity };
}
// Orientation follows a device within one card, even when its port or order changes.
export function withServoOutputs(m: Servos, deviceIds: string[], verticalIds?: string[]): Servos {
  const selected = new Set(deviceIds);
  const vertical = [...new Set(verticalIds ?? m.verticalIds)].filter(id => selected.has(id));
  const result = { ...m, deviceIds };
  if (vertical.length) result.verticalIds = vertical;
  else delete result.verticalIds;
  return result;
}
export function makeModule(kind: Kind, board: Board = []): Module {
  const identity = moduleIdentity(kind, board);
  const base = { ...identity, span: 4, size: 'normal' } as const;
  switch (kind) {
    case 'servo': return { ...base, kind, deviceIds: [] };
    case 'buttons': return { ...base, kind, buttons: [newButton(board, [])] };
    case 'program': return { ...base, kind, programs: [{ id: 'p1', title: 'Программа 1', blocks: [] }] };
    case 'field': return { ...fieldDefaults(), ...identity };
    case 'camera': return { ...base, kind, span: 6, source: 'sample', facing: 'back', url: '', crosshair: true, mirror: false, refresh: 250 };
    case 'cameraInfo': return { ...base, kind, span: 6, properties: ['source', 'resolution', 'state'] };
    case 'sensors': return { ...base, kind, meters: signals.slice(0, 3).map(s => ({ ...s })) };
    default: {
      const group: Motors = { ...base, kind, motors: [], linked: false };
      for (let i = 0; i < 2; i++) {
        const drive = nextMotor([...board, group], kind);
        if (drive.port === 'M1') drive.name = 'Левый';
        if (drive.port === 'M2') drive.name = 'Правый';
        group.motors.push(drive);
      }
      return group;
    }
  }
}
type GalleryKind = Exclude<Kind, 'program'>;
const initialKinds: GalleryKind[] = ['field', 'camera', 'cameraInfo', 'dc', 'bldc', 'sensors'];
export const kinds: GalleryKind[] = [...initialKinds, 'servo', 'buttons'];
export const defaultBoard = (): Board => initialKinds.map(k => makeModule(k));
export const isMotors = (m: Module): m is Motors => m.kind === 'dc' || m.kind === 'bldc';
export const isField = (m: Module): m is Field => m.kind === 'field';
export const getField = (board: Board, id?: string) => board.find((m): m is Field => isField(m) && (id === undefined || m.id === id));
export const getCamera = (board: Board) => board.find((m): m is Camera => m.kind === 'camera');
export function activeStart(field: Field) {
  return field.starts[field.alliance];
}
export function patchStart(field: Field, patch: Partial<Start>): Field {
  const alliance = patch.cell === undefined ? field.alliance : cellAlliance(patch.cell);
  if (!alliance) return field;
  const previous = field.starts[alliance];
  const start = { ...previous, ...patch };
  if (previous.cell === start.cell && previous.heading === start.heading) {
    return field.alliance === alliance ? field : { ...field, alliance };
  }
  return { ...field, alliance, starts: { ...field.starts, [alliance]: start } };
}
export function setStartCell(field: Field, cell: string): Field {
  return patchStart(field, { cell });
}
export function replaceModule(board: Board, next: Module) {
  return board.map(m => m.id === next.id ? next : m);
}
export function move<T>(items: T[], from: number, to: number) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= items.length ||
    to < 0 || to >= items.length || from === to) return items;
  const next = [...items];
  next.splice(to, 0, next.splice(from, 1)[0]!);
  return next;
}
export function programNameIssue(scripts: ProgramScript[], script: ProgramScript): string | undefined {
  const title = script.title.trim();
  if (!title) return 'Укажите название программы.';
  if (title.length > 40) return 'В названии программы должно быть не больше 40 символов.';
  const key = title.toLowerCase();
  if (scripts.some(s => s.id !== script.id && s.title.trim().toLowerCase() === key)) {
    return 'Программа с таким названием уже есть в этом модуле.';
  }
}
export function validateModule(m: Module): string | undefined {
  if (!m.title.trim()) return 'Укажите название модуля.';
  if (m.kind === 'buttons') return buttonIssue(m.buttons);
  if (m.kind === 'servo') {
    if (!m.deviceIds.length) return 'Выберите хотя бы один сервопривод.';
    const selected = new Set(m.deviceIds);
    if (selected.size !== m.deviceIds.length) return 'Сервопривод уже выбран в этом модуле.';
    if (m.verticalIds) {
      if (new Set(m.verticalIds).size !== m.verticalIds.length) return 'Вертикальный ползунок одного сервопривода указан дважды.';
      if (m.verticalIds.some(id => !selected.has(id))) return 'Вертикальный ползунок назначен сервоприводу вне этого модуля.';
    }
  }
  if (m.kind === 'program') {
    if (!m.programs.length) return 'Добавьте хотя бы одну программу.';
    if (new Set(m.programs.map(s => s.id)).size !== m.programs.length) return 'Идентификаторы программ в модуле должны быть уникальными.';
    for (const script of m.programs) {
      const issue = programNameIssue(m.programs, script);
      if (issue) return issue;
      if (!script.blocks.length) return '«' + script.title.trim() + '» · Добавьте хотя бы один блок.';
    }
  }
  if (isMotors(m)) {
    if (!m.motors.length || m.motors.some(d => !d.name.trim())) return 'Укажите название каждого мотора.';
    if (m.motors.some(d => !validDevicePort(d.port))) return 'Укажите порт каждого мотора.';
    const list = m.motors.map(d => d.encoder).filter(Boolean);
    if (new Set(list).size !== list.length) return 'Для каждого мотора нужен отдельный канал энкодера.';
  }
  if (m.kind === 'field') {
    if (cellAlliance(m.starts.blue.cell) !== 'blue' || cellAlliance(m.starts.red.cell) !== 'red') {
      return 'Для старта выберите клетку цвета своего союза.';
    }
    const invalidChassis = chassisIssue(m.odometry);
    if (invalidChassis) return invalidChassis;
    for (const slot of allSlots) {
      const error = wheelIssue(m.odometry, slot);
      if (error) return error;
    }
  }
  if (m.kind === 'sensors') {
    const invalid = m.meters.findIndex(v => !validMeterSource(v.source));
    if (invalid >= 0) return 'Укажите порт устройства для датчика № ' + (invalid + 1) + '.';
    if (m.meters.some(v => !v.name.trim())) return 'Укажите подпись каждого датчика.';
    if (m.meters.some(v => v.max <= v.min)) return 'Максимум шкалы должен быть больше минимума.';
  }
  if (m.kind === 'camera' && m.source === 'url' && !/^https?:\/\/[^\s]+$/i.test(m.url.trim())) return 'Укажите полный HTTP или HTTPS адрес кадра.';
  if (m.kind === 'cameraInfo' && !m.properties.length) return 'Выберите хотя бы один показатель.';
}
export function boardIssue(board: Board): string | undefined {
  if (new Set(board.map(m => m.id)).size !== board.length) return 'Идентификаторы модулей должны быть уникальными.';
  const occupied = new Map<string, { kind: DriveKind; motor: Motor }>();
  const channels = new Set<string>();
  for (const group of board.filter(isMotors)) {
    const local = new Set<string>();
    for (const motor of group.motors) {
      const port = motor.port.trim();
      const previous = occupied.get(port);
      if (previous) {
        // Two views of one device share a command. Distinct hardware and
        // legacy profiles without a device ID still require unique ports.
        const other = previous.motor;
        if (local.has(port) || !motor.deviceId || motor.deviceId !== other.deviceId || previous.kind !== group.kind ||
          motor.limit !== other.limit || motor.reverse !== other.reverse || motor.encoder !== other.encoder) {
          return 'Порт «' + port + '» уже назначен другому мотору.';
        }
      } else {
        occupied.set(port, { kind: group.kind, motor });
        if (motor.encoder && channels.has(motor.encoder)) return 'Один энкодер назначен нескольким моторам. Проверьте каналы.';
        if (motor.encoder) channels.add(motor.encoder);
      }
      local.add(port);
    }
  }
  const commandIds = new Set<string>();
  for (const m of board) {
    const issue = validateModule(m);
    if (issue) return m.title + ' · ' + issue;
    if (m.kind === 'buttons') for (const button of m.buttons) {
      if (commandIds.has(button.id)) return 'ID кнопки ' + button.id + ' уже используется в другом модуле.';
      commandIds.add(button.id);
    }
  }
}
