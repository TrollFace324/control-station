import { memo } from 'react';
import { Text, View } from 'react-native';
import { Expand, Link2, RotateCcw, Unlink2 } from 'lucide-react-native';
import type { Motors, Values } from '../model';
import { Action, c, IconButton, ui } from '../ui';
import { Header, type PanelProps } from './Panel';
import { RegulatorGrid, type Control } from './RegulatorGrid';

export const MotorPanel = memo(function MotorPanel({ module: group, width, height, edit, values, scale, linked, onLink, onSet, locked, reset, owners, expand }: PanelProps<Motors> & {
  expand?: (id: string) => void; height: number; owners: ReadonlyMap<string, string>;
  values: Values; scale: number; linked: boolean; onLink: () => void; onSet: (index: number, value: number) => void; locked: boolean; reset: () => void;
}) {
  const reserved = group.motors.map(d => !!d.deviceId && owners.has(d.deviceId));
  const allDisabled = locked || !!edit || (linked && reserved.some(Boolean));
  // Capture the original motor index before visually grouping the controls.
  const dc = group.kind === 'dc';
  const controls: Control[] = group.motors.map((motor, i) => ({
    name: motor.name, port: motor.port, vertical: motor.vertical, scale, kind: group.kind,
    reserved: !!reserved[i], disabled: allDisabled || !!reserved[i],
    min: dc ? -motor.limit : 0, limit: motor.limit, step: Math.max(1, Math.round(motor.limit / (dc ? 20 : 60))),
    value: Number.isFinite(values[motor.port]) ? values[motor.port]! : 0,
    set: next => onSet(i, next),
  }));
  const Link = linked ? Link2 : Unlink2;
  const linkLabel = (linked ? 'Разъединить' : 'Связать') + ' · ' + group.title;
  return <View style={ui.grow}>
    <Header module={group} width={width} edit={edit}>
      <View style={[ui.row, { gap: 2 }]}>
        {group.showLinkButton !== false && group.motors.length > 1 && (width >= 370
          ? <Action label={linkLabel} tooltip={linkLabel} selected={linked} onPress={onLink}
            style={[ui.row, { backgroundColor: linked ? c.tint : c.panel2, minHeight: 35, borderRadius: 9, paddingHorizontal: 9, gap: 6 }]}>
            <Link size={16} color={linked ? c.accent : c.muted} />
            <Text style={[ui.micro, linked && { color: c.accent }]}>{linked ? 'Связаны' : 'Связать'}</Text>
          </Action>
          : <IconButton icon={Link} selected={linked} label={linkLabel} onPress={onLink} size={19} />)}
        <IconButton label={'Сбросить · ' + group.title} icon={RotateCcw} size={17} onPress={reset} />
        {expand && <IconButton label={'Развернуть регуляторы · ' + group.title} icon={Expand} size={17} onPress={() => expand(group.id)} />}
      </View>
    </Header>
    <RegulatorGrid module={group} width={width} height={height} edit={edit} controls={controls} />
  </View>;
});
