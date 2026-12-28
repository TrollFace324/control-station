import { move } from './model';

// Leaves refer to positions in the section. Reordering modules therefore preserves
// the size of each slot. A split stores ratios, never device-specific pixels.
export type Axis = 'x' | 'y';
export type Plan = number | { axis: Axis; parts: Plan[]; weights: number[] };
export type Arrangement =
  | { mode: 'grid' }
  | { mode: 'focus'; primary: number }
  | { mode: 'manual'; root: Plan; spacing?: number };
export type Orientation = 'landscape' | 'portrait';
export type Layouts = Partial<Record<Orientation, Arrangement>>;

export const sum = (values: number[]) => values.reduce((n, value) => n + value, 0);

export function split(axis: Axis, parts: Plan[], weights = parts.map(() => 1)): Plan {
  if (parts.length === 1) return parts[0]!;
  const total = sum(weights);
  return { axis, parts, weights: weights.map(w => w / total) };
}

// Validate both the tree and its one-to-one relationship with section cards.
// Check depth and the visited nodes before recursing into imported JSON.
export function validPlan(root: unknown, count?: number) {
  const leaves = new Set<number>();
  const visited = new Set<object>();
  function visit(value: unknown, depth: number): boolean {
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value) || value < 0 || leaves.has(value)) return false;
      leaves.add(value);
      return true;
    }
    if (!value || typeof value !== 'object' || depth > 64 || visited.has(value)) return false;
    visited.add(value);
    const { axis, parts, weights } = value as Exclude<Plan, number>;
    return (axis === 'x' || axis === 'y') && Object.keys(value).length === 3 &&
      Array.isArray(parts) && Array.isArray(weights) && parts.length > 1 && parts.length === weights.length &&
      weights.every(w => Number.isFinite(w) && w > 0 && w <= 1) &&
      Math.abs(sum(weights) - 1) < 0.000001 && parts.every(p => visit(p, depth + 1));
  }
  return visit(root, 0) && (count === undefined || leaves.size === count) && [...leaves].every(i => i < leaves.size);
}

// Preserve the geometry of surviving cards when adding, deleting, or moving
// modules between sections. Close empty splits and divide the largest free slot.
function extend(root: Plan, leaf: number, orientation: Orientation): Plan {
  let slot = 0, area = 0, axis: Axis = 'x';
  function scan(node: Plan, width: number, height: number) {
    if (typeof node === 'number') {
      if (width * height > area) {
        area = width * height;
        slot = node;
        axis = width >= height ? 'x' : 'y';
      }
      return;
    }
    node.parts.forEach((child, i) => {
      const w = node.weights[i]!;
      scan(child, node.axis === 'x' ? width * w : width, node.axis === 'y' ? height * w : height);
    });
  }
  scan(root, orientation === 'landscape' ? 1.65 : 0.8, 1);
  function insert(node: Plan): Plan {
    if (typeof node === 'number') return node === slot ? split(axis, [node, leaf]) : node;
    return { ...node, parts: node.parts.map(insert) };
  }
  return insert(root);
}

export function reconcileLayouts(layouts: Layouts | undefined, previous: string[], next: string[]): Layouts | undefined {
  if (!layouts || next.length < 2) return;
  const index = new Map(next.map((id, i) => [id, i]));
  const slots = previous.map(id => index.get(id));
  if (previous.length === next.length && slots.every(i => i !== undefined)) return layouts;
  const keptSlots = new Set(slots);
  const added = next.map((_, i) => i).filter(i => !keptSlots.has(i));
  function retain(node: Plan): Plan | undefined {
    if (typeof node === 'number') return slots[node];
    const parts: Plan[] = [], weights: number[] = [];
    node.parts.forEach((child, i) => {
      const kept = retain(child);
      if (kept !== undefined) {
        parts.push(kept);
        weights.push(node.weights[i]!);
      }
    });
    if (parts.length) return split(node.axis, parts, weights);
  }
  const result: Layouts = {};
  for (const orientation of ['landscape', 'portrait'] as const) {
    const layout = layouts[orientation];
    if (!layout) continue;
    if (layout.mode === 'grid') result[orientation] = layout;
    else if (layout.mode === 'focus') {
      const primary = slots[layout.primary];
      if (primary !== undefined) result[orientation] = { mode: 'focus', primary };
    } else {
      let root = retain(layout.root);
      if (root === undefined) continue;
      for (const i of added) root = extend(root, i, orientation);
      if (validPlan(root, next.length)) result[orientation] = { mode: 'manual', root };
    }
  }
  return Object.keys(result).length ? result : undefined;
}

export function slotOrder(plan: Plan): number[] {
  return typeof plan === 'number' ? [plan] : plan.parts.flatMap(slotOrder);
}

// A manually arranged screen can have a reading order different from its
// original list. Exchange the two slots and leave unrelated neighbours intact.
export function relocate<T>(items: T[], from: number, to: number, arrangement?: Arrangement) {
  if (arrangement?.mode !== 'manual') return move(items, from, to);
  if (from === to || !items[from] || !items[to]) return items;
  const next = [...items];
  next[from] = items[to]!;
  next[to] = items[from]!;
  return next;
}

export type Side = 'left' | 'right' | 'top' | 'bottom';
export function dockPlan(plan: Plan, from: number, to: number, side: Side): Arrangement | undefined {
  if (from === to) return;
  const axis = side === 'left' || side === 'right' ? 'x' : 'y';
  const order = side === 'left' || side === 'top' ? [from, to] : [to, from];
  // Close the original opening and split the chosen slot. Inline a split on
  // the same axis to keep each divider independent even after repeated moves.
  function visit(node: Plan): Plan | undefined {
    if (typeof node === 'number') {
      if (node === from) return;
      return node === to ? split(axis, order) : node;
    }
    const parts: Plan[] = [], weights: number[] = [];
    node.parts.forEach((child, i) => {
      const next = visit(child);
      if (next === undefined) return;
      if (typeof next !== 'number' && next.axis === node.axis) {
        parts.push(...next.parts);
        weights.push(...next.weights.map(w => w * node.weights[i]!));
      } else {
        parts.push(next);
        weights.push(node.weights[i]!);
      }
    });
    if (parts.length) return split(node.axis, parts, weights);
  }
  const root = visit(plan);
  if (root !== undefined && validPlan(root, slotOrder(plan).length)) return { mode: 'manual', root };
}
