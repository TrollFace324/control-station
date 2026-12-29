import { allPorts, clamp, encoders, isField, isMotors, mountedPorts, rpmSource, sensorSource, simulatorPorts, validDevicePort,
  type Board, type Motor, type Motors, type Values, type Odometry, type Wheel } from './model';
import { axle, hasPair, installed } from './chassis';
import { isButtonId } from './buttons';
import { availableDrives, driveOutput, isDrive, isEncoder, isServo, type Device, type ServoDevice } from './devices';
export const zeros = (keys: string[]) => Object.fromEntries(keys.map(k => [k, 0])) as Values;
export const neutral = (board: Board) => zeros([
  ...allPorts, ...board.filter(isMotors).flatMap(m => m.motors.map(d => d.port)),
]);
function toTicks(w: Wheel, mm: number) {
  return Math.round(mm * w.ticks / (Math.PI * w.diameter)) * (w.inverted ? -1 : 1);
}
// Convert a test manoeuvre to integer sensor counts, then feed them through the ordinary estimator.
export function motionCounts(od: Odometry, forward: number, turnDegrees: number, right = 0): Values {
  if (!hasPair(od)) return {};
  const angle = turnDegrees * Math.PI / 180;
  const arc = od.track * angle / 2;
  const travel = { left: forward + arc, right: forward - arc, side: right + od.offset * angle };
  return Object.fromEntries(installed(od).map(m => [m.wheel.channel, toTicks(m.wheel, travel[axle(m.slot)])]));
}
export function revolutionCounts(od: Odometry, direction: 1 | -1): Values {
  if (!hasPair(od)) return {};
  return Object.fromEntries(installed(od).filter(m => m.slot !== 'side').map(({ wheel }) =>
    [wheel.channel, Math.round(wheel.ticks * (wheel.inverted ? -1 : 1) * direction)]));
}
export interface Sample {
  encoders: Values;
  sensors: Values;
  rpm: Values;
  servos?: Values;
  servoTargets?: Values;
  camera?: { fps?: number; delay?: number; width?: number; height?: number };
}
export type History = Record<string, number[]>;
export function historyFor(history: History, source: string): number[] {
  const series = history[source];
  return Array.isArray(series) ? series : [];
}
export function valuesOf(data: Sample): Values {
  const sensors = Object.fromEntries(Object.entries(data.sensors).map(([port, v]) => [sensorSource(port), v]));
  // Named encoder ports remain addressable as meters without replacing an
  // independently configured sensor or an escaped RPM source of the same name.
  const counts = Object.fromEntries(Object.entries(data.encoders)
    .filter(([port]) => encoders.includes(port) || !Object.hasOwn(sensors, sensorSource(port)))
    .map(([port, value]) => [sensorSource(port), value]));
  const angles = Object.fromEntries(Object.entries(data.servos ?? {}).map(([port, v]) => [sensorSource(port), v]));
  const readings = { ...sensors, ...counts, ...angles };
  for (const [port, value] of Object.entries(data.rpm)) readings[rpmSource(port)] = value;
  return readings;
}
export function addHistory(history: History, sample: Sample): History {
  return Object.fromEntries(Object.entries(valuesOf(sample)).map(([k, v]) => [k, [...historyFor(history, k).slice(-44), v]]));
}
export function setMotor(previous: Values, group: Motors, index: number, value: number, linked: boolean): Values {
  const motor = group.motors[index]!;
  const ratio = clamp(value / motor.limit, group.kind === 'dc' ? -1 : 0, 1);
  const drives = linked ? group.motors : [motor];
  return { ...previous, ...Object.fromEntries(drives.map(drive => [drive.port, Math.round(ratio * drive.limit)])) };
}
function motorPower(group: Motors, m: Motor, commands: Values, discrete: boolean) {
  const clipped = clamp(commands[m.port] ?? 0, group.kind === 'dc' ? -m.limit : 0, m.limit);
  const value = discrete ? Math.round(clipped) : clipped;
  return value && Number.isFinite(value) ? value * (m.reverse ? -1 : 1) : 0;
}
export function outputs(board: Board, commands: Values) {
  const result = neutral(board);
  for (const group of board.filter(isMotors)) {
    for (const m of group.motors) result[m.port] = motorPower(group, m, commands, true);
  }
  return result;
}

// The simulated shafts have their own physical parameters. Changing the odometer calibration
// must not silently change the robot that is producing the counts.
export type ServoMotion = { angle: number; target: number; speed: number };
export class Simulator {
  counts: Values = Object.assign(Object.create(null), zeros(encoders));
  overrides: Values = {};
  elapsed = 0;
  private drives?: Motors[];
  private axes = new Map<string, ServoMotion>();
  constructor(public devices?: Device[]) {
    if (devices) this.configure(devices);
  }
  // The simulator accepts the same event as firmware. Device actions belong to the robot.
  receiveButton(raw: string): string | undefined {
    try {
      const event = JSON.parse(raw);
      if (event?.type === 'button' && typeof event.id === 'string' && isButtonId(event.id)) return event.id;
    } catch { /* Ignore malformed frames. */ }
  }
  servo(id: string) { return this.axes.get(id); }
  neutral(board: Board) { return neutral(this.drives ?? board); }
  moveServo(d: ServoDevice, target: number, speed = d.speed) {
    const axis = this.axes.get(d.id);
    if (!axis || !Number.isFinite(target) || !Number.isFinite(speed)) return;
    axis.target = clamp(target, d.min, d.max);
    axis.speed = clamp(speed, 1, 3600);
  }
  hold(id?: string) {
    for (const [key, axis] of this.axes) if (!id || id === key) axis.target = axis.angle;
  }
  configure(devices: Device[]) {
    const previous = new Map(this.devices?.map(d => [d.id, d]));
    const counts: Values = Object.create(null);
    const overrides: Values = Object.create(null);
    for (const d of devices) {
      const old = previous.get(d.id);
      if (old?.kind !== d.kind) continue;
      if (isEncoder(d)) counts[d.port] = this.counts[old.port] ?? 0;
      if (d.kind === 'sensor' && Object.hasOwn(this.overrides, old.port)) {
        overrides[d.port] = this.overrides[old.port]!;
      }
    }
    this.devices = devices;
    this.counts = counts;
    this.overrides = overrides;
    // Programs can drive connected motors without a matching slider on a screen.
    // Each physical motor appears exactly once, even with multiple output modules.
    this.drives = (['dc', 'bldc'] as const).map(kind => ({
      id: kind, kind, linked: false, span: 4, title: kind, size: 'normal',
      motors: availableDrives(devices, kind).map(d => driveOutput(d, devices)),
    }));
    this.axes = new Map(devices.filter(isServo).map(d => {
      const old = previous.get(d.id);
      const sameHome = old?.kind === 'servo' && old.home === d.home;
      const angle = clamp(sameHome ? this.axes.get(d.id)?.angle ?? d.home : d.home, d.min, d.max);
      return [d.id, { angle, target: angle, speed: d.speed }];
    }));
  }
  setSensor(port: string, value: number | null) {
    port = port.trim();
    if (!validDevicePort(port)) return;
    if (this.devices ? !this.devices.some(d => d.kind === 'sensor' && d.port === port) :
      encoders.includes(port) || allPorts.includes(port)) return;
    if (value === null) delete this.overrides[port];
    else if (Number.isFinite(value)) this.overrides = { ...this.overrides, [port]: value };
  }
  add(deltas: Values) {
    for (const [key, delta] of Object.entries(deltas)) {
      if (validDevicePort(key) && Number.isFinite(delta)) this.counts[key] = (this.counts[key] ?? 0) + delta;
    }
  }
  read(board: Board, commands: Values, seconds: number): Sample {
    const dt = clamp(seconds, 0, 0.25);
    this.elapsed += dt;
    const t = this.elapsed;
    const drives = this.drives ?? board.filter(isMotors);
    const rpm = neutral(drives);
    for (const axis of this.axes.values()) {
      const step = axis.speed * dt;
      const delta = axis.target - axis.angle;
      axis.angle = Math.abs(delta) <= step + 1e-8 ? axis.target : axis.angle + Math.sign(delta) * step;
    }
    const fields = board.filter(isField);
    const od = fields.find(f => hasPair(f.odometry))?.odometry;
    const driveWheels = od ? installed(od).filter(m => m.slot !== 'side') : [];
    const leftCount = driveWheels.filter(m => axle(m.slot) === 'left').length;
    let load = 0, wheelRpm = 0;
    const counted = new Set<string>();
    for (const group of drives) {
      for (const m of group.motors) {
        // A second slider for the same shaft adds neither load nor counts.
        if (counted.has(m.port)) continue;
        counted.add(m.port);
        const val = motorPower(group, m, commands, false);
        load += Math.abs(val) / (group.kind === 'dc' ? 100 : 6000);
        const speed = group.kind === 'dc' ? val * 1.8 : val;
        rpm[m.port] = speed;
        // A wheel keeps its contribution to the speed sensor when its port changes.
        const mount = driveWheels.find(w => w.wheel.channel === m.encoder);
        if (mount) wheelRpm += speed / (axle(mount.slot) === 'left' ? leftCount : driveWheels.length - leftCount);
        else if (!driveWheels.length && (m.encoder === 'E1' || m.encoder === 'E2')) wheelRpm += speed;
        if (m.encoder) this.counts[m.encoder] = (this.counts[m.encoder] ?? 0) + speed / 60 * 560 * dt;
      }
    }
    const automatic: Values = {
      battery: 12.48 - load * 0.23 + Math.sin(t * 1.1) * 0.026 + Math.sin(5.1 * t) * 0.013 + 0.005 * Math.cos(11 * t),
      current: 0.36 + load * 2.4 + Math.sin(4 * t) * 0.034,
      temperature: 34.3 + load * 1.3 + Math.sin(t / 4) * 1.2 + 0.22 * Math.sin(2.5 * t),
      distance: 86 + Math.cos(t * 1.4) * 13 + Math.cos(4 * t) * 3 + Math.sin(t * 6) * 2,
      speed: wheelRpm / 2 / 60 * 0.096 * Math.PI,
    };
    const sensors: Values = {
      ...automatic,
      ...Object.fromEntries(Array.from(simulatorPorts, ([port, name]) => [port, automatic[name]!])),
      ...this.overrides,
    };
    if (this.devices) {
      // A sensor may be connected before its first display is added to a section.
      const names = this.devices.filter(d => d.kind === 'sensor' && Object.hasOwn(sensors, d.port));
      const servos = this.devices.filter(isServo);
      return {
        ...(servos.length ? {
          servos: Object.fromEntries(servos.map(d => [d.port, this.axes.get(d.id)!.angle])),
          servoTargets: Object.fromEntries(servos.map(d => [d.port, this.axes.get(d.id)!.target])),
        } : {}),
        encoders: Object.fromEntries(this.devices.filter(isEncoder).map(d => [d.port, Math.round(this.counts[d.port] ?? 0)])),
        sensors: Object.fromEntries(names.map(d => [d.port, sensors[d.port]!])),
        rpm: Object.fromEntries(this.devices.filter(isDrive).map(d => [d.port, Object.hasOwn(rpm, d.port) ? rpm[d.port]! : 0])),
      };
    }
    const ports = [...encoders, ...fields.flatMap(f => mountedPorts(f.odometry))];
    return {
      encoders: Object.fromEntries(ports.map(k => [k, Math.round(this.counts[k] ?? 0)])),
      sensors, rpm,
    };
  }
  bootstrap(board: Board) {
    let history: History = {};
    for (let i = 0; i < 45; i++) history = addHistory(history, this.read(board, {}, 0.2));
    return history;
  }
}
