import { isDrive, isServo, type Device } from '../devices';
import { clamp, type Board, type ProgramScript, type Values } from '../model';
import type { Sample, Simulator } from '../simulation';
import { accepts, programIssue, targets, type Block } from './blocks';

type Status = 'running' | 'paused' | 'done' | 'stopped' | 'error';
export type Progress = {
  status: Status;
  blockId?: string;
  elapsed: number;
  fraction: number;
  overall: number;
  iteration?: string;
  error?: string;
};
type Frame = { list: Block[]; cursor: number; count: number; round: number };
const frame = (list: Block[], count = 1): Frame => ({ list, cursor: 0, count, round: 1 });
type Context = { simulator: Simulator; commands: Values; board: Board };
type Pass = { waiting: boolean; recheck: boolean; expired?: { sequence: Sequence; port: string } };
const epsilon = 1e-8;
const instructionLimit = 128;

// Script IDs are local to a module. Neither ID allows a colon in profiles.
export function programKey(moduleId: string, scriptId: string): string {
  return moduleId + ':' + scriptId;
}

export function reading(d: Device, data: Sample): number | undefined {
  switch (d.kind) {
    case 'dc': case 'bldc': return data.rpm[d.port];
    case 'servo': return data.servos?.[d.port];
    case 'encoder': return data.encoders[d.port];
    case 'sensor': return data.sensors[d.port];
  }
}

// A branch has its own instruction pointer, loop stack and ramp, but no
// simulator, actuator ownership or independent timer.
class Sequence {
  readonly stack: Frame[];
  block?: Block;
  branches?: Sequence[];
  since = 0;
  from = 0;
  constructor(list: Block[], readonly progress: Pick<Progress, 'blockId' | 'iteration' | 'fraction'> = { fraction: 0 }) {
    this.stack = [frame(list)];
  }
  get done() { return this.stack.length === 0; }
  position() {
    // Each block owns one equal share of its list. Only the chosen branch
    // appears on the stack, and every iteration owns a share of its loop.
    let part = this.block ? this.progress.fraction : 0;
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const { list, cursor, round, count } = this.stack[i]!;
      const inBlock = this.block || i < this.stack.length - 1;
      const completed = inBlock ? cursor - 1 : cursor;
      const within = list.length ? (completed + part) / list.length : 1;
      part = (round - 1 + within) / count;
    }
    return this.done ? 1 : clamp(part, 0, 1);
  }
  // Every active branch contributes its next deadline to the same clock.
  nextStep(limit: number): number {
    if (this.branches) {
      for (const branch of this.branches) limit = branch.nextStep(limit);
      return limit;
    }
    const b = this.block;
    if (b?.op === 'dc' || b?.op === 'bldc') {
      const end = this.since + epsilon < b.ramp ? b.ramp : b.ramp + b.seconds;
      return Math.min(limit, end - this.since);
    }
    if (b?.op === 'wait') return Math.min(limit, b.seconds - this.since);
    if (b?.op === 'until') return Math.min(limit, b.timeout - this.since);
    return limit;
  }
  prepareDrives(average: Values, commands: Values, dt: number, devices: ReadonlyMap<string, Device>) {
    if (this.branches) {
      for (const branch of this.branches) branch.prepareDrives(average, commands, dt, devices);
      return;
    }
    const b = this.block;
    if (b?.op !== 'dc' && b?.op !== 'bldc') return;
    const port = devices.get(b.deviceId!)!.port;
    const end = this.since + dt;
    if (this.since + epsilon < b.ramp) {
      // Integrate the exact average velocity, but expose the end-of-step
      // speed to every observer, including a branch earlier in the list.
      const delta = b.value - this.from;
      average[port] = this.from + delta * ((this.since + dt / 2) / b.ramp);
      commands[port] = end + epsilon < b.ramp ? Math.round(this.from + delta * (end / b.ramp)) : b.value;
    }
    if (b.seconds && end + epsilon >= b.ramp + b.seconds) commands[port] = 0;
  }
}

class Run {
  private readonly root: Sequence;
  private readonly iterations = new Map<Block[], number>();
  private resumeActions: ((ctx: Context) => void)[] = [];
  private travelling = new Map<string, () => number>();
  private devices: Map<string, Device>;
  readonly outputs: Device[];
  readonly progress: Omit<Progress, 'overall'> = { status: 'running', fraction: 0, elapsed: 0 };

  constructor(program: ProgramScript, devices: Device[]) {
    this.root = new Sequence(program.blocks, this.progress);
    this.devices = new Map(devices.map(d => [d.id, d]));
    this.outputs = [...targets(program.blocks)].map(id => this.devices.get(id)!);
  }
  snapshot(): Progress {
    let overall = this.root.position();
    // Non-blocking moves can outlive the final instruction. Include their
    // remaining travel so the progress bar only fills when all are done.
    for (const fraction of this.travelling.values()) overall = Math.min(overall, fraction());
    return { ...this.progress, overall: this.progress.status === 'done' ? 1 : overall };
  }
  stopOutputs({ simulator, commands }: Context) {
    for (const d of this.outputs) {
      if (isServo(d)) simulator.hold(d.id);
      if (isDrive(d)) commands[d.port] = 0;
    }
  }
  pause(ctx: Context) {
    if (this.progress.status === 'paused') {
      this.progress.status = 'running';
      for (const resume of this.resumeActions) resume(ctx);
      this.resumeActions = [];
      return;
    }
    for (const d of this.outputs) {
      if (isDrive(d)) {
        const value = ctx.commands[d.port] ?? 0;
        this.resumeActions.push(({ commands }) => { commands[d.port] = value; });
      }
      if (isServo(d)) {
        const { target, speed } = ctx.simulator.servo(d.id)!;
        this.resumeActions.push(({ simulator }) => simulator.moveServo(d, target, speed));
      }
    }
    this.stopOutputs(ctx);
    this.progress.status = 'paused';
  }
  finish(ctx: Context, status: 'done' | 'stopped' | 'error', error?: string) {
    this.stopOutputs(ctx);
    this.progress.status = status;
    this.progress.error = error;
    if (status === 'done') this.progress.fraction = 1;
  }
  // Stop a shared simulation step at the next block boundary. Rounding each
  // individual action up to a frame would accumulate drift inside a repeat.
  nextStep(limit: number, simulator: Simulator) {
    if (this.progress.status !== 'running') return limit;
    limit = this.root.nextStep(limit);
    for (const d of this.outputs) {
      if (!isServo(d)) continue;
      const axis = simulator.servo(d.id)!;
      if (axis.angle !== axis.target) limit = Math.min(limit, Math.abs(axis.target - axis.angle) / axis.speed);
    }
    return limit;
  }
  prepareDrives(average: Values, commands: Values, dt: number) {
    if (this.progress.status === 'running') this.root.prepareDrives(average, commands, dt, this.devices);
  }
  advance(ctx: Context, dt: number) {
    const p = this.progress;
    if (p.status !== 'running') return;
    p.elapsed += dt;
    this.iterations.clear();
    // A later branch can satisfy an earlier wait at this exact timestamp.
    // Let those signals propagate before timing out or moving any shaft again.
    for (let i = 0; i < instructionLimit; i++) {
      const pass: Pass = { waiting: false, recheck: false };
      this.advanceSequence(this.root, ctx, i === 0 ? dt : 0, pass);
      if (p.status !== 'running') return;
      if (pass.recheck && i + 1 < instructionLimit) continue;
      if (pass.expired) return this.fail(ctx, pass.expired.sequence, 'Истекло время ожидания · ' + pass.expired.port);
      break;
    }
    if (!this.root.done) return;
    // Only the root waits for outstanding non-blocking moves. A child
    // finishing must not undo zero-duration commands or hold a servo.
    const moving = this.outputs.some(d => {
      if (!isServo(d)) return false;
      const axis = ctx.simulator.servo(d.id)!;
      return axis.angle !== axis.target;
    });
    if (!moving) this.finish(ctx, 'done');
    else { p.blockId = undefined; p.iteration = undefined; }
  }
  private fail(ctx: Context, sequence: Sequence, error: string) {
    this.progress.blockId = sequence.progress.blockId;
    this.progress.iteration = sequence.progress.iteration ?? this.progress.iteration;
    this.finish(ctx, 'error', error);
  }
  private advanceSequence(sequence: Sequence, ctx: Context, dt: number, pass: Pass): void {
    const { simulator, commands } = ctx;
    const p = sequence.progress;
    sequence.since += dt;
    // Limit both straight-line work and repeat visits to the same loop body.
    // A nested loop keeps its budget if its parent creates a fresh branch,
    // but cannot spend a sibling's allowance and leave it waiting forever.
    let budget = instructionLimit;
    while (!sequence.done) {
      const current = sequence.stack.at(-1)!;
      const entering = !sequence.block;
      if (entering) {
        if (current.cursor >= current.list.length) {
          if (current.round < current.count) {
            const visits = this.iterations.get(current.list) ?? 0;
            if (visits >= instructionLimit) return;
            this.iterations.set(current.list, visits + 1);
            current.round++;
            current.cursor = 0;
          } else sequence.stack.pop();
          continue;
        }
        if (budget-- <= 0) return;
        sequence.block = current.list[current.cursor++]!;
        sequence.since = 0;
        p.blockId = sequence.block.id;
        p.fraction = 0;
        const loop = [...sequence.stack].reverse().find(f => f.count > 1);
        p.iteration = loop && loop.round + ' / ' + loop.count;
      }
      const b = sequence.block!;
      const { since } = sequence;
      const d = 'deviceId' in b && b.deviceId ? this.devices.get(b.deviceId) : undefined;
      if ('deviceId' in b && !d) return this.fail(ctx, sequence, 'Устройство не подключено');
      switch (b.op) {
        case 'dc': case 'bldc': {
          const port = d!.port;
          if (entering) {
            sequence.from = Object.hasOwn(commands, port) ? commands[port]! : 0;
            if (b.ramp <= epsilon) {
              if (pass.waiting && sequence.from !== b.value) pass.recheck = true;
              commands[port] = b.value;
            }
          }
          const length = b.ramp + b.seconds;
          p.fraction = length ? clamp(since / length, 0, 1) : 1;
          if (since + epsilon < length) return;
          if (b.seconds) commands[port] = 0;
          break;
        }
        case 'servo': {
          if (!d || d.kind !== 'servo') return this.fail(ctx, sequence, 'Сервопривод не найден');
          const axis = simulator.servo(d.id)!;
          if (entering) {
            sequence.from = axis.angle;
            simulator.moveServo(d, b.angle, b.speed);
            this.travelling.delete(d.id);
            if (!b.wait && axis.angle !== b.angle) {
              const start = this.root.position(), from = axis.angle, distance = b.angle - from;
              this.travelling.set(d.id, () => start + (1 - start) * clamp((axis.angle - from) / distance, 0, 1));
            }
          }
          if (b.wait && axis.angle !== b.angle) {
            p.fraction = clamp((axis.angle - sequence.from) / (b.angle - sequence.from), 0, 1);
            return;
          }
          break;
        }
        case 'stop':
          if (d?.kind === 'servo') {
            this.travelling.delete(d.id);
            simulator.hold(d.id);
          } else {
            if (pass.waiting && commands[d!.port]) pass.recheck = true;
            commands[d!.port] = 0;
          }
          break;
        case 'wait':
          p.fraction = clamp(since / b.seconds, 0, 1);
          if (since + epsilon < b.seconds) return;
          break;
        case 'repeat':
          sequence.stack.push(frame(b.body, b.count));
          break;
        case 'parallel': {
          if (entering) sequence.branches = b.branches.map(list => new Sequence(list));
          const branches = sequence.branches!;
          for (const branch of branches) {
            // A group reached at the end of another action starts at the
            // current instant. It cannot consume that action's time again.
            if (!branch.done) this.advanceSequence(branch, ctx, entering ? 0 : dt, pass);
            if (this.progress.status === 'error') break;
          }
          p.fraction = branches.reduce((sum, branch) => sum + branch.position(), 0) / branches.length;
          if (this.progress.status === 'error' || branches.some(branch => !branch.done)) return;
          sequence.branches = undefined;
          break;
        }
        case 'if': case 'until': {
          // A preceding instantaneous command may already have changed RPM
          // or load in this frame, including a stop in a nested branch.
          const value = reading(d!, simulator.read(ctx.board, commands, 0));
          const valid = value != null && Number.isFinite(value);
          const matches = valid && accepts(value, b);
          if (b.op === 'if') {
            if (!valid) return this.fail(ctx, sequence, 'Нет показаний · ' + d!.port);
            sequence.stack.push(frame(matches ? b.body : b.otherwise));
          } else if (!matches) {
            pass.waiting = true;
            p.fraction = clamp(since / b.timeout, 0, 1);
            if (since + epsilon >= b.timeout) pass.expired ??= { sequence, port: d!.port };
            return;
          }
          break;
        }
      }
      sequence.block = undefined;
    }
  }
}

// Reserve only actuators, not inputs. Independent programs can run together.
// The controller passes a fresh command object for any operation that writes.
export class ProgramEngine {
  private active = new Map<string, Run>();
  private previous = new Map<string, Progress>();
  private owners = new Map<string, string>();
  get busy() { return this.active.size > 0; }
  snapshot() {
    const programs = new Map(this.previous);
    for (const [id, run] of this.active) programs.set(id, run.snapshot());
    return { programs, owners: this.owners as ReadonlyMap<string, string> };
  }
  start(key: string, script: ProgramScript, ctx: Context) {
    const devices = ctx.simulator.devices ?? [];
    if (this.active.has(key) || programIssue(script.blocks, devices)) return false;
    const run = new Run(script, devices);
    if (run.outputs.some(d => this.owners.has(d.id))) return false;
    this.owners = new Map(this.owners);
    for (const d of run.outputs) this.owners.set(d.id, key);
    run.stopOutputs(ctx);
    this.previous.delete(key);
    this.active.set(key, run);
    run.advance(ctx, 0);
    this.collect(key, run);
    return true;
  }
  private collect(id: string, run: Run) {
    if (run.progress.status === 'running' || run.progress.status === 'paused') return;
    this.active.delete(id);
    this.previous.set(id, run.snapshot());
    this.owners = new Map(this.owners);
    for (const d of run.outputs) this.owners.delete(d.id);
  }
  advance(ctx: Context, dt: number) {
    let remaining = clamp(dt, 0, .25);
    // Preserve responsiveness even for nested repeats of sub-millisecond
    // pulses. The simulator and every running program share this clock.
    for (let budget = 256; budget > 0; budget--) {
      let step = this.busy ? Math.min(.02, remaining) : remaining;
      for (const run of this.active.values()) step = run.nextStep(step, ctx.simulator);
      const average = { ...ctx.commands };
      for (const run of this.active.values()) run.prepareDrives(average, ctx.commands, step);
      ctx.simulator.read(ctx.board, average, step);
      for (const [id, run] of this.active) {
        run.advance(ctx, step);
        this.collect(id, run);
      }
      remaining -= step;
      if (remaining <= epsilon) break;
    }
  }
  togglePause(id: string, ctx: Context) { this.active.get(id)?.pause(ctx); }
  cancel(ctx: Context, id?: string) {
    for (const [key, run] of this.active) {
      if (id !== undefined && key !== id) continue;
      run.finish(ctx, 'stopped');
      this.collect(key, run);
    }
  }
  clearHistory() { this.previous.clear(); }
}
