import { allSlots } from './chassis';
import { cameraSources, encoders, isMotors, isRpmSource, makeModule, meterPort, rpmSource, sensorSource, signals,
  validDevicePort, withServoOutputs, type Board, type Camera, type DriveKind, type Kind, type Meter, type Module, type Motor, type Wheel } from './model';
import { removeEmptyCards, type Workspace } from './sections';
import { detachDevice, programReferences, checkBindings } from './program/blocks';

interface Connection { id: string; name: string; port: string }
export type DriveDevice = Connection & { kind: DriveKind; limit: number; reverse: boolean };
export type ServoDevice = Connection & { kind: 'servo'; min: number; max: number; home: number; speed: number };
export type SensorDevice = Connection & { kind: 'sensor'; unit: string };
export type EncoderDevice = Connection & { kind: 'encoder'; motorId?: string };
export type CameraDevice = Connection & { kind: 'camera' } & Pick<Camera, 'source' | 'url' | 'facing' | 'refresh'>;
export type Device = DriveDevice | ServoDevice | SensorDevice | EncoderDevice | CameraDevice;
export type DeviceKind = Device['kind'];
export type ReadingDevice = Exclude<Device, CameraDevice>;
export const deviceKinds = ['dc', 'bldc', 'servo', 'sensor', 'encoder', 'camera'] as const;
export const deviceNames = { dc: 'Мотор', bldc: 'БЛДС-мотор', servo: 'Сервопривод', sensor: 'Датчик', encoder: 'Энкодер', camera: 'Камера' };
export const deviceGroups = { dc: 'Моторы', bldc: 'БЛДС-моторы', servo: 'Сервоприводы', sensor: 'Датчики', encoder: 'Энкодеры', camera: 'Камеры' };
export const isDrive = (d: Device): d is DriveDevice => d.kind === 'dc' || d.kind === 'bldc';
export const isServo = (d: Device): d is ServoDevice => d.kind === 'servo';
export const isEncoder = (d: Device): d is EncoderDevice => d.kind === 'encoder';
export const isCamera = (d: Device): d is CameraDevice => d.kind === 'camera';
export const isReading = (d: Device): d is ReadingDevice => !isCamera(d);
export const portLabel = (d: Device) => d.port + ' · ' + d.name;
function nextId(devices: Device[], prefix = 'device') {
  const used = new Set(devices.map(d => d.id));
  let n = 1;
  while (used.has(prefix + '-' + n)) n++;
  return prefix + '-' + n;
}

export function suggestDevice(devices: Device[], kind: DeviceKind): Device {
  const prefix = { dc: 'M', bldc: 'B', servo: 'SV', sensor: 'S', encoder: 'E', camera: 'CAM' }[kind];
  const occupied = new Set(devices.map(d => d.port));
  let n = 1;
  while (occupied.has(prefix + n)) n++;
  const port = prefix + n;
  const item = { id: nextId(devices, 'device-' + Date.now().toString(36)), port, name: deviceNames[kind] + ' ' + n };
  switch (kind) {
    case 'servo': return { ...item, kind, min: 0, max: 180, home: 90, speed: 90 };
    case 'dc': case 'bldc': return { ...item, kind, limit: kind === 'dc' ? 100 : 6000, reverse: false };
    case 'sensor': {
      const preset = signals.find(s => s.source === port);
      return { ...item, kind, name: preset?.name ?? item.name, unit: preset?.unit ?? '' };
    }
    case 'encoder': return { ...item, kind };
    case 'camera': return { ...item, kind, source: 'sample', url: '', facing: 'back', refresh: 250 };
  }
}

export function deviceIssue(d: Device, devices: Device[]) {
  if (!d.name.trim()) return 'Укажите название устройства.';
  if (!validDevicePort(d.port)) return 'Укажите порт устройства.';
  const existing = devices.find(item => item.id === d.id);
  if (existing && existing.kind !== d.kind) return 'Тип подключённого устройства нельзя изменить.';
  // Old profiles could share a port label between different buses. Preserve such bindings on rename.
  const other = devices.find(item => item.id !== d.id && item.port === d.port.trim() &&
    (existing?.port !== d.port.trim() || d.kind === item.kind || (isDrive(d) && isDrive(item))));
  if (other) return 'Порт «' + other.port + '» уже занят устройством «' + other.name + '».';
  if (isServo(d)) {
    if (!(d.min >= 0 && d.max <= 360 && d.min < d.max)) return 'Задайте диапазон от 0 до 360°. Максимум должен быть больше минимума.';
    if (!(d.home >= d.min && d.home <= d.max)) return 'Начальный угол должен входить в диапазон сервопривода.';
    if (!(d.speed >= 1 && d.speed <= 3600)) return 'Укажите скорость от 1 до 3.600 °/с.';
  }
  if (d.kind === 'encoder' && d.motorId) {
    if (!devices.some(item => isDrive(item) && item.id === d.motorId)) return 'Не найден мотор энкодера.';
    if (devices.some(item => isEncoder(item) && item.id !== d.id && item.motorId === d.motorId)) return 'У мотора уже есть энкодер.';
  }
  if (d.kind === 'camera' && d.source === 'url' && !/^https?:\/\/[^\s]+$/i.test(d.url.trim())) return 'Укажите полный HTTP или HTTPS адрес кадра.';
}

// The runtime keeps its existing port-based protocol. IDs are the persistent link to hardware.
export function driveOutput(d: DriveDevice, devices: Device[]): Motor {
  const encoder = devices.find(e => isEncoder(e) && e.motorId === d.id);
  return { deviceId: d.id, name: d.name, port: d.port, limit: d.limit, reverse: d.reverse, encoder: encoder?.port ?? '' };
}
export function cameraOutput(d: CameraDevice) {
  return { deviceId: d.id, source: d.source, url: d.url, facing: d.facing, refresh: d.refresh };
}
export function meterOutput(d: ReadingDevice): Meter {
  if (isServo(d)) return { deviceId: d.id, source: sensorSource(d.port), name: d.name, unit: '°',
    view: 'bar', precision: 1, min: d.min, max: d.max };
  const source = isDrive(d) ? rpmSource(d.port) : sensorSource(d.port);
  const preset = signals.find(s => s.source === d.port);
  const bound = isDrive(d) ? d.kind === 'dc' ? 180 : d.limit : 5000;
  const regular = d.kind === 'sensor';
  return { deviceId: d.id, source, name: isDrive(d) ? ('Обороты · ' + d.name).slice(0, 32) : d.name,
    unit: regular ? d.unit : isDrive(d) ? 'об/мин' : 'имп.', view: 'line', precision: regular ? preset?.precision ?? 1 : 0,
    min: regular ? preset?.min ?? 0 : -bound, max: regular ? preset?.max ?? 100 : bound };
}
export function deviceModules(board: Board, id: string) {
  return board.filter(m => {
    if (m.kind === 'buttons') return false;
    if (m.kind === 'program') return m.programs.some(script => programReferences(script.blocks, id));
    if (m.kind === 'servo') return m.deviceIds.includes(id);
    if (isMotors(m)) return m.motors.some(x => x.deviceId === id);
    if (m.kind === 'sensors') return m.meters.some(x => x.deviceId === id);
    if (m.kind === 'field') return allSlots.some(s => m.odometry[s]?.deviceId === id);
    return m.deviceId === id;
  });
}
export function availableDrives(devices: Device[], kind: DriveKind) {
  return devices.filter((d): d is DriveDevice => d.kind === kind);
}
export function newOutput(kind: Kind, board: Board, devices: Device[]): Module {
  const m = makeModule(kind, board);
  if (isMotors(m)) return { ...m, motors: [] };
  if (m.kind === 'sensors') return { ...m, meters: [] };
  if (m.kind === 'camera' || m.kind === 'cameraInfo') {
    const cameras = devices.filter(isCamera);
    const videos = board.filter(item => item.kind === 'camera');
    const info = board.filter(item => item.kind === 'cameraInfo');
    if (m.kind === 'camera') {
      const used = new Set(videos.map(v => v.deviceId));
      const device = cameras.find(d => !used.has(d.id)) ?? cameras[0];
      if (device) return { ...m, ...cameraOutput(device) };
    } else {
      const paired = new Set(info.map(item => item.cameraId));
      const video = videos.reverse().find(v => !paired.has(v.id)) ?? videos[0];
      if (video) return { ...m, cameraId: video.id, deviceId: video.deviceId };
      if (cameras[0]) return { ...m, deviceId: cameras[0].id, cameraId: null };
    }
  }
  return m;
}

// The device dialog also allows changing the type before connecting. Only open
// the requested module if the final device can actually be displayed there.
export function outputForDevice(kind: Kind, panel: Workspace, id: string): Module | undefined {
  const devices = panel.devices ?? [];
  const device = devices.find(d => d.id === id);
  if (!device) return;
  const module = newOutput(kind, panel.modules, devices);
  if (isMotors(module) && isDrive(device) && device.kind === module.kind) {
    return { ...module, motors: [driveOutput(device, devices)] };
  }
  if (module.kind === 'servo' && isServo(device)) return withServoOutputs(module, [id]);
  if (module.kind === 'sensors' && isReading(device)) return { ...module, meters: [meterOutput(device)] };
  if (module.kind === 'camera' && isCamera(device)) return { ...module, ...cameraOutput(device) };
  if (module.kind === 'cameraInfo' && isCamera(device)) return { ...module, deviceId: id, cameraId: null };
}

// Rebuild projections on a device edit or import. Keep per-module formatting and wheel calibration.
function projectBoard(board: Board, devices: Device[], previous: Device[] = devices): Board {
  const map = new Map(devices.map(d => [d.id, d]));
  const resolve = (id?: string) => {
    const found = id && map.get(id);
    if (!found) throw new Error('В модуле указано отсутствующее устройство.');
    return found;
  };
  const mismatch = () => { throw new Error('Тип устройства не подходит модулю.'); };
  return board.map((m): Module => {
    if (m.kind === 'buttons') return m;
    if (m.kind === 'servo') {
      if (!m.deviceIds.every(id => isServo(resolve(id)))) return mismatch();
      return m;
    }
    if (m.kind === 'program') {
      for (const script of m.programs) {
        const problem = checkBindings(script.blocks, map);
        if (problem) throw new Error(m.title + ' · ' + script.title + ' · ' + problem);
      }
      return m;
    }
    if (isMotors(m)) return { ...m, motors: m.motors.map(item => {
      const d = resolve(item.deviceId);
      return isDrive(d) && d.kind === m.kind ? { ...item, ...driveOutput(d, devices) } : mismatch();
    }) };
    if (m.kind === 'sensors') return { ...m, meters: m.meters.map(item => {
      const d = resolve(item.deviceId);
      if (!isReading(d)) return mismatch();
      const old = previous.find(x => x.id === d.id);
      const before = old && isReading(old) && meterOutput(old);
      const current = meterOutput(d);
      return { ...item, source: current.source, name: before && item.name === before.name ? current.name : item.name,
        unit: before && item.unit === before.unit ? current.unit : item.unit };
    }) };
    if (m.kind === 'field') {
      const odometry = { ...m.odometry };
      for (const slot of allSlots) {
        const w = odometry[slot];
        if (!w) continue;
        const d = resolve(w.deviceId);
        if (!isEncoder(d)) return mismatch();
        odometry[slot] = { ...w, channel: d.port };
      }
      return { ...m, odometry };
    }
    if (m.kind === 'cameraInfo' && !m.deviceId && !devices.some(isCamera)) return m;
    const d = resolve(m.deviceId);
    if (!isCamera(d)) return mismatch();
    return m.kind === 'camera' ? { ...m, ...cameraOutput(d) } : m;
  });
}

export function readConnections(panel: Workspace, devices: Device[]): Workspace {
  if (new Set(devices.map(d => d.id)).size !== devices.length) throw new Error('Повтор идентификатора устройства.');
  for (const d of devices) {
    const issue = deviceIssue(d, devices);
    if (issue) throw new Error(issue);
  }
  const videos = panel.modules.filter(m => m.kind === 'camera');
  // In older device profiles the only readout implicitly followed the only
  // video. Preserve that link without changing explicitly pinned devices.
  const only = videos.length === 1 ? videos[0] : undefined;
  const modules = projectBoard(panel.modules, devices).map(m =>
    m.kind === 'cameraInfo' && m.cameraId === undefined && only && m.deviceId === only.deviceId
      ? { ...m, cameraId: only.id } : m);
  const byId = new Map(modules.map(m => [m.id, m]));
  for (const info of modules) {
    if (info.kind !== 'cameraInfo' || !info.cameraId) continue;
    const video = byId.get(info.cameraId);
    if (video?.kind !== 'camera' || video.deviceId !== info.deviceId) throw new Error('Проверьте источник данных камеры.');
  }
  return { ...panel, devices, modules };
}

export function putDevice(panel: Workspace, item: Device): Workspace {
  const old = panel.devices ?? [];
  const d = { ...item, port: item.port.trim(), name: item.name.trim() };
  if (d.kind === 'camera') d.url = d.url.trim();
  if (d.kind === 'sensor') d.unit = d.unit.trim();
  const issue = deviceIssue(d, old);
  if (issue) throw new Error(issue);
  const devices = old.some(x => x.id === d.id) ? old.map(x => x.id === d.id ? d : x) : [...old, d];
  const board = panel.modules.map(m => m.kind === 'cameraInfo' && !m.deviceId && isCamera(d) ? { ...m, deviceId: d.id } : m);
  return { ...panel, devices, modules: projectBoard(board, devices, old) };
}
export function disconnectDevice(panel: Workspace, id: string): Workspace {
  const devices = (panel.devices ?? []).filter(d => d.id !== id).map(d => {
    if (!isEncoder(d) || d.motorId !== id) return d;
    const { motorId, ...free } = d;
    return free;
  });
  const kept: Board = [];
  for (const m of panel.modules) {
    if (isMotors(m)) {
      const motors = m.motors.filter(x => x.deviceId !== id);
      if (motors.length) kept.push({ ...m, motors });
    } else if (m.kind === 'sensors') {
      const meters = m.meters.filter(x => x.deviceId !== id);
      if (meters.length) kept.push({ ...m, meters });
    } else if (m.kind === 'field') {
      const odometry = { ...m.odometry };
      for (const s of allSlots) if (odometry[s]?.deviceId === id) odometry[s] = null;
      kept.push({ ...m, odometry });
    } else if (m.kind === 'servo') {
      const deviceIds = m.deviceIds.filter(other => other !== id);
      if (deviceIds.length) kept.push(withServoOutputs(m, deviceIds));
    } else if (m.kind === 'program') {
      const programs = m.programs.map(script => ({ ...script, blocks: detachDevice(script.blocks, id) }));
      kept.push({ ...m, programs });
    } else if (m.kind === 'buttons' || m.deviceId !== id) kept.push(m);
  }
  return removeEmptyCards({ ...panel, devices, modules: projectBoard(kept, devices) });
}

// Migrate only once. An explicitly empty list must stay empty across saves and tab changes.
export function withDevices(panel: Workspace, demo = false): Workspace {
  if (panel.devices) return panel;
  const devices: Device[] = [];
  const add = <T extends Device>(d: T) => { devices.push(d); return d; };
  const motors = panel.modules.filter(isMotors);
  for (const group of motors) {
    for (const motor of group.motors) {
      if (devices.some(d => isDrive(d) && d.port === motor.port)) continue;
      add({ id: nextId(devices), kind: group.kind, port: motor.port,
        name: motor.name, reverse: motor.reverse, limit: motor.limit });
    }
  }
  const encoder = (port: string, motorId?: string) => devices.find(d => isEncoder(d) && d.port === port) ??
    add({ id: nextId(devices), kind: 'encoder', name: ('Энкодер ' + port).slice(0, 32), port, ...(motorId && { motorId }) });
  for (const group of motors) {
    for (const motor of group.motors) if (motor.encoder) encoder(motor.encoder, devices.find(d => isDrive(d) && d.port === motor.port)!.id);
  }
  if (demo) encoder('E3');
  for (const m of panel.modules) {
    if (m.kind === 'field') for (const slot of allSlots) {
      const w = m.odometry[slot];
      if (w) encoder(w.channel);
    }
  }
  const reading = (meter: Meter) => {
    const port = meterPort(meter.source);
    if (isRpmSource(meter.source)) {
      const drive = devices.find(d => isDrive(d) && d.port === port);
      if (drive) return drive;
      const kind = /^B[1-8]$/.test(port) ? 'bldc' : 'dc';
      return add({ id: nextId(devices), kind, name: (deviceNames[kind] + ' ' + port).slice(0, 26), port,
        limit: kind === 'dc' ? 100 : 6000, reverse: false });
    }
    if (encoders.includes(port) || devices.some(d => isEncoder(d) && d.port === port)) return encoder(port);
    return devices.find(d => d.kind === 'sensor' && d.port === port) ??
      add({ id: nextId(devices), kind: 'sensor', port, name: meter.name, unit: meter.unit });
  };
  const videos = panel.modules.filter(m => m.kind === 'camera');
  const cameras = new Map(videos.map((video, i) => [video.id, add({ id: nextId(devices), kind: 'camera',
    name: cameraSources[video.source], port: 'CAM' + (i + 1), source: video.source, url: video.url,
    facing: video.facing, refresh: video.refresh } as CameraDevice)]));
  let infoIndex = 0;
  const modules = panel.modules.map((m): Module => {
    if (m.kind === 'buttons' || m.kind === 'program' || m.kind === 'servo') return m;
    if (isMotors(m)) return { ...m, motors: m.motors.map(item => ({ ...item,
      deviceId: devices.find(d => isDrive(d) && d.port === item.port)!.id })) };
    if (m.kind === 'sensors') return { ...m, meters: m.meters.map(item => ({ ...item, deviceId: reading(item).id })) };
    if (m.kind === 'field') {
      const odometry = { ...m.odometry };
      for (const slot of allSlots) {
        const w: Wheel | null = odometry[slot];
        if (w) odometry[slot] = { ...w, deviceId: encoder(w.channel).id };
      }
      return { ...m, odometry };
    }
    if (m.kind === 'camera') return { ...m, deviceId: cameras.get(m.id)!.id };
    const video = videos[infoIndex++] ?? videos[0];
    return video ? { ...m, deviceId: cameras.get(video.id)!.id, cameraId: video.id } : m;
  });
  if (modules.some(m => m.kind === 'program' || m.kind === 'servo')) return readConnections({ ...panel, modules }, devices);
  return { ...panel, modules, devices };
}
