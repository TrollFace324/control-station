import type { Device } from '../devices';
import { matches, maxDepth, targets, walk, type Block, type Branch, type Op } from './blocks';

// The same address is used by a touch on an insertion point and by a drop.
// Index is always measured in the original, unmodified list.
export type Slot = { parent: string | null; branch: Branch; index: number };
export const rootSlot = (index: number): Slot => ({ parent: null, branch: 'body', index });
export const slotKey = (s: Slot) => [s.parent ?? '', s.branch, s.index].join('/');

export function optionsFor(op: Op, devices: Device[]) {
  const available = devices.filter(d => matches(op, d));
  if (op === 'until' || op === 'if') {
    const rank = (d: Device) => d.kind === 'sensor' ? 0 : d.kind === 'encoder' ? 1 : d.kind === 'servo' ? 2 : 3;
    available.sort((a, b) => rank(a) - rank(b));
  }
  return available;
}
export function newBlock(op: Op, devices: Device[], id: string): Block {
  const d = optionsFor(op, devices)[0];
  const deviceId = d?.id ?? null;
  switch (op) {
    case 'servo': return { id, op, deviceId, angle: d?.kind === 'servo' ? d.max : 180, speed: d?.kind === 'servo' ? d.speed : 90, wait: true };
    case 'dc': case 'bldc': return { id, op, deviceId, value: Math.min(op === 'dc' ? 50 : 1500, d && 'limit' in d ? d.limit : Infinity), seconds: 1, ramp: 0 };
    case 'stop': return { id, op, deviceId };
    case 'wait': return { id, op, seconds: 1 };
    case 'repeat': return { id, op, count: 3, body: [] };
    case 'parallel': return { id, op, branches: [[], []] };
    case 'if': return { id, op, deviceId, operator: '≥', value: 1, body: [], otherwise: [] };
    case 'until': return { id, op, deviceId, operator: '≥', value: 1, timeout: 10 };
  }
}
export function rebind(b: Block, d: Device): Block {
  if (!matches(b.op, d) || !('deviceId' in b) || d.id === b.deviceId) return b;
  if (b.op === 'servo' && d.kind === 'servo') {
    return { ...b, deviceId: d.id, angle: Math.max(d.min, Math.min(d.max, b.angle)), speed: d.speed };
  }
  if ((b.op === 'dc' || b.op === 'bldc') && 'limit' in d) {
    return { ...b, deviceId: d.id, value: Math.max(-d.limit, Math.min(d.limit, b.value)) };
  }
  return { ...b, deviceId: d.id };
}
export function idSource(blocks: Block[]) {
  const used = new Set([...walk(blocks)].map(b => b.id));
  let n = 0;
  return () => {
    while (used.has('step' + ++n)) { /* find the next gap */ }
    const id = 'step' + n;
    used.add(id);
    return id;
  };
}
export function cloneBlock(b: Block, next: () => string): Block {
  const id = next();
  const copy = (list: Block[]) => list.map(s => cloneBlock(s, next));
  if (b.op === 'parallel') return { ...b, id, branches: b.branches.map(copy) };
  if (b.op === 'if') return { ...b, id, body: copy(b.body), otherwise: copy(b.otherwise) };
  if (b.op === 'repeat') return { ...b, id, body: copy(b.body) };
  return { ...b, id };
}
function children(b: Block): [Branch, Block[]][] {
  switch (b.op) {
    case 'parallel': return b.branches.map((list, i) => [i, list]);
    case 'if': return [['body', b.body], ['otherwise', b.otherwise]];
    case 'repeat': return [['body', b.body]];
    default: return [];
  }
}
export function locate(blocks: Block[], id: string, parent: string | null = null, branch: Branch = 'body'): Slot | undefined {
  for (const [index, b] of blocks.entries()) {
    if (b.id === id) return { parent, branch, index };
    for (const [key, list] of children(b)) {
      const slot = locate(list, id, b.id, key);
      if (slot) return slot;
    }
  }
}

// Keep the path from the addressed list back to the root. Missing or removed
// branches are distinct from valid branches that happen to be empty.
type Ancestor = { siblings: Block[]; index: number; block: Block; branch: Branch };
function resolve(blocks: Block[], slot: Slot, path?: Ancestor[]): Block[] | undefined {
  if (slot.parent === null) return slot.branch === 'body' ? blocks : undefined;
  for (const [index, block] of blocks.entries()) {
    for (const [branch, list] of children(block)) {
      const found = block.id === slot.parent ? (branch === slot.branch ? list : undefined) : resolve(list, slot, path);
      if (found) {
        path?.push({ siblings: blocks, index, block, branch });
        return found;
      }
    }
  }
}
export function listAt(blocks: Block[], slot: Slot): Block[] {
  return resolve(blocks, slot) ?? [];
}

// Commands in the same branch run in sequence. Only sibling branches of
// parallel ancestors may own a drive at the same time as this insertion.
export function devicesForSlot(blocks: Block[], slot: Slot, devices: Device[]): Device[] {
  const path: Ancestor[] = [];
  const list = resolve(blocks, slot, path);
  if (!list || !Number.isInteger(slot.index) || slot.index < 0 || slot.index > list.length) return devices;
  const busy = new Set<string>();
  for (const { block, branch } of path) {
    if (block.op !== 'parallel') continue;
    for (const [i, other] of block.branches.entries()) {
      if (i !== branch) for (const id of targets(other)) busy.add(id);
    }
  }
  if (!busy.size) return devices;
  return [...devices.filter(d => !busy.has(d.id)), ...devices.filter(d => busy.has(d.id))];
}

function editList(blocks: Block[], at: Slot, edit: (items: Block[]) => Block[]) {
  const path: Ancestor[] = [];
  const list = resolve(blocks, at, path);
  if (!list) return blocks;
  let next = edit(list);
  if (next === list) return blocks;
  for (const { siblings, index, block, branch } of path) {
    const updated = siblings.slice();
    if (block.op === 'parallel' && typeof branch === 'number') {
      const branches = block.branches.slice();
      branches[branch] = next;
      updated[index] = { ...block, branches };
    } else if (block.op === 'if' && branch === 'otherwise') {
      updated[index] = { ...block, otherwise: next };
    } else if ('body' in block) {
      updated[index] = { ...block, body: next };
    }
    next = updated;
  }
  return next;
}
export function updateBlock(blocks: Block[], id: string, replacement?: Block): Block[] {
  const at = locate(blocks, id);
  if (!at) return blocks;
  return editList(blocks, at, list => replacement ? list.map(b => b.id === id ? replacement : b) : list.filter(b => b.id !== id));
}
function fits(blocks: Block[], depth = 0): boolean {
  return blocks.every(b => depth <= maxDepth && children(b).every(([, list]) => fits(list, depth + 1)));
}
export function dropBlock(blocks: Block[], block: Block, to: Slot): Block[] {
  if (!Number.isInteger(to.index) || to.index < 0) return blocks;
  const from = locate(blocks, block.id);
  // A drag may still reference an earlier revision of the selected subtree.
  const moving = from ? listAt(blocks, from)[from.index]! : block;
  if (to.parent !== null && [...walk([moving])].some(b => b.id === to.parent)) return blocks;
  let index = to.index;
  if (from && from.parent === to.parent && from.branch === to.branch) {
    if (index > from.index) index--;
    if (index === from.index) return blocks;
  }
  const rest = from ? updateBlock(blocks, moving.id) : blocks;
  const result = editList(rest, to, list => {
    if (index > list.length) return list;
    return [...list.slice(0, index), moving, ...list.slice(index)];
  });
  return result !== rest && fits(result) ? result : blocks;
}

export function example(devices: Device[]): Block[] {
  const next = idSource([]);
  const servo = devices.find(d => d.kind === 'servo');
  const drive = devices.find(d => d.kind === 'dc') ?? devices.find(d => d.kind === 'bldc');
  const body: Block[] = [];
  if (servo) body.push({ id: next(), op: 'servo', deviceId: servo.id, angle: servo.max, speed: servo.speed, wait: true });
  if (drive && 'limit' in drive) body.push({ id: next(), op: drive.kind, deviceId: drive.id, value: Math.min(drive.limit, drive.kind === 'dc' ? 40 : 1200), seconds: 1, ramp: .5 });
  body.push({ id: next(), op: 'wait', seconds: .5 });
  if (servo) body.push({ id: next(), op: 'servo', deviceId: servo.id, angle: servo.home, speed: servo.speed, wait: true });
  return [{ id: next(), op: 'repeat', count: 2, body }];
}
