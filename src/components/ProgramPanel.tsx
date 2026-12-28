import { memo, useMemo } from 'react';
import { Text, View } from 'react-native';
import { Expand, Pause, Pencil, Play, Square } from 'lucide-react-native';
import type { Controller, State } from '../controller';
import type { Device } from '../devices';
import type { Program } from '../model';
import { programGrid } from '../planning';
import { programIssue, targets } from '../program/blocks';
import { programPorts } from '../program/display';
import { programKey, type Progress } from '../program/runtime';
import { Action, c, IconButton, ui } from '../ui';
import { Header, type EditActions, type PanelProps } from './Panel';
import { ProgramMonitor } from './program/ProgramMonitor';

type Props = PanelProps<Program> & {
  full?: boolean; expand: (id: string) => void; height: number; devices: Device[]; controller: Controller;
  runs: State['programs']; owners: State['owners']; locked: boolean;
};

export const ProgramPanel = memo(function ProgramPanel({ module: m, width, height, edit, devices, controller, runs, owners, locked, full, expand }: Props) {
  const sources = useMemo(() => new Map(devices.map(d => [d.id, d])), [devices]);
  const scripts = useMemo(() => m.programs.map(script => ({
    id: script.id, title: script.title, key: programKey(m.id, script.id), drives: [...targets(script.blocks)],
    ports: programPorts(script.blocks, sources), warning: programIssue(script.blocks, devices)?.message,
  })), [m.id, m.programs, sources, devices]);

  const columns = full ? Math.max(1, Math.min(scripts.length, Math.floor(width / 480)))
    : programGrid(scripts.length, width, height).columns;
  const wide = width / columns >= 440;
  const stacked = full && width < 360;
  const rows = Math.ceil(scripts.length / columns);
  const roomy = full || (height - 65) / rows >= 89;
  function item({ key, id, title, drives, ports, warning }: typeof scripts[number]) {
    const run = edit ? undefined : runs.get(key);
    const occupied = !edit && drives.find(d => owners.has(d) && owners.get(d) !== key);
    const busy = occupied ? sources.get(occupied)?.port : undefined;
    return <ProgramRow key={id} identity={key} moduleId={m.id} id={id} title={title} controller={controller}
      edit={edit} run={run} ports={ports} warning={warning} busy={busy} locked={locked}
      wide={wide} stacked={stacked} roomy={roomy} full={full} />;
  }

  const body = <View style={!full && { paddingHorizontal: wide ? 17 : 13, paddingBottom: 8 }}>
    {Array.from({ length: rows }, (_, i) => <View key={i} style={{ flexDirection: 'row', gap: 24,
      borderTopWidth: i ? 1 : 0, borderColor: c.line }}>
      {scripts.slice(i * columns, (i + 1) * columns).map(item)}
      {i === rows - 1 && rows * columns > scripts.length &&
        Array.from({ length: rows * columns - scripts.length }, (_, j) => <View key={'gap:' + j} style={ui.grow} />)}
    </View>)}
  </View>;
  if (full) return body;
  return <View style={ui.grow}>
    <Header edit={edit} width={width} module={m}>
      {!edit && <IconButton label={'Развернуть программы · ' + m.title} icon={Expand} size={17} onPress={() => expand(m.id)} />}
    </Header>
    <View style={[ui.grow, { justifyContent: 'center' }]}>{body}</View>
  </View>;
});

// A new snapshot is published on every simulator tick. Only rows with
// changing progress or availability need to repaint.
const ProgramRow = memo(function ProgramRow({ identity, moduleId, id, title, controller, edit, run, ports, warning, busy,
  locked, wide, stacked, roomy, full }: {
  identity: string; moduleId: string; id: string; title: string; controller: Controller; edit?: EditActions;
  run?: Progress; ports: string; warning?: string; busy?: string; locked: boolean;
  wide: boolean; stacked?: boolean; roomy: boolean; full?: boolean;
}) {
  const paused = run?.status === 'paused';
  const active = paused || run?.status === 'running';
  const disabled = !edit && !active && (locked || !!warning || !!busy);
  const Icon = edit ? Pencil : active && !paused ? Pause : Play;
  const label = edit ? 'Редактировать программу' : paused ? 'Продолжить' : active ? 'Пауза' : 'Запустить';
  const color = edit || disabled ? c.text : active && !paused ? c.green : c.onAccent;
  const backgroundColor = edit || disabled ? c.control : active && !paused ? '#1A3B33' : c.accent;
  function press() {
    if (edit) return edit.configureProgram ? edit.configureProgram(id) : edit.configure();
    if (active) controller.pauseProgram(moduleId, id);
    else controller.runProgram(moduleId, id);
  }
  return <View testID={'program-row-' + identity}
    style={[ui.grow, !stacked && ui.row, { gap: stacked ? 7 : wide ? 18 : 12, paddingVertical: stacked ? 9 : roomy ? 12 : 7 }]}>
    <View style={[ui.row, { width: stacked ? '100%' : wide ? '46%' : '45%', gap: 5 }]}>
      <Action label={label + ' · ' + title} tooltip={label + ' · ' + title} onPress={press} disabled={disabled}
        style={[ui.row, ui.grow, ui.center, { backgroundColor, gap: wide ? 8 : 5, paddingHorizontal: wide ? 10 : 6,
          borderRadius: 10, minHeight: roomy ? 50 : 46, paddingVertical: 5 }]}>
        <View style={{ flexShrink: 0 }}><Icon size={wide ? 17 : 15} color={color} fill={edit ? 'none' : color} /></View>
        <Text style={[ui.label, { minWidth: 0, flexShrink: 1, fontSize: wide ? 14 : 13, lineHeight: 17, color, textAlign: 'center' }]}
          numberOfLines={full ? undefined : 2}>{title}</Text>
      </Action>
      {active && <Action label={'Остановить · ' + title} tooltip={'Остановить · ' + title} onPress={() => controller.stopProgram(moduleId, id)}
        style={[ui.center, { width: wide ? 45 : 40, height: roomy ? 50 : 46, borderRadius: 10, backgroundColor: c.redBg }]}>
        <Square color={c.red} fill={c.red} size={16} />
      </Action>}
    </View>
    <ProgramMonitor id={identity} title={title} run={run} ports={ports} warning={warning} busy={busy} full={full} stacked={stacked} />
  </View>;
});
