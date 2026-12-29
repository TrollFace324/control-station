import { isMotors, type Board, type Module } from './model';
import { buttonSize } from './buttonLayout';
import { motorCounts, motorSize } from './motorLayout';
import { split, sum, type Arrangement, type Axis, type Plan } from './tiling';

function programSize(count: number, columns: number) {
  return { width: 16 + 336 * columns, height: 65 + 64 * Math.ceil(count / columns) };
}

// Use the card's actual aspect ratio. A low, wide panel can accommodate more
// buttons side by side, while a narrow one can use the same space vertically.
export function programGrid(count: number, width: number, height: number) {
  let columns = 1, scale = 0;
  for (let n = 1; n <= count; n++) {
    const size = programSize(count, n);
    const horizontal = width / size.width;
    if (horizontal < scale - 1e-6) break;
    const fit = Math.min(1, horizontal, height / size.height);
    if (fit > scale + 1e-6 || (fit >= 1 && width >= n * 450 && Math.ceil(count / n) < Math.ceil(count / columns))) {
      scale = fit;
      columns = n;
    }
  }
  return { columns, scale };
}

export function cardSize(m: Module) {
  const grow = m.size === 'large' ? 1 : m.size === 'compact' ? -1 : 0;
  let height = 170, normal = 3, width = 286, ratio = 1.5;
  if (m.kind === 'field') { height = 303; normal = 4; width = 295; ratio = 1.3; }
  if (m.kind === 'camera') { width = 294; ratio = 1.85; }
  if (m.kind === 'buttons') {
    ({ width, height } = buttonSize(m.buttons.length));
    normal = Math.max(2, Math.ceil(height / 78));
    ratio = width / height;
  }
  if (m.kind === 'program') {
    const count = m.programs.length;
    ({ width, height } = programSize(count, Math.max(1, Math.round(Math.sqrt(count / 6)))));
    normal = Math.max(2, Math.ceil(height / 78));
    ratio = width / height;
  }
  if (m.kind === 'cameraInfo') {
    height = m.properties.length > 3 ? 121 : 71;
    normal = 1;
    width = 290;
    ratio = 5;
  }
  const controls = isMotors(m) || m.kind === 'servo' ? motorCounts(m) : undefined;
  if (controls) {
    ({ width, height } = motorSize(controls));
    normal = controls.vertical ? Math.max(3, Math.round(height / 78)) : 1 + controls.horizontal;
    ratio = Math.max(width, 340) / height;
  }
  if (m.kind === 'sensors') {
    width = 300;
    height = 65 + m.meters.length * 48;
    normal = Math.max(2, Math.ceil(height / 78));
    ratio = 340 / height;
  }
  return { rows: Math.max(1, normal + grow), width, height, ratio, programCount: m.kind === 'program' ? m.programs.length : undefined,
    buttonCount: m.kind === 'buttons' ? m.buttons.length : undefined,
    controls: controls?.vertical ? controls : undefined };
}

type Unit = { plan: Plan; span: number; rows: number };
function unitsFor(board: Board) {
  const units: Unit[] = [];
  const taken = new Set<number>();
  // Keep each nearby readout below its own feed. Prefer an explicit video
  // binding over a device match. Each readout occupies exactly one slot.
  board.forEach((card, i) => {
    if (taken.has(i)) return;
    const { rows } = cardSize(card);
    let info: number | undefined;
    if (card.kind === 'camera') {
      for (let j = i + 1; j <= i + 2; j++) {
        const candidate = board[j];
        if (taken.has(j) || candidate?.kind !== 'cameraInfo' || candidate.span !== card.span) continue;
        if (candidate.cameraId === card.id) { info = j; break; }
        if (!candidate.cameraId && candidate.deviceId === card.deviceId) info ??= j;
      }
    }
    if (info !== undefined) {
      taken.add(info);
      const other = cardSize(board[info]!).rows;
      units.push({ plan: split('y', [i, info], [rows, other]), span: card.span, rows: rows + other });
    } else units.push({ plan: i, span: card.span, rows });
  });
  return units;
}

function pack(groups: Unit[][], axis: Axis): Plan {
  const horizontal = axis === 'x';
  const lines = groups.map(group => split(axis, group.map(u => u.plan), group.map(u => horizontal ? u.span : u.rows)));
  return split(horizontal ? 'y' : 'x', lines, groups.map(g => Math.max(...g.map(u => horizontal ? u.rows : u.span))));
}

function divide<T>(items: T[], lines: number) {
  const groups: T[][] = [];
  for (let start = 0; start < items.length; ) {
    const n = Math.ceil((items.length - start) / (lines - groups.length));
    groups.push(items.slice(start, start + n));
    start += n;
  }
  return groups;
}

// Enumerate row breaks for small dashboards. For large ones cap the work by
// sampling balanced alternatives around the available screen's aspect ratio.
function* groupings(units: Unit[], width: number, height: number): Generator<Unit[][]> {
  const natural: Unit[][] = [];
  let row: Unit[] = [], used = 0;
  for (const u of units) {
    if (used + u.span > 12) { natural.push(row); row = []; used = 0; }
    used += u.span;
    row.push(u);
  }
  natural.push(row);
  yield natural;
  if (units.length <= 7) {
    function* generate(start: number, groups: Unit[][]): Generator<Unit[][]> {
      if (start === units.length) { yield groups; return; }
      for (let end = start + 1; end <= Math.min(start + 4, units.length); end++) {
        const part = units.slice(start, end);
        if (part.length > 1 && part.some(u => u.span === 12)) break;
        yield* generate(end, [...groups, part]);
      }
    }
    yield* generate(0, []);
  } else {
    const rows = Math.sqrt(units.length * 1.45 * height / width);
    for (let i = Math.max(1, Math.floor(rows) - 2); i <= Math.min(units.length, Math.ceil(rows) + 2); i++) {
      const lines: Unit[][] = [];
      let group: Unit[] = [];
      for (const u of units) {
        if (group.length && (u.span === 12 || group[0]!.span === 12 || group.length >= Math.ceil(units.length / i))) {
          lines.push(group);
          group = [];
        }
        group.push(u);
      }
      if (group.length) lines.push(group);
      yield lines;
    }
  }
}

function* grids(indices: number[], width: number, height: number) {
  const expected = Math.sqrt(indices.length * 1.45 * height / width);
  const first = Math.max(1, Math.min(indices.length, Math.floor(expected) - 2));
  for (let n = first; n <= Math.min(indices.length, Math.ceil(expected) + 2); n++) {
    yield split('y', divide(indices, n).map(row => split('x', row)));
  }
}

export function* plans(board: Board, width: number, height: number, layout?: Arrangement): Generator<Plan> {
  if (board.length === 1) { yield 0; return; }
  if (layout?.mode === 'manual') { yield layout.root; return; }
  if (layout) {
    const indices = board.map((_, i) => i);
    if (layout.mode === 'grid') { yield* grids(indices, width, height); return; }
    const wide = width >= height * 1.12;
    const rest = indices.filter(i => i !== layout.primary);
    for (const grid of grids(rest, wide ? width * 0.44 : width, wide ? height : height * 0.48)) {
      yield split(wide ? 'x' : 'y', [layout.primary, grid], wide ? [56, 44] : [52, 48]);
    }
    return;
  }
  const units = unitsFor(board);
  if (units.length === 1) { yield units[0]!.plan; return; }
  for (const groups of groupings(units, width, height)) yield pack(groups, 'x');
  // Tall visual panels can share a row with a stack of smaller controls.
  if (!units.some(u => u.span === 12) && width > height) {
    for (let n = 2; n <= Math.min(units.length - 1, 4); n++) {
      yield pack(divide(units, n), 'y');
      yield pack(divide([...units].reverse(), n).reverse().map(g => g.reverse()), 'y');
    }
    if (units.length >= 3 && units.length <= 5) {
      yield pack([units.slice(0, 1), units.slice(1)], 'y');
      yield pack([units.slice(0, -1), units.slice(-1)], 'y');
    }
  }
}

type Area = { width: number; height: number; x: number; y: number };
export function quality(board: Board, boxes: Area[], scales: number[], width: number, layout?: Arrangement) {
  // Readability dominates. Break ties using requested widths, preferred aspect
  // ratios and the benefit of keeping the two drive controls side by side.
  let score = 0;
  const scale = Math.min(...scales);
  const motor = board.findIndex(m => m.kind === 'dc');
  const brushless = board.findIndex(m => m.kind === 'bldc');
  for (const [i, box] of boxes.entries()) {
    const card = board[i]!;
    score += 1.8 * scales[i]!;
    score -= 0.43 * Math.abs(Math.log(box.width / box.height / cardSize(card).ratio));
    if (!layout) score -= 0.95 * Math.abs(Math.log((box.width / width) / (card.span / 12)));
  }
  if (!layout && motor >= 0 && brushless >= 0 && Math.abs(motor - brushless) === 1 &&
    boxes[motor]!.y === boxes[brushless]!.y) score += 0.26;
  if (layout?.mode === 'grid') {
    const areas = boxes.map(b => b.width * b.height);
    score -= (Math.max(...areas) - Math.min(...areas)) / sum(areas) * board.length;
  }
  return 3.9 * scale + score / board.length;
}
