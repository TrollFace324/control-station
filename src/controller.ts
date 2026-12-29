import { cellAlliance, getField, isField, isMotors, replaceModule, setStartCell, type Board, type Field, type Motors, type Values } from './model';
import { advanceTrack, isTracking, resetTrack, sameTrackingSetup, type Track } from './odometry';
import { addHistory, setMotor, Simulator, type History, type Sample } from './simulation';
import { programKey, ProgramEngine, type Progress } from './program/runtime';
import { buttonPacket, commandFreshnessMs, drivePacket, type Link } from './connections/protocol';
import { robotLinksEnabled } from './features';
import type { Device } from './devices';

export interface State {
  data: Sample;
  history: History;
  tracks: ReadonlyMap<string, Track>;
  track?: Track; // First field for existing single-map controller clients.
  commands: Values;
  programs: ReadonlyMap<string, Progress>;
  owners: ReadonlyMap<string, string>;
  linked: Record<string, boolean>;
  stop: boolean;
  armed: boolean;
  link?: Link;
  fault?: string;
  lastButton?: { id: string; sequence: number; simulated: boolean };
}
const linksFor = (board: Board) => Object.fromEntries(board.filter(isMotors).map(g => [g.id, g.linked]));

function mapTracks(board: Board, resolve: (field: Field) => Track) {
  const tracks = new Map<string, Track>();
  for (const m of board) if (isField(m)) tracks.set(m.id, resolve(m));
  return { tracks, track: tracks.values().next().value };
}

// A single owner of motion state, encoder baselines and transport lifetime.
// Only the layout is persistent. No command, arming state or active connection is restored.
export class Controller {
  private simulator: Simulator;
  private readonly engine = new ProgramEngine();
  private state: State;
  private listeners = new Set<() => void>();
  private lastTick?: number;
  private lastHistory = 0;
  private lastPacket = 0;
  private buttonSequence = 0;
  private editing = false;
  private savingStart = false;
  constructor(private board: Board, private readonly allowRobot = robotLinksEnabled, devices?: Device[]) {
    this.simulator = new Simulator(devices);
    const history = this.simulator.bootstrap(board);
    const data = this.simulator.read(board, {}, 0);
    this.state = { data, history, commands: this.simulator.neutral(this.board), linked: linksFor(board), ...this.engine.snapshot(),
      ...mapTracks(board, field => resetTrack(field, data.encoders)), stop: false, armed: false };
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.state;
  get programActive() { return this.engine.busy; }
  hasMotion() {
    const { armed, commands, data } = this.state;
    return armed || this.engine.busy || Object.values(commands).some(Boolean) ||
      Object.entries(data.servoTargets ?? {}).some(([port, angle]) => data.servos?.[port] !== angle);
  }
  private apply(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
  private read(data: Sample, now: number, patch?: Partial<State>) {
    let { history } = this.state;
    if (now - this.lastHistory >= 190) {
      this.lastHistory = now;
      history = addHistory(history, data);
    }
    const positions = mapTracks(this.board, field => {
      const track = this.state.tracks.get(field.id);
      if (!track) return resetTrack(field, data.encoders);
      return isTracking(field.odometry) ? advanceTrack(track, field.odometry, data.encoders) : track;
    });
    this.apply({ data, history, ...positions, ...patch });
  }
  tick = (now = Date.now()) => {
    const dt = this.lastTick === undefined ? 0 : (now - this.lastTick) / 1000;
    this.lastTick = now;
    const { link, commands, armed } = this.state;
    if (link) {
      if (now - this.lastPacket > 1200 || (armed && dt > 0.6)) {
        this.disconnect('Потеря телеметрии. Проверьте соединение.');
      } else if (armed) {
        try { link.send(drivePacket(this.board, commands, false)); }
        catch { this.disconnect('Контроллер не принимает команды.'); }
      }
      return;
    }
    if (this.editing || this.state.fault) return;
    this.readSimulator(now, dt);
  };
  // A manually supplied sensor or encoder value takes effect at this instant.
  // Evaluate waiting blocks before the next interval can move the robot.
  private readSimulator(now: number, dt = 0) {
    if (!this.engine.busy) return this.read(this.simulator.read(this.board, this.state.commands, dt), now);
    const ctx = this.programContext();
    this.engine.advance(ctx, dt);
    this.read(this.simulator.read(this.board, ctx.commands, 0), now, { commands: ctx.commands, ...this.engine.snapshot() });
  }
  private programContext() {
    return { simulator: this.simulator, commands: { ...this.state.commands }, board: this.board };
  }
  private publish(commands: Values) {
    this.apply({ commands, ...this.engine.snapshot(), data: this.simulator.read(this.board, commands, 0) });
  }
  // True means accepted locally, not acknowledged by a robot. Never replay taps in tick().
  sendButton = (moduleId: string, buttonId: string): boolean => {
    const { link, armed, stop, fault } = this.state;
    if (this.editing || this.savingStart || stop || fault !== undefined) return false;
    const group = this.board.find(item => item.id === moduleId);
    if (group?.kind !== 'buttons' || !group.buttons.some(button => button.id === buttonId)) return false;
    const raw = buttonPacket(buttonId);
    if (!raw) return false;
    if (link) {
      if (!armed || !link.canWrite || Date.now() - this.lastPacket > commandFreshnessMs) return false;
      try { link.send(raw); }
      catch { this.disconnect('Не удалось передать команду кнопки.'); return false; }
      if (this.state.link !== link || !this.state.armed) return false;
    } else if (this.simulator.receiveButton(raw) !== buttonId) return false;
    this.apply({ lastButton: { id: buttonId, sequence: ++this.buttonSequence, simulated: !link } });
    return true;
  };
  private programTarget(moduleId: string, scriptId?: string) {
    const m = this.board.find(item => item.id === moduleId);
    if (m?.kind !== 'program') return;
    // A module-only command is unambiguous only for a single script.
    if (scriptId === undefined && m.programs.length !== 1) return;
    const script = scriptId === undefined ? m.programs[0] : m.programs.find(p => p.id === scriptId);
    return script && { key: programKey(m.id, script.id), script };
  }
  runProgram(moduleId: string, scriptId?: string) {
    if (this.editing || this.state.stop || this.state.link || this.state.fault) return false;
    const target = this.programTarget(moduleId, scriptId);
    if (!target) return false;
    const ctx = this.programContext();
    if (!this.engine.start(target.key, target.script, ctx)) return false;
    this.publish(ctx.commands);
    return true;
  }
  pauseProgram(moduleId: string, scriptId?: string) {
    if (!this.engine.busy || this.editing || this.state.link || this.state.stop || this.state.fault) return;
    const target = this.programTarget(moduleId, scriptId);
    if (!target) return;
    const ctx = this.programContext();
    this.engine.togglePause(target.key, ctx);
    this.publish(ctx.commands);
  }
  stopProgram(moduleId: string, scriptId?: string) {
    if (!this.engine.busy) return;
    const target = this.programTarget(moduleId, scriptId);
    if (!target) return;
    const ctx = this.programContext();
    this.engine.cancel(ctx, target.key);
    this.publish(ctx.commands);
  }
  setServo(id: string, angle: number) {
    const s = this.state;
    if (this.editing || s.stop || s.fault || s.link || s.owners.has(id) || !Number.isFinite(angle)) return;
    const d = this.simulator.devices?.find(item => item.id === id);
    if (d?.kind !== 'servo') return;
    this.simulator.moveServo(d, angle);
    this.publish(s.commands);
  }
  changeMode(editing: boolean, board?: Board, devices?: Device[]) {
    this.halt();
    this.editing = editing;
    if (board) {
      const previous = new Map(this.board.filter(isField).map(f => [f.id, f]));
      this.board = board;
      if (devices) this.simulator.configure(devices);
      // Read newly mounted ports before the first movement. Editing another
      // map or changing the layout must not reset a continuing track.
      const data = this.state.link || this.state.fault ? this.state.data : this.simulator.read(board, {}, 0);
      const positions = mapTracks(board, field => {
        const was = previous.get(field.id);
        const track = this.state.tracks.get(field.id);
        if (!track || !sameTrackingSetup(was, field)) return resetTrack(field, data.encoders);
        return was?.odometry.trail === field.odometry.trail ? track : { ...track, path: [track.pose] };
      });
      this.engine.clearHistory();
      this.apply({ linked: linksFor(board), commands: this.simulator.neutral(board), data, ...positions, ...this.engine.snapshot() });
    }
  }
  set = (group: Motors, i: number, value: number) => {
    const s = this.state;
    if (this.editing || s.stop || (s.link && !s.armed) || s.fault || !Number.isFinite(value)) return;
    const linked = s.linked[group.id] ?? false;
    if (!group.motors[i] || group.motors.some((m, j) => (linked || j === i) && m.deviceId && s.owners.has(m.deviceId))) return;
    this.apply({ commands: setMotor(s.commands, group, i, value, linked) });
  };
  toggleLink(group: Motors) {
    const s = this.state;
    this.apply({ linked: { ...s.linked, [group.id]: !s.linked[group.id] } });
  }
  clear(group: Motors) {
    const ctx = this.programContext();
    for (const m of group.motors) {
      const owner = m.deviceId && this.state.owners.get(m.deviceId);
      if (owner) this.engine.cancel(ctx, owner);
      ctx.commands[m.port] = 0;
    }
    if (this.state.link || this.state.fault) this.apply({ commands: ctx.commands });
    else this.publish(ctx.commands);
  }
  reset = (fieldId?: string) => {
    this.apply(mapTracks(this.board, field => fieldId === undefined || field.id === fieldId
      ? resetTrack(field, this.state.data.encoders) : this.state.tracks.get(field.id)!));
  };
  async confirmStart(cell: string, persist: (modules: Board) => Promise<void>, fieldId?: string) {
    const field = getField(this.board, fieldId);
    if (this.editing || this.savingStart || !field?.interactive || !cellAlliance(cell)) return;
    const modules = replaceModule(this.board, setStartCell(field, cell));
    this.savingStart = true;
    try {
      await persist(modules);
      this.board = modules;
      // Even confirming the same cell starts a new track at the latest encoder readings.
      this.reset(field.id);
      return modules;
    } finally { this.savingStart = false; }
  }
  addCounts = (deltas: Values) => {
    if (this.state.link || this.state.fault || this.editing) return;
    this.simulator.add(deltas);
    this.readSimulator(Date.now());
  };
  get manualSensors() { return this.simulator.overrides; }
  setSensor = (key: string, value: number | null) => {
    if (this.state.link || this.state.fault || this.editing) return;
    this.simulator.setSensor(key, value);
    this.readSimulator(Date.now());
  };
  resetSimulator = () => {
    if (this.state.link || this.state.fault || this.editing) return;
    this.halt();
    this.simulator = new Simulator(this.simulator.devices);
    const history = this.simulator.bootstrap(this.board);
    const data = this.simulator.read(this.board, {}, 0);
    this.engine.clearHistory();
    this.apply({ data, history, ...this.engine.snapshot() });
    this.reset();
  };
  halt = (latch = false) => {
    const { armed, link, stop } = this.state;
    this.engine.cancel(this.programContext());
    this.simulator.hold();
    const commands = this.simulator.neutral(this.board);
    const data = link || this.state.fault ? this.state.data : this.simulator.read(this.board, commands, 0);
    this.apply({ commands, data, ...this.engine.snapshot(), armed: false, stop: stop || latch, lastButton: undefined });
    if (link && armed) {
      try { link.send(drivePacket(this.board, {}, true)); }
      catch { this.disconnect('Команда остановки не доставлена.'); }
    }
  };
  release = () => { if (this.state.stop && !this.state.fault) this.apply({ stop: false, commands: this.simulator.neutral(this.board) }); };
  arm = () => {
    if (this.state.link?.canWrite && !this.state.stop && !this.editing && Date.now() - this.lastPacket <= commandFreshnessMs) {
      this.apply({ armed: true, commands: this.simulator.neutral(this.board) });
    }
  };
  connect(link: Link, first: Sample) {
    if (!this.allowRobot) { link.close(); return; }
    this.disconnect();
    this.lastPacket = Date.now();
    this.apply({ data: first, history: addHistory({}, first), link, armed: false, fault: undefined });
    this.reset();
    link.listen(sample => {
      if (link !== this.state.link) return;
      this.lastPacket = Date.now();
      this.read(sample, this.lastPacket);
    }, msg => { if (link === this.state.link) this.disconnect(msg); });
  }
  disconnect = (fault?: string) => {
    const { link, armed } = this.state;
    this.engine.cancel(this.programContext());
    this.simulator.hold();
    if (link && armed) {
      try { link.send(drivePacket(this.board, {}, true)); } catch { /* robot-side watchdog is mandatory */ }
    }
    const data = fault ? { encoders: {}, sensors: {}, rpm: {} } : this.simulator.read(this.board, {}, 0);
    this.apply({ link: undefined, data, history: {}, commands: this.simulator.neutral(this.board), ...this.engine.snapshot(),
      armed: false, fault, stop: !!fault || this.state.stop, lastButton: undefined });
    link?.close();
    this.reset();
  };
  simulate = () => {
    this.disconnect();
    this.apply({ history: this.simulator.bootstrap(this.board) });
  };
}
