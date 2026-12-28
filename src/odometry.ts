import { activeStart, clamp, mountedPorts, type Field, type Odometry, type Values, type Wheel } from './model';
import { axle, hasPair, installed } from './chassis';

export type Point = { x: number; y: number };
export type Pose = Point & { angle: number };
export type Track = { pose: Pose; previous: Values | null; path: Point[]; missing: string[] };
export const columns = 'ABCDEF';
export const cells = Array.from({ length: 36 }, (_, i) => columns[i % 6]! + (1 + Math.floor(i / 6)));
export function center(cell: string, tile = 1): Point {
  return { x: (columns.indexOf(cell[0]!) + 0.5) * tile, y: (Number(cell[1]) - 0.5) * tile };
}
export function cellAt(x: number, y: number, tile = 1) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= 6 * tile || y >= 6 * tile) return null;
  return columns[Math.floor(x / tile)]! + (1 + Math.floor(y / tile));
}
export function inside(point: Point, tile = 1) {
  return { x: clamp(point.x / tile, 0.07, 5.93), y: clamp(point.y / tile, 0.07, 5.93) };
}
export function startPose(field: Field): Pose {
  const { cell, heading } = activeStart(field);
  return { ...center(cell, field.odometry.tile), angle: heading * Math.PI / 180 };
}
// Screen layout and map visibility options must not re-zero the encoder baseline.
export function sameTrackingSetup(before?: Field, after?: Field): boolean {
  if (!before || !after) return before === after;
  const first = activeStart(before), next = activeStart(after);
  const a = before.odometry, b = after.odometry;
  const sameWheel = (x: Wheel, y: Wheel) => x === y || (x.channel === y.channel &&
    x.diameter === y.diameter && x.inverted === y.inverted && x.ticks === y.ticks);
  const oldMounts = installed(a), newMounts = installed(b);
  return before.alliance === after.alliance && first.cell === next.cell && first.heading === next.heading &&
    a.enabled === b.enabled && a.tile === b.tile && a.track === b.track && a.offset === b.offset &&
    oldMounts.length === newMounts.length && oldMounts.every(x =>
      newMounts.some(y => axle(x.slot) === axle(y.slot) && sameWheel(x.wheel, y.wheel)));
}
export const degrees = (a: number) => ((Math.round(a * 180 / Math.PI) % 360) + 360) % 360;
// Visibility is a saved preference. Incomplete wheel assemblies never drive the estimator.
export function isTracking(od?: Odometry): boolean {
  return !!(od?.enabled && hasPair(od));
}
export function resetTrack(field: Field, readings?: Values): Track {
  const pose = startPose(field);
  if (!isTracking(field.odometry)) return { pose, previous: null, path: [pose], missing: [] };
  const missing = mountedPorts(field.odometry).filter(key => !Number.isFinite(readings?.[key]));
  return { pose, previous: missing.length || !readings ? null : { ...readings }, path: [pose], missing };
}
function delta(wheel: Wheel, next: Values, prev: Values) {
  const count = next[wheel.channel]! - prev[wheel.channel]!;
  return (wheel.inverted ? -1 : 1) * count * Math.PI * wheel.diameter / wheel.ticks;
}

// Distances in mm. Positive X points right, positive Y down. Heading increases clockwise from north.
// An optional lateral wheel measures rightward travel at offset mm forward of the axle centre.
export function integrate(pose: Pose, od: Odometry, next: Values, prev: Values): Pose {
  const left = installed(od, 'left'), right = installed(od, 'right');
  if (!left.length || !right.length) return pose;
  // Calibrate each encoder before averaging the travel on its rail.
  const mean = (group: typeof left) => group.reduce((sum, m) => sum + delta(m.wheel, next, prev), 0) / group.length;
  const l = mean(left), r = mean(right);
  const turn = (l - r) / od.track;
  const forward = (l + r) * 0.5;
  const lateral = od.side ? delta(od.side, next, prev) - od.offset * turn : 0;
  const half = turn / 2;
  const factor = Math.abs(half) < 1e-8 ? 1 : Math.sin(half) / half;
  const mid = pose.angle + half;
  return {
    x: pose.x + (forward * Math.sin(mid) + lateral * Math.cos(mid)) * factor,
    y: pose.y + (-forward * Math.cos(mid) + lateral * Math.sin(mid)) * factor,
    angle: (pose.angle + turn) % (2 * Math.PI),
  };
}
export function advanceTrack(track: Track, od: Odometry, next: Values): Track {
  if (!isTracking(od)) return track;
  const keys = mountedPorts(od);
  const missing = keys.filter(key => !Number.isFinite(next[key]));
  if (missing.length) return { ...track, previous: null, missing };
  if (track.previous && keys.every(k => next[k] === track.previous![k])) return track;
  const pose = track.previous ? integrate(track.pose, od, next, track.previous) : track.pose;
  let path = track.path;
  const last = path[path.length - 1]!;
  if (od.trail && Math.hypot(pose.x - last.x, pose.y - last.y) >= od.tile / 40) {
    path = [...path.slice(-399), pose];
  }
  return { pose, path, previous: { ...next }, missing };
}

export const plan = { side: 612, step: 90, margin: 36 } as const;

export function project(x: number, y: number): Point {
  return { x: plan.margin + plan.step * x, y: plan.margin + plan.step * y };
}
// The SVG is square inside a potentially rectangular card. Ignore the margins on each side.
export function hitCell(point: Point, width: number, height: number) {
  const scale = Math.min(width, height) / plan.side;
  if (scale <= 0) return null;
  const x = (point.x - width / 2) / scale + plan.side / 2 - plan.margin;
  const y = (point.y - height / 2) / scale + plan.side / 2 - plan.margin;
  return cellAt(x, y, plan.step);
}
