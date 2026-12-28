import { encoders, mountedPorts, wheel, type Odometry } from './model';
import type { EncoderDevice } from './devices';
import { axle, defaultChassis, positions, rowAt, slotAt, slotsOf,
  type Chassis, type Position, type WheelSlot } from './chassis';

export type WheelSource = WheelSlot | 'new';
export type WheelBox = { left: number; top: number; width: number; height: number };
export const wheelNames: Record<WheelSlot, string> = {
  left: 'Левое колесо', right: 'Правое колесо', side: 'Поперечное колесо',
  leftFront: 'Переднее левое', rightFront: 'Переднее правое',
  leftRear: 'Заднее левое', rightRear: 'Заднее правое',
};
export const sensorNames: Record<WheelSlot, string> = {
  left: 'левый', right: 'правый', side: 'поперечный',
  leftFront: 'левый передний', rightFront: 'правый передний',
  leftRear: 'левый задний', rightRear: 'правый задний',
};
const preferred = { left: 'E1', right: 'E2', side: 'E3' };

export function installWheel(od: Odometry, from: WheelSource, to: WheelSlot, connected?: EncoderDevice[]): Odometry {
  const available = slotsOf(od.chassis);
  if (!available.includes(to)) return od;
  if (from === 'new') {
    if (od[to]) return od;
    const used = mountedPorts(od);
    // Keep the first wheel on each rail connected to the usual simulator port.
    const suggested = [preferred[axle(to)], ...(to === 'side' ? [] : encoders.slice(3)), ...encoders];
    if (connected) {
      const free = connected.filter(d => !used.includes(d.port));
      // Reserve E1, E2 and E3 for their own rails while another input is free.
      const device = free.find(d => d.port === preferred[axle(to)]) ??
        free.find(d => !Object.values(preferred).includes(d.port)) ?? free[0];
      return device ? { ...od, [to]: { ...wheel(device.port), deviceId: device.id } } : od;
    }
    const port = suggested.find(p => !used.includes(p))!;
    return { ...od, [to]: wheel(port) };
  }
  if (!available.includes(from) || !od[from] || from === to) return od;
  return { ...od, [from]: od[to], [to]: od[from] };
}

export function removeWheel(od: Odometry, slot: WheelSlot): Odometry {
  return od[slot] ? { ...od, [slot]: null } : od;
}

// Shared view box for the drawing, editor, drag preview and drop targets.
// Keep small and extreme aspect ratios legible. Dimensions are schematic;
// the physical track and signed lateral offset have their own calibration.
export const chassis = { width: 380, height: 320 };
export function robotGeometry(body: Chassis, editing = false) {
  const scale = Math.min(280 / body.width, 234 / body.length);
  const width = Math.max(168, body.width * scale);
  const height = Math.max(156, body.length * scale);
  const compact = editing || body.cells.some(p => rowAt(p) !== 0);
  const cx = 190, cy = 156;
  const rail = width / 2 + 5;
  const step = Math.max(65, height * .35);
  const box = (p: Position): WheelBox => {
    const column = axle(p);
    const horizontal = column === 'side';
    const verticalWidth = compact ? 58 : Math.min(77, rail * .64);
    const w = horizontal ? Math.min(compact ? 100 : 132, 2 * rail - verticalWidth - 30) : verticalWidth;
    const h = horizontal ? compact ? 50 : 72 : compact ? Math.min(70, step - 10) : 114;
    return {
      left: cx + (column === 'left' ? -rail : horizontal ? 0 : rail) - w / 2,
      top: cy + rowAt(p) * step - h / 2, width: w, height: h,
    };
  };
  return { cx, cy, width, height, rail, step, compact, box };
}
export function scaledBox(m: WheelBox, scale: number, x = 0, y = 0): WheelBox {
  return { left: x + m.left * scale, top: y + m.top * scale, width: m.width * scale, height: m.height * scale };
}

export function wheelLayout(width: number, body: Chassis = defaultChassis()) {
  const wide = width >= 514;
  const gap = 14;
  const plateWidth = wide ? Math.min(380, Math.round(width * 0.53), width - gap - 254) : Math.min(width, 382);
  const scale = plateWidth / chassis.width;
  const tray: WheelBox = { left: wide ? plateWidth + gap : 0, top: 0,
    width: wide ? width - plateWidth - gap : width, height: 64 };
  const plate = { left: wide ? 0 : (width - plateWidth) / 2, top: wide ? 0 : tray.height + 10,
    width: plateWidth, height: scale * chassis.height };
  const geometry = robotGeometry(body);
  const slots: Partial<Record<WheelSlot, WheelBox>> = {};
  for (const p of body.cells) slots[slotAt(p)] = scaledBox(geometry.box(p), scale, plate.left, plate.top);
  return { wide, plate, scale, tray, slots };
}
export function boxDistance(box: WheelBox, x: number, y: number) {
  return Math.hypot(Math.max(box.left - x, 0, x - box.left - box.width),
    Math.max(box.top - y, 0, y - box.top - box.height));
}

export function wheelTarget(layout: ReturnType<typeof wheelLayout>, x: number, y: number): WheelSlot | undefined {
  let best: WheelSlot | undefined;
  let distance = Math.min(22, layout.plate.width * 0.06);
  for (const slot of Object.keys(layout.slots) as WheelSlot[]) {
    const d = boxDistance(layout.slots[slot]!, x, y);
    if (d < distance) { best = slot; distance = d; }
  }
  return best;
}

export function positionTarget(body: Chassis, x: number, y: number) {
  const geometry = robotGeometry(body, true);
  let nearest: Position | undefined, distance = 42;
  if (x < 0 || y < 0 || x > chassis.width || y > chassis.height) return;
  for (const p of positions) {
    const d = boxDistance(geometry.box(p), x, y);
    if (d < distance) { nearest = p; distance = d; }
  }
  return nearest;
}
