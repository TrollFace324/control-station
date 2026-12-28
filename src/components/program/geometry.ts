// The seam lies at y=0 or y=height in the layout. Leave room inside the SVG
// for the 2 px selection stroke and the tab extending into the next row.
export const strokePad = 1;
export const tabDepth = 7;

export function branchIndent(depth: number) {
  return depth < 5 ? 20 : 8;
}

export function spineWidth(depth: number) {
  return depth < 5 ? 12 : 5;
}

// y is the centre of the seam in the scrollable canvas. Neighbouring
// branches can have the same y and different widths or trailing slot heights.
export function slotDistance(x: number, y: number, slot: { x: number; y: number; width: number; height: number }) {
  const dx = Math.max(0, slot.x - x - 6, x - slot.x - slot.width - 6);
  const dy = Math.max(0, Math.abs(slot.y - y) - slot.height / 2);
  return dy + dx * 1.4;
}

// Both halves of a joint follow the very same two cubic curves, traversed in
// opposite directions. The indent moves only the end facing the inner branch.
export function joint(y: number, indent = 0, reverse = false) {
  const x = 24 + indent;
  const tip = y + tabDepth;
  const p = [[x,y], [x+4,y], [x+5,tip], [x+9,tip],
    [x+28,tip], [x+32,tip], [x+33,y], [x+37,y]];
  if (reverse) p.reverse();
  return 'H' + p[0]![0] + ' C' + p.slice(1, 4).join(' ') + ' H' + p[4]![0] + ' C' + p.slice(5).join(' ');
}

type Edge = number | readonly number[] | null;
export type Edges = {
  // null means a closed edge (the start of the script or the end of the stack).
  // Parallel branches share one edge with a joint above each stack.
  inlet?: Edge;
  outlet?: Edge;
  // Only horizontal parts of a compound block continue into vertical rails.
  depth?: number;
};

function joints(y: number, edge: Edge, depth: number | undefined, reverse = false) {
  if (edge === null) return '';
  const offsets = typeof edge === 'number' ? [edge] : edge;
  return (reverse ? [...offsets].reverse() : offsets).map(x => {
    const tab = joint(y, x, reverse);
    if (!x || depth === undefined) return tab;
    // Continue the contour down both sides of the rail. The cap lies outside
    // the SVG viewport, so neither the normal nor the selected stroke crosses
    // the fill between the header, the vertical body and the footer.
    const left = x - branchIndent(depth) + strokePad;
    const right = left + spineWidth(depth);
    const cap = reverse ? y + tabDepth + 3 * strokePad : y - 3 * strokePad;
    const rail = 'H' + (reverse ? right : left) + ' V' + cap + ' H' + (reverse ? left : right) + ' V' + y;
    return reverse ? tab + ' ' + rail : rail + ' ' + tab;
  }).join(' ');
}

// Use the very same integer boundaries for the drawn joints and the columns.
// Balance a partial last row so a single narrow branch is never left orphaned.
export function parallelRows(width: number, count: number, depth: number, nestedIndent = 0) {
  const indent = branchIndent(depth);
  const capacity = Math.max(1, Math.floor(width / (198 + nestedIndent)));
  const rows = [];
  for (let first = 0; first < count;) {
    const remaining = count - first;
    const n = Math.ceil(remaining / Math.ceil(remaining / capacity));
    const x = (i: number) => i === n ? width : Math.round(i * width / n);
    const columns = Array.from({ length: n }, (_, i) => ({ index: first + i, width: x(i + 1) - x(i) }));
    rows.push({ columns, joints: columns.map((_, i) => x(i) + indent) });
    first += n;
  }
  return rows;
}

export function blockOutline(width: number, height: number, { inlet = 0, outlet = 0, depth }: Edges) {
  const left = strokePad, right = width - strokePad;
  const top = strokePad, bottom = top + height;
  const r = Math.min(9, Math.floor(height / 2));
  // The straight edges meet the vertical spine of a loop or conditional.
  const lt = inlet ? 0 : r;
  const lb = outlet ? 0 : r;
  return [
    'M', left, top + lt, 'Q', left, top, left + lt, top,
    joints(top, inlet, depth),
    'H', right - r, 'Q', right, top, right, top + r,
    'V', bottom - r, 'Q', right, bottom, right - r, bottom,
    joints(bottom, outlet, depth, true),
    'H', left + lb, 'Q', left, bottom, left, bottom - lb, 'Z',
  ].join(' ');
}
