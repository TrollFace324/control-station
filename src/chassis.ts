import type { Odometry, Wheel } from './model';

// Position names are physical locations on the underside. A single transverse
// encoder can be mounted at any of the three positions along the centre line.
export const standardSlots = ['left', 'right', 'side'] as const;
export const allSlots = [...standardSlots, 'leftFront', 'rightFront', 'leftRear', 'rightRear'] as const;
export const positions = [...allSlots, 'sideRear', 'sideFront'] as const;
export type WheelSlot = typeof allSlots[number];
export type Position = typeof positions[number];
export type Axle = typeof standardSlots[number];
export const outlines = ['cut', 'box', 'oval'] as const;
export type Outline = typeof outlines[number];
export interface Chassis {
  shape: Outline;
  width: number;
  length: number;
  cells: Position[];
}
export const defaultChassis = (): Chassis => ({ shape: 'cut', width: 300, length: 260, cells: [...standardSlots] });
export const dimensionsRange = { min: 1, max: 20000 };
export const templates = {
  0: [],
  2: ['left', 'right'],
  3: [...standardSlots],
  4: ['leftFront', 'rightFront', 'leftRear', 'rightRear'],
  6: ['left', 'right', 'leftFront', 'rightFront', 'leftRear', 'rightRear'],
} as const satisfies Record<number, readonly Position[]>;
export type Template = keyof typeof templates;
export const slotAt = (p: Position): WheelSlot => p === 'sideFront' || p === 'sideRear' ? 'side' : p;
export const axle = (p: Position): Axle => p.startsWith('left') ? 'left' : p.startsWith('right') ? 'right' : 'side';
export const rowAt = (p: Position) => p.endsWith('Front') ? 1 : p.endsWith('Rear') ? -1 : 0;
export const positionNames: Record<Position, string> = {
  left: 'Левая по центру', right: 'Правая по центру', side: 'Поперечная по центру',
  leftFront: 'Передняя левая', rightFront: 'Передняя правая', sideFront: 'Поперечная спереди',
  leftRear: 'Задняя левая', rightRear: 'Задняя правая', sideRear: 'Поперечная сзади',
};
export function slotsOf(chassis: Chassis) {
  const active = new Set(chassis.cells.map(slotAt));
  return allSlots.filter(slot => active.has(slot));
}
export function fitsPreset(chassis: Chassis, count: Template) {
  return chassis.cells.length === count && templates[count].every(p => chassis.cells.includes(p));
}
export function chassisIssue(od: Odometry): string | undefined {
  const { width, length, cells } = od.chassis;
  if (![width, length].every(n => Number.isFinite(n) && n >= dimensionsRange.min && n <= dimensionsRange.max))
    return 'Укажите размеры корпуса от 1 до 20.000 мм.';
  const active = new Set(cells.map(slotAt));
  if (active.size !== cells.length) return 'Ячейки не должны повторяться. Поперечная ячейка может быть только одна.';
  if (allSlots.some(slot => od[slot] && !active.has(slot))) return 'На схеме нет ячейки для установленного колеса.';
}

function withCells(od: Odometry, cells: readonly Position[]) {
  return { ...od, chassis: { ...od.chassis, cells: positions.filter(p => cells.includes(p)) } };
}
export function addCell(od: Odometry, cell: Position): Odometry {
  const cells = od.chassis.cells;
  if (cells.includes(cell)) return od;
  // Tapping a different centre opening relocates the existing transverse socket.
  return withCells(od, [...cells.filter(p => slotAt(p) !== slotAt(cell)), cell]);
}
export function dropCell(od: Odometry, cell: Position): Odometry {
  if (!od.chassis.cells.includes(cell)) return od;
  const next = withCells(od, od.chassis.cells.filter(p => p !== cell));
  next[slotAt(cell)] = null;
  return next;
}
export function canMoveCell(od: Odometry, from: Position, to: Position) {
  const cells = od.chassis.cells;
  return cells.includes(from) && from !== to && (slotAt(to) !== 'side' || slotAt(from) === 'side' ||
    cells.includes(to) || !cells.some(p => slotAt(p) === 'side'));
}
export function moveCell(od: Odometry, from: Position, to: Position): Odometry {
  if (!canMoveCell(od, from, to)) return od;
  const src = slotAt(from), dst = slotAt(to);
  const cells = od.chassis.cells;
  if (cells.includes(to)) {
    if (od[src] === od[dst]) return od;
    return { ...od, [src]: od[dst], [dst]: od[src] };
  }
  const next = withCells(od, cells.map(p => p === from ? to : p));
  if (src !== dst) {
    next[dst] = od[src];
    next[src] = null;
  }
  return next;
}
// Retain the matching positions first, then relocate a wheel to an unused
// opening on the same side. Never convert a longitudinal reading to lateral.
export function setPreset(od: Odometry, count: Template): Odometry {
  if (fitsPreset(od.chassis, count)) return od;
  const next = withCells(od, templates[count]);
  const active = slotsOf(next.chassis);
  for (const slot of allSlots) {
    if (active.includes(slot)) continue;
    const dest = active.find(p => axle(p) === axle(slot) && !next[p]);
    if (dest && od[slot]) next[dest] = od[slot];
    next[slot] = null;
  }
  return next;
}
export function displacedWheels(before: Odometry, after: Odometry): Wheel[] {
  const kept = new Set(allSlots.map(slot => after[slot]));
  return allSlots.flatMap(slot => {
    const w = before[slot];
    return w && !kept.has(w) ? [w] : [];
  });
}
export function installed(od: Odometry, group?: Axle) {
  return slotsOf(od.chassis).flatMap(slot => {
    const w = od[slot];
    return w && (!group || axle(slot) === group) ? [{ slot, wheel: w }] : [];
  });
}
export function hasPair(od: Odometry) {
  const list = installed(od);
  return list.some(m => axle(m.slot) === 'left') && list.some(m => axle(m.slot) === 'right');
}
