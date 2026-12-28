import type { Device } from '../devices';
import type { DriveKind } from '../model';
import { parameterError, parameters } from './parameters';

// The file stores only data, with stable references to the station's devices.
// No JavaScript or runtime state is stored in a program.
type Base = { id: string };
type Binding = { deviceId: string | null };
export const comparisons = ['>', '≥', '<', '≤', '=', '≠'] as const;
export type Comparison = typeof comparisons[number];
export type Test = Binding & { operator: Comparison; value: number };
export type Block = Base & (
  | (Binding & { op: DriveKind; value: number; ramp: number; seconds: number })
  | (Binding & { op: 'servo'; angle: number; speed: number; wait: boolean })
  | (Binding & { op: 'stop' })
  | { op: 'wait'; seconds: number }
  | { op: 'repeat'; count: number; body: Block[] }
  | { op: 'parallel'; branches: Block[][] }
  | (Test & { op: 'if'; body: Block[]; otherwise: Block[] })
  | (Test & { op: 'until'; timeout: number })
);
export type Op = Block['op'];
export type Branch = 'body' | 'otherwise' | number;
export const maxDepth = 12;
export const blockTitles: Record<Op, string> = {
  servo: 'Повернуть сервопривод', dc: 'Задать мощность', bldc: 'Задать обороты', stop: 'Остановить привод',
  wait: 'Ждать', repeat: 'Повторить', parallel: 'Параллельно', if: 'Если', until: 'Ждать условия',
};
export const operations: Op[] = ['servo', 'dc', 'bldc', 'stop', 'wait', 'repeat', 'parallel', 'if', 'until'];

export function matches(op: Op, d: Device) {
  switch (op) {
    case 'dc': case 'bldc': case 'servo': return d.kind === op;
    case 'stop': return d.kind === 'dc' || d.kind === 'bldc' || d.kind === 'servo';
    case 'if': case 'until': return d.kind !== 'camera';
    default: return false;
  }
}
export function* walk(blocks: Block[]): Generator<Block> {
  for (const step of blocks) {
    yield step;
    if ('body' in step) yield* walk(step.body);
    if ('otherwise' in step) yield* walk(step.otherwise);
    if (step.op === 'parallel') for (const branch of step.branches) yield* walk(branch);
  }
}
export function programReferences(blocks: Block[], id: string) {
  for (const b of walk(blocks)) if ('deviceId' in b && b.deviceId === id) return true;
  return false;
}
export function detachDevice(blocks: Block[], id: string): Block[] {
  return blocks.map(b => {
    const next = 'deviceId' in b && b.deviceId === id ? { ...b, deviceId: null } : b;
    if (next.op === 'if') return { ...next, body: detachDevice(next.body, id), otherwise: detachDevice(next.otherwise, id) };
    if (next.op === 'repeat') return { ...next, body: detachDevice(next.body, id) };
    if (next.op === 'parallel') return { ...next, branches: next.branches.map(branch => detachDevice(branch, id)) };
    return next;
  });
}
export function targets(blocks: Block[]) {
  const result = new Set<string>();
  for (const b of walk(blocks)) {
    if ('deviceId' in b && b.deviceId && b.op !== 'if' && b.op !== 'until') result.add(b.deviceId);
  }
  return result;
}
export function checkBindings(blocks: Block[], devices: ReadonlyMap<string, Device>) {
  for (const step of walk(blocks)) {
    if (!('deviceId' in step) || step.deviceId === null) continue;
    const d = devices.get(step.deviceId);
    if (!d || !matches(step.op, d)) return 'Проверьте устройство блока «' + blockTitles[step.op] + '».';
  }
}
export function issueForBlock(b: Block, d?: Device) {
  if ('deviceId' in b && (!d || !matches(b.op, d))) return 'Выберите устройство.';
  if (b.op === 'parallel') {
    if (!Array.isArray(b.branches) || b.branches.length < 2) return 'Для параллельного запуска нужны хотя бы две ветки.';
    const empty = b.branches.findIndex(branch => !Array.isArray(branch) || !branch.length);
    if (empty >= 0) return 'Добавьте хотя бы один блок в ветку ' + (empty + 1) + '.';
  }
  for (const field of parameters(b, d)) {
    const error = parameterError(field);
    if (error) return field.label + ' · ' + error;
  }
  if ('body' in b && !b.body.length && !(b.op === 'if' && b.otherwise.length)) return 'Добавьте блок внутрь.';
}
export function parallelIssue(block: Extract<Block, { op: 'parallel' }>, devices: ReadonlyMap<string, Device>): string | undefined {
  const issue = issueForBlock(block);
  if (issue) return issue;
  const owner = new Map<string, number>();
  for (const [index, branch] of block.branches.entries()) {
    // Reserve all possible commands, including stops and both sides of nested
    // conditions. Read-only tests and repeated commands in one branch are fine.
    for (const id of targets(branch)) {
      const previous = owner.get(id);
      if (previous !== undefined) {
        const d = devices.get(id);
        if (d && matches('stop', d)) {
          return 'Ветки ' + (previous + 1) + ' и ' + (index + 1) + ' управляют одним приводом на порту «' + d.port + '». Выберите разные приводы.';
        }
      }
      owner.set(id, index);
    }
  }
}
export function programIssue(blocks: Block[], devices: Device[]) {
  if (!blocks.length) return { id: '', message: 'Добавьте хотя бы один блок.' };
  const byId = new Map(devices.map(d => [d.id, d]));
  for (const b of walk(blocks)) {
    const problem = b.op === 'parallel' ? parallelIssue(b, byId)
      : issueForBlock(b, 'deviceId' in b && b.deviceId ? byId.get(b.deviceId) : undefined);
    if (problem) return { id: b.id, message: '«' + blockTitles[b.op] + '» · ' + problem };
  }
}

export function accepts(sample: number, test: Test) {
  if (!Number.isFinite(sample)) return false;
  switch (test.operator) {
    case '>': return sample > test.value;
    case '≥': return sample >= test.value;
    case '<': return sample < test.value;
    case '≤': return sample <= test.value;
    case '=': return Math.abs(sample - test.value) < 1e-6;
    case '≠': return Math.abs(sample - test.value) >= 1e-6;
  }
}
