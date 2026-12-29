import { z } from 'zod';
import { defaultChassis, dimensionsRange, outlines, positions } from './chassis';
import { boardIssue, cellAlliance, cleanMeter, defaultStartCell, motorsPerGroup, validMeterSource, validDevicePort,
  withServoOutputs, type Alliance, type Board } from './model';
import { sectionIssue, singleSection, type Workspace } from './sections';
import { validPlan, type Plan } from './tiling';
import { readConnections, withDevices } from './devices';
import { isButtonId, upgradeButtons } from './buttons';
import { comparisons, maxDepth, type Block } from './program/blocks';

const whole = (min: number, max: number) => z.int().min(min).max(max);
const port = z.string().trim().refine(validDevicePort);
const base = {
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,59}$/),
  title: z.string().trim().min(1).max(40),
  span: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(12)]),
  size: z.enum(['compact', 'normal', 'large']),
};
const binding = { deviceId: base.id.optional() };
const wheelSchema = z.object({
  ...binding, channel: port,
  inverted: z.boolean(), diameter: z.number().min(1).max(2500), ticks: z.number().min(1).max(10000000),
}).nullable();
const dimension = z.number().min(dimensionsRange.min).max(dimensionsRange.max);
const chassisSchema = z.object({
  shape: z.enum(outlines), width: dimension, length: dimension, cells: z.array(z.enum(positions)).max(7),
});
const start = z.object({ cell: z.string().regex(/^[A-F][1-6]$/), heading: whole(0, 359) });
// Previous panels stored a list for each alliance. Retain the selected cell and its heading.
const legacyStarts = z.object({
  points: z.array(start).min(1).max(36),
  selected: whole(0, 35),
}).refine(s => s.selected < s.points.length && new Set(s.points.map(p => p.cell)).size === s.points.length)
  .transform(s => s.points[s.selected]!);
// Older versions allowed grey cells and a manually selected, mismatched alliance.
const allianceStart = (alliance: Alliance) => z.union([start, legacyStarts]).transform(point =>
  cellAlliance(point.cell) === alliance ? point : { ...point, cell: defaultStartCell[alliance] });
const field = z.object({
  ...base, kind: z.literal('field'), alliance: z.enum(['red', 'blue']),
  starts: z.object({ blue: allianceStart('blue'), red: allianceStart('red') }),
  odometry: z.object({
    left: wheelSchema, right: wheelSchema, side: wheelSchema, tile: z.number().min(1).max(20000),
    chassis: chassisSchema.default(defaultChassis),
    leftFront: wheelSchema.default(null), rightFront: wheelSchema.default(null),
    leftRear: wheelSchema.default(null), rightRear: wheelSchema.default(null),
    track: z.number().min(1).max(20000), offset: z.number().min(-10000).max(10000), enabled: z.boolean(), trail: z.boolean(),
  }),
  interactive: z.boolean(), view: z.enum(['iso', 'plan']).optional().transform(() => 'plan' as const), showTower: z.boolean(), coordinates: z.boolean(),
});
const motors = (kind: 'dc' | 'bldc') => z.object({
  ...base, kind: z.literal(kind), linked: z.boolean(), showLinkButton: z.boolean().optional(),
  motors: z.array(z.object({
    ...binding, port, name: z.string().trim().min(1).max(26), vertical: z.boolean().optional(),
    limit: whole(1, kind === 'dc' ? 100 : 200000), reverse: z.boolean(), encoder: z.union([z.literal(''), port]),
  })).min(1).max(motorsPerGroup),
});
const sensors = z.object({
  ...base, kind: z.literal('sensors'),
  meters: z.array(z.object({
    ...binding, source: z.string().trim().refine(validMeterSource), name: z.string().trim().min(1).max(32), unit: z.string().max(10),
    precision: whole(0, 4), view: z.enum(['line', 'bar', 'number']),
    min: z.number().min(-1e8).max(1e8), max: z.number().min(-1e8).max(1e8),
  })).min(1),
});
const video = { source: z.enum(['sample', 'device', 'url']), facing: z.enum(['front', 'back']),
  url: z.string().max(1024), refresh: whole(100, 60000) };
const camera = z.object({ ...base, ...binding, ...video, kind: z.literal('camera'), mirror: z.boolean(), crosshair: z.boolean() });
const info = z.object({
  ...base, ...binding, kind: z.literal('cameraInfo'), cameraId: base.id.nullish(),
  properties: z.array(z.enum(['source', 'state', 'resolution', 'fps', 'delay'])).min(1).max(5)
    .refine(ids => new Set(ids).size === ids.length),
});
const servo = z.object({ ...base, kind: z.literal('servo'), deviceIds: z.array(base.id).min(1), verticalIds: z.array(base.id).optional() });
const step = { id: base.id };
const target = { ...step, deviceId: base.id.nullable() };
const comparison = { ...target, operator: z.enum(comparisons), value: z.number().min(-1e9).max(1e9) };
const seconds = z.number().min(0).max(3600);
const duration = { seconds, ramp: seconds };
const block: z.ZodType<Block> = z.lazy(() => z.discriminatedUnion('op', [
  z.object({ ...target, op: z.literal('dc'), value: whole(-100, 100), ...duration }),
  z.object({ ...target, op: z.literal('bldc'), value: whole(0, 200000), ...duration }),
  z.object({ ...target, op: z.literal('servo'), angle: whole(0, 360), speed: whole(1, 3600), wait: z.boolean() }),
  z.object({ ...target, op: z.literal('stop') }),
  z.object({ ...step, op: z.literal('wait'), seconds: seconds.min(.1) }),
  z.object({ ...step, op: z.literal('repeat'), count: whole(1, 9999), body: z.array(block) }),
  z.object({ ...step, op: z.literal('parallel'), branches: z.array(z.array(block).min(1)).min(2) }),
  z.object({ ...comparison, op: z.literal('if'), body: z.array(block), otherwise: z.array(block) }),
  z.object({ ...comparison, op: z.literal('until'), timeout: seconds.min(.1) }),
]));
// Bound recursion before Zod descends into a user-supplied tree.
function validTree(value: unknown) {
  const seen = new Set<string>();
  const visit = (list: unknown, depth: number): boolean => Array.isArray(list) && list.every(item => {
    if (depth > maxDepth || !item || typeof item.id !== 'string' || seen.has(item.id)) return false;
    seen.add(item.id);
    if (item.op === 'parallel') {
      return Array.isArray(item.branches) && item.branches.every((branch: unknown) => visit(branch, depth + 1));
    }
    if (item.op === 'if' && !visit(item.otherwise, depth + 1)) return false;
    return (item.op !== 'repeat' && item.op !== 'if') || visit(item.body, depth + 1);
  });
  return visit(value, 0);
}
// A block ID belongs to one script. Copies and sibling scripts may reuse it.
const script = z.object({ id: base.id, title: base.title, blocks: z.custom<unknown[]>(validTree).pipe(z.array(block).min(1)) });
const program = z.object({ ...base, kind: z.literal('program'), programs: z.array(script).min(1) });
const buttons = z.object({
  ...base, kind: z.literal('buttons'),
  buttons: z.array(z.object({ id: z.string().refine(isButtonId), title: base.title })).min(1),
  archivedPrograms: z.array(script).optional(),
});
const moduleSchema = z.discriminatedUnion('kind', [field, motors('dc'), motors('bldc'), sensors, camera, info, servo, buttons, program]);
const schema = z.array(z.preprocess(value => {
  // The original functional module held a single script directly on the card.
  if (value && typeof value === 'object' && 'kind' in value && value.kind === 'program' &&
      'title' in value && 'blocks' in value && !('programs' in value)) {
    return { ...value, programs: [{ id: 'p1', title: value.title, blocks: value.blocks }] };
  }
  return value;
}, moduleSchema));

export function readBoard(value: unknown): Board {
  const validated = schema.safeParse(value);
  if (!validated.success) throw new Error('Проверьте параметры модуля в файле. ' + validated.error.issues[0]?.path.join(' → '));
  const issue = boardIssue(validated.data);
  if (issue) throw new Error(issue);
  return validated.data.map(m => {
    if (m.kind === 'servo' && m.verticalIds?.length === 0) return withServoOutputs(m, m.deviceIds);
    // The drive may have been assigned its port after the meter was configured.
    if (m.kind === 'sensors') return { ...m, meters: m.meters.map(d => cleanMeter(d, validated.data)) };
    return m;
  });
}

const arrangement = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('grid') }),
  z.object({ mode: z.literal('focus'), primary: z.int().nonnegative() }),
  z.object({ mode: z.literal('manual'), root: z.custom<Plan>(value => validPlan(value)), spacing: z.number().positive().optional() }),
]);
const sectionSchema = z.object({
  id: base.id,
  title: z.string().trim().min(1).max(32),
  layouts: z.object({ landscape: arrangement.optional(), portrait: arrangement.optional() }).optional(),
  cards: z.array(z.object({ id: base.id, span: base.span, size: base.size })),
});
const device = { id: base.id, name: z.string().trim().min(1).max(32), port };
const drive = (kind: 'dc' | 'bldc') => z.object({
  ...device, name: device.name.max(26), kind: z.literal(kind), limit: whole(1, kind === 'dc' ? 100 : 200000), reverse: z.boolean(),
});
const devices = z.array(z.discriminatedUnion('kind', [
  drive('dc'), drive('bldc'),
  z.object({ ...device, kind: z.literal('servo'), min: whole(0, 359), max: whole(1, 360), home: whole(0, 360), speed: whole(1, 3600) }),
  z.object({ ...device, kind: z.literal('sensor'), unit: z.string().max(10) }),
  z.object({ ...device, kind: z.literal('encoder'), motorId: base.id.optional() }),
  z.object({ ...device, kind: z.literal('camera'), ...video }),
]));
const workspaceSchema = z.object({
  version: z.literal(2),
  devices: devices.optional(),
  modules: z.array(z.unknown()),
  sections: z.array(sectionSchema).min(1),
  active: base.id,
});
export function readWorkspace(value: unknown): Workspace {
  // Early Windows versions kept a bare module array locally and a v1 object in exported files.
  if (Array.isArray(value)) return singleSection(readBoard(value));
  if (value && typeof value === 'object' && 'version' in value && value.version === 1 && 'modules' in value) {
    return singleSection(readBoard(value.modules));
  }
  const parsed = workspaceSchema.safeParse(value);
  if (!parsed.success) throw new Error('Проверьте версию файла, разделы, устройства и список модулей.');
  const raw = { ...parsed.data, modules: readBoard(parsed.data.modules) };
  const panel = raw.devices ? readConnections(raw, raw.devices) : raw;
  const error = sectionIssue(panel) ?? boardIssue(panel.modules);
  if (error) throw new Error(error);
  return panel;
}
export function readStation(value: unknown): Workspace {
  return withDevices(typeof value === 'string' ? readProfile(value) : readWorkspace(value));
}
// The low-level readers preserve older files. Only button modules reach the live station.
export function openStation(value: unknown): Workspace {
  return upgradeButtons(readStation(value));
}
export function readProfile(text: string): Workspace {
  let config;
  try { config = JSON.parse(text.trim()); } catch { throw new Error('Не удалось прочитать JSON. Вставьте содержимое файла panel.json целиком.'); }
  return readWorkspace(config);
}
export function exportProfile(panel: Workspace) {
  return JSON.stringify(readWorkspace(panel), null, 2);
}
