import { clamp, type Board } from './model';
import { buttonGrid } from './buttonLayout';
import { cardSize, plans, programGrid, quality } from './planning';
import { motorGrid } from './motorLayout';
import { relocate, split, sum, validPlan, type Arrangement, type Axis, type Plan, type Side } from './tiling';

export type Box = { x: number; y: number; width: number; height: number };
export type Bounds = Pick<Box, 'width' | 'height'>;
export interface Cut {
  key: string;
  axis: Axis;
  index: number;
  // The first slot on the right or below follows the handle across regrouping.
  slot: number;
  position: number;
  start: number;
  end: number;
  min: number;
  max: number;
  before: number;
  after: number;
}
export interface Layout {
  boxes: Box[];
  height: number;
  gap: number;
  scale: number;
  scales: number[];
  cuts: Cut[];
  root?: Plan;
  arrangement?: Arrangement;
}

type Measured = Bounds & { children: Measured[] };
const length = (axis: Axis) => axis === 'x' ? 'width' : 'height';
const cross = (axis: Axis) => axis === 'x' ? 'height' : 'width';
const pathOf = (parent: string, index: number) => parent + '/' + index;
const firstSlot = (plan: Plan): number => typeof plan === 'number' ? plan : firstSlot(plan.parts[0]!);
export const junctionTolerance = (gap: number) => Math.min(3, gap / 2);

function measure(plan: Plan, sizes: Bounds[], gap: number, factor = 1): Measured {
  if (typeof plan === 'number') return {
    width: sizes[plan]!.width * factor, height: sizes[plan]!.height * factor, children: [],
  };
  const children = plan.parts.map(child => measure(child, sizes, gap, factor));
  const result = { width: 0, height: 0, children };
  result[length(plan.axis)] = sum(children.map(c => c[length(plan.axis)])) + gap * (children.length - 1);
  result[cross(plan.axis)] = Math.max(...children.map(c => c[cross(plan.axis)]));
  return result;
}

// First reserve the minimum space for any child that would be too small,
// then divide the remainder proportionally. Every split fills its parent.
function allocate(total: number, weights: number[], minimum: number[]) {
  const values = weights.map(() => 0);
  let free = total, rest = weights.map((_, i) => i);
  while (rest.length) {
    const rate = free / sum(rest.map(i => weights[i]!));
    const tiny = rest.filter(i => weights[i]! * rate < minimum[i]! - 1e-7);
    if (!tiny.length) {
      for (const i of rest) values[i] = weights[i]! * rate;
      break;
    }
    for (const i of tiny) { values[i] = minimum[i]!; free -= minimum[i]!; }
    rest = rest.filter(i => !values[i]);
  }
  return values;
}

function place(plan: Plan, sizes: ReturnType<typeof cardSize>[], width: number, height: number, gap: number, arrangement?: Arrangement): Layout {
  const min = measure(plan, sizes, gap);
  // Only the content can shrink. Nested gutters retain their full width.
  const limit = measure(plan, sizes, gap, 0.62);
  const natural = Math.min(1, width / min.width, height / min.height);
  // Regrouping a split can change its minimum size. Preserve the existing
  // gutters, with the same limits on small viewports as other manual layouts.
  const fit = arrangement?.mode === 'manual' && arrangement.spacing
    ? Math.min(1, natural * arrangement.spacing, width / limit.width, height / limit.height) : natural;
  const space = gap * fit;
  const boxes: Box[] = [], scales: number[] = [], cuts: Cut[] = [];
  function fill(node: Plan, size: Measured, safe: Measured, box: Box, path: string): Plan {
    if (typeof node === 'number') {
      boxes[node] = box;
      const { buttonCount, programCount, controls } = sizes[node]!;
      scales[node] = buttonCount ? buttonGrid(buttonCount, box.width, box.height).scale
        : programCount ? programGrid(programCount, box.width, box.height).scale
        : controls ? motorGrid(controls, box.width, box.height).scale
        : Math.min(1, box.width / size.width, box.height / size.height);
      return node;
    }
    const { axis, parts, weights } = node;
    const dim = length(axis);
    const other = axis === 'x' ? 'y' : 'x';
    const available = box[dim] - (parts.length - 1) * space;
    const minimum = size.children.map(child => child[dim] * fit);
    const limits = safe.children.map(child => child[dim] * fit);
    const lengths = allocate(available, weights, arrangement ? limits : minimum);
    let offset = box[axis];
    const children = parts.map((part, i) => {
      const key = pathOf(path, i);
      const childBox = { ...box, [axis]: offset, [dim]: lengths[i]! };
      const child = fill(part, size.children[i]!, safe.children[i]!, childBox, key);
      offset += lengths[i]! + space;
      if (i < parts.length - 1) {
        const before = lengths[i]!, after = lengths[i + 1]!;
        cuts.push({ key, index: i, slot: firstSlot(parts[i + 1]!), axis, position: offset - space / 2,
          start: box[other], end: box[other] + box[cross(axis)], before, after,
          min: Math.min(0, limits[i]! - before), max: Math.max(0, after - limits[i + 1]!) });
      }
      return child;
    });
    // Materialize the exact ratios after applying constraints. Dragging a divider
    // starts from the rendered state, including in an automatic layout.
    return split(axis, children, lengths);
  }
  const root = fill(plan, min, limit, { x: 0, y: 0, width, height }, '');
  return { boxes, scale: Math.min(...scales), scales, height, gap: space, cuts, root, arrangement };
}

// Both modes use the same content minimums so saving an edited layout cannot
// silently move the boundaries when the edit controls disappear.
const gutter = (width: number) => width >= 1150 ? 16 : width >= 740 ? 12 : 10;

export function arrange(board: Board, width: number, height: number, _editing: boolean, arrangement?: Arrangement): Layout {
  if (!board.length || width <= 0 || height <= 0) return { boxes: [], height: 0, scale: 1, scales: [], gap: 0, cuts: [] };
  const gap = gutter(width);
  const sizes = board.map(cardSize);
  let best: Layout | undefined, bestScore = -Infinity;
  for (const plan of plans(board, width, height, arrangement)) {
    const layout = place(plan, sizes, width, height, gap, arrangement);
    if (arrangement?.mode === 'manual') return layout;
    const score = quality(board, layout.boxes, layout.scales, width, arrangement);
    if (score > bestScore) { best = layout; bestScore = score; }
  }
  return best!;
}

function shift(base: Layout, cut: Cut, delta: number, snap: boolean) {
  const requested = clamp(delta, cut.min, cut.max);
  if (!snap) return requested;
  if (Math.abs(delta) < 3) return 0;
  const targets = [(cut.after - cut.before) / 2];
  for (const other of base.cuts) {
    if (other.key !== cut.key && other.axis === cut.axis) targets.push(other.position - cut.position);
  }
  const nearest = targets.reduce((a, b) => Math.abs(b - requested) < Math.abs(a - requested) ? b : a);
  return Math.abs(requested - nearest) <= 6 ? clamp(nearest, cut.min, cut.max) : requested;
}

// Adjust only the two neighbours sharing a boundary. A corner acts on one
// horizontal and one vertical split, even when they belong to nested groups.
export function resizePlan(base: Layout, keys: string[], dx: number, dy: number, snap = true): Arrangement | undefined {
  if (base.root === undefined || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const changes = new Map<string, number>();
  for (const axis of ['x', 'y'] as const) {
    const group = base.cuts.filter(cut => cut.axis === axis && keys.includes(cut.key));
    if (!group.length) continue;
    // At a four-way junction, keep coincident dividers aligned when one
    // of the adjacent blocks has already reached its minimum size.
    const delta = clamp(shift(base, group[0]!, axis === 'x' ? dx : dy, snap),
      Math.max(...group.map(c => c.min)), Math.min(...group.map(c => c.max)));
    if (Math.abs(delta) < 0.001) continue;
    for (const cut of group) changes.set(cut.key, delta / (cut.before + cut.after));
  }
  if (!changes.size) return;
  function adjust(node: Plan, path: string): Plan {
    if (typeof node === 'number') return node;
    const weights = [...node.weights];
    const parts = node.parts.map((child, i) => {
      const key = pathOf(path, i);
      const change = changes.get(key);
      if (change) {
        const delta = change * (weights[i]! + weights[i + 1]!);
        weights[i] = weights[i]! + delta;
        weights[i + 1] = weights[i + 1]! - delta;
      }
      return adjust(child, key);
    });
    return { ...node, weights, parts };
  }
  const root = adjust(base.root, '');
  return base.arrangement?.mode === 'manual' ? { ...base.arrangement, root } : { mode: 'manual', root };
}

type Strip = { plan: Plan; size: number };

// Work in the dimensions materialised by place(), including the spacing that
// would otherwise be lost by simply multiplying nested weights.
function strips(plan: Plan, axis: Axis, size: number, gap: number): Strip[] {
  if (typeof plan === 'number' || plan.axis !== axis) return [{ plan, size }];
  const content = size - gap * (plan.parts.length - 1);
  return plan.parts.flatMap((part, i) => strips(part, axis, content * plan.weights[i]!, gap));
}

function pack(axis: Axis, entries: Strip[]) {
  return split(axis, entries.map(item => item.plan), entries.map(item => item.size));
}

// A four-way crossing admits two equivalent trees. For a vertical divider,
// group the two neighbouring columns by their common row boundaries. A tile
// spanning a boundary on either side keeps that part of the divider intact.
function separate(root: Plan, cut: Cut, gap: number): Plan | undefined {
  const { axis, before, after } = cut;
  const across = axis === 'x' ? 'y' : 'x';
  const path = cut.key.slice(1).split('/').map(Number);
  function visit(node: Plan, depth: number): Plan | undefined {
    if (typeof node === 'number') return;
    const index = path[depth]!;
    const parts = node.parts.slice();
    if (depth < path.length - 1) {
      const child = visit(parts[index]!, depth + 1);
      if (child === undefined) return;
      parts[index] = child;
      return { ...node, parts };
    }

    // Older layouts may nest multiple splits on the same axis. Only the
    // two immediately adjacent strips participate in the crossing.
    const leading = strips(parts[index]!, axis, before, gap);
    const trailing = strips(parts[index + 1]!, axis, after, gap);
    const near = leading.pop()!, far = trailing.shift()!;
    const span = cut.end - cut.start;
    const left = strips(near.plan, across, span, gap);
    const right = strips(far.plan, across, span, gap);
    if (left.length < 2 || right.length < 2) return;
    const rows: Strip[] = [];
    let a = 0, b = 0, fromA = 0, fromB = 0;
    let endA = left[0]!.size, endB = right[0]!.size, start = 0;
    while (a < left.length && b < right.length) {
      // Allow sub-pixel rounding and slightly uneven hand-aligned rows.
      const aligned = Math.abs(endA - endB) <= junctionTolerance(gap);
      const advanceA = aligned || endA < endB, advanceB = aligned || endB < endA;
      if (aligned) {
        const one = pack(across, left.slice(fromA, a + 1));
        const two = pack(across, right.slice(fromB, b + 1));
        const end = (endA + endB) / 2;
        const row = pack(axis, [...strips(one, axis, near.size, gap), ...strips(two, axis, far.size, gap)]);
        rows.push({ plan: row, size: end - start });
        fromA = a + 1;
        fromB = b + 1;
        start = end + gap;
      }
      if (advanceA) {
        a++;
        if (a < left.length) endA += left[a]!.size + gap;
      }
      if (advanceB) {
        b++;
        if (b < right.length) endB += right[b]!.size + gap;
      }
    }
    if (rows.length < 2) return;
    // The new child includes the gap between the original neighbours.
    const merged = { plan: pack(across, rows), size: near.size + far.size + gap };
    const replacement = [...leading, merged, ...trailing];
    parts.splice(index, 2, ...replacement.map(item => item.plan));
    const weights = node.weights.slice();
    const rate = (weights[index]! + weights[index + 1]!) / (before + after);
    weights.splice(index, 2, ...replacement.map(item => rate * item.size));
    return split(axis, parts, weights);
  }
  return visit(root, 0);
}

export interface ResizeEdge { cut: Cut; basis?: Layout }

// Prepare alternatives only for the editor. The saved plan stays untouched
// until a particular segment is actually dragged. Corners use the full cuts.
export function resizeEdges(base: Layout, board: Board, width: number): ResizeEdge[] {
  const sizes = board.map(cardSize);
  const gap = gutter(width);
  return base.cuts.flatMap<ResizeEdge>(cut => {
    const root = base.root !== undefined ? separate(base.root, cut, base.gap) : undefined;
    if (root === undefined || !validPlan(root, board.length)) return [{ cut }];
    const min = measure(root, sizes, gap);
    const spacing = base.gap / (gap * Math.min(1, width / min.width, base.height / min.height));
    const plan: Arrangement = { mode: 'manual', root };
    if (Math.abs(spacing - 1) > 1e-8) plan.spacing = spacing;
    const basis = place(root, sizes, width, base.height, gap, plan);
    const pieces = basis.cuts.filter(c => c.axis === cut.axis && Math.abs(c.position - cut.position) < 0.01 &&
      c.start >= cut.start - 0.01 && c.end <= cut.end + 0.01);
    if (pieces.length < 2) return [{ cut }];
    return pieces.map(piece => ({ cut: piece, basis }));
  });
}

// Hit-test the original slots, never an animated neighbour crossing the pointer.
// In a narrow gap keep the previous target. Outside the canvas the drop is cancelled.
export function dropIndex(layout: Layout, width: number, x: number, y: number, last: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > width || y > layout.height) return -1;
  const contains = (b: Box, pad: number) => x >= b.x - pad && x <= b.x + b.width + pad &&
    y >= b.y - pad && y <= b.y + b.height + pad;
  const hit = layout.boxes.findIndex(b => contains(b, 0));
  if (hit !== -1) return hit;
  const previous = layout.boxes[last];
  if (previous && contains(previous, layout.gap)) return last;
  return layout.boxes.findIndex(b => contains(b, layout.gap / 2));
}

// The four edges share their corners diagonally. Aim for 44 points even on a
// short strip, reserving at least the middle third of each axis for reordering.
export function dropInsets({ width, height }: Bounds) {
  const limit = Math.max(72, Math.min(width, height) * 0.3);
  const depth = (span: number) => Math.min(span / 3, Math.max(44, span * 0.24), limit);
  return { x: depth(width), y: depth(height) };
}

export function dropSide(box: Box, x: number, y: number, previous?: Side): Side | undefined {
  const localX = x - box.x, localY = y - box.y;
  if (!Number.isFinite(localX) || !Number.isFinite(localY) || box.width <= 0 || box.height <= 0) return;
  const dx = Math.min(localX, box.width - localX);
  const dy = Math.min(localY, box.height - localY);
  // dropIndex keeps a target in the gutter. Keep its preview as well, including
  // the small rounded corners where there is no clear direction.
  if (dx < 0 || dy < 0 || Math.max(dx, dy) < Math.min(8, box.width * 0.08, box.height * 0.08)) return previous;
  const edge = dropInsets(box);
  const horizontal = localX < box.width / 2 ? 'left' : 'right';
  const vertical = localY < box.height / 2 ? 'top' : 'bottom';
  // Let a finger drift slightly across a boundary without flickering between
  // two different previews. This allowance never carries into another tile.
  const slack = Math.min(10, edge.x * 0.18, edge.y * 0.18);
  const nx = (dx - (previous === horizontal ? slack : 0)) / edge.x;
  const ny = (dy - (previous === vertical ? slack : 0)) / edge.y;
  if (Math.min(nx, ny) <= 1) return nx <= ny ? horizontal : vertical;
}

// Bound the displayed card, not the pointer. The latter must still be able to
// leave the canvas so the user can cancel a drag by releasing outside it.
export function dragCenter(x: number, y: number, box: Bounds, viewport: Bounds) {
  return {
    x: clamp(x, box.width / 2, viewport.width - box.width / 2),
    y: clamp(y, box.height / 2, viewport.height - box.height / 2),
  };
}

// Calculate the final sizes before committing the change. Keep the original render
// order during the gesture so the view holding the pointer stays mounted.
export function previewMove(board: Board, base: Layout, width: number, from: number, to: number): Layout {
  const next = relocate(board, from, to, base.arrangement);
  if (next === board || !base.boxes.length) return base;
  const preview = arrange(next, width, base.height, true, base.arrangement);
  const byId = new Map(next.map((m, i) => [m.id, i]));
  const order = board.map(m => byId.get(m.id)!);
  return { ...preview, boxes: order.map(i => preview.boxes[i]!), scales: order.map(i => preview.scales[i]!) };
}
