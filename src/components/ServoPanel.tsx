import { useMemo } from 'react';
import { View } from 'react-native';
import { Expand, RotateCcw } from 'lucide-react-native';
import type { Servos } from '../model';
import { isServo, type Device } from '../devices';
import type { State } from '../controller';
import { IconButton, ui } from '../ui';
import { Header, type PanelProps } from './Panel';
import { RegulatorGrid, type Control } from './RegulatorGrid';

export function ServoPanel({ module: group, width, height, edit, scale, devices, state, locked, set, expand }: PanelProps<Servos> & {
  expand?: (id: string) => void; height: number; devices: Device[]; scale: number; state: State; locked: boolean; set: (id: string, value: number) => void;
}) {
  const sources = useMemo(() => {
    const byId = new Map(devices.filter(isServo).map(d => [d.id, d]));
    return group.deviceIds.map(id => byId.get(id)).filter(d => d !== undefined);
  }, [devices, group.deviceIds]);
  const manual = sources.filter(d => !state.owners.has(d.id));
  const vertical = useMemo(() => new Set(group.verticalIds), [group.verticalIds]);
  const controls: Control[] = sources.map(d => {
    const angle = edit ? d.home : state.data.servos?.[d.port] ?? d.home;
    const reserved = state.owners.has(d.id);
    return {
      kind: 'servo', name: d.name, port: d.port, vertical: vertical.has(d.id),
      min: d.min, limit: d.max, step: 5, speed: d.speed, scale, angle,
      value: edit ? d.home : state.data.servoTargets?.[d.port] ?? angle,
      reserved, disabled: locked || !!edit || reserved, set: value => set(d.id, value),
    };
  });
  return <View style={ui.grow}>
    <Header edit={edit} module={group} width={width}>
      <IconButton label={'Исходное положение · ' + group.title} icon={RotateCcw} size={18} disabled={locked || !manual.length}
        onPress={() => manual.forEach(d => set(d.id, d.home))} />
      {expand && <IconButton label={'Развернуть регуляторы · ' + group.title} icon={Expand} size={17} onPress={() => expand(group.id)} />}
    </Header>
    <RegulatorGrid module={group} width={width} height={height} edit={edit} controls={controls} />
  </View>;
}
