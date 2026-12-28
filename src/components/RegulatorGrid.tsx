import { Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Blocks, Minus, Plus } from 'lucide-react-native';
import { clamp, format, type DriveKind, type Motors, type Servos } from '../model';
import { motorCounts, motorGrid, motorPadding } from '../motorLayout';
import { c, fonts, IconButton, portTag, ui } from '../ui';
import type { PanelProps } from './Panel';
import { Slider } from './Slider';

export type Control = {
  name: string; port: string; vertical?: boolean;
  min: number; limit: number; value: number; step: number; scale: number;
  disabled: boolean; reserved: boolean; set: (value: number) => void;
} & ({ kind: DriveKind } | { kind: 'servo'; angle: number; speed: number });

function Dial({ fraction }: { fraction: number }) {
  const rad = (1 - clamp(fraction, 0, 1)) * Math.PI;
  return <Svg width={37} height={25} viewBox="0 0 40 26">
    <Path d="M3 21 A17 17 0 0 1 37 21" fill="none" stroke="#424955" strokeWidth={4} strokeLinecap="round" />
    <Line x1={20} y1={21} x2={20 + Math.cos(rad) * 17} y2={21 - Math.sin(rad) * 17} stroke={c.cyan} strokeWidth={3} strokeLinecap="round" />
    <Circle cx={20} cy={21} r={3.5} fill={c.cyan} />
  </Svg>;
}

function ServoReading({ control }: { control: Extract<Control, { kind: 'servo' }> }) {
  const { angle, port, value, min, limit, vertical } = control;
  const moving = Math.abs(value - angle) >= .5;
  const position = <Text accessibilityLabel={'Положение ' + port} style={[ui.num, { color: c.cyan }]}>{format(angle)}°
    {!vertical && moving && <Text style={ui.small}> → {format(value)}°</Text>}
  </Text>;
  if (!vertical) return position;
  return <View style={ui.center}>
    <Dial fraction={(angle - min) / (limit - min)} />
    {position}
    <View style={{ minHeight: 17 }}>
      {moving && <Text numberOfLines={1} accessibilityLabel={'Цель ' + port} style={[ui.micro, { color: c.accent }]}>→ {format(value)}°</Text>}
    </View>
  </View>;
}

function Regulator({ control, width }: { control: Control; width: number }) {
  const { port, name, vertical, value, min, limit, step, scale, reserved, disabled, set } = control;
  const dc = control.kind === 'dc';
  const servo = control.kind === 'servo';
  const speed = servo ? (reserved ? 'Программа' : format(control.speed) + ' °/с') : undefined;
  const testID = (servo ? 'servo-control-' : 'motor-control-') + port;
  const compact = vertical && (width < 142 || (width < 225 && port.length > 6));
  const portWidth = (width - (vertical ? 14 : 0)) * (compact ? .75 : .36) - 12;
  const narrow = vertical && width < 125;
  const largeRpm = control.kind === 'bldc' && limit >= 10000;
  const badge = <View style={[ui.center, { backgroundColor: c.control, borderRadius: 6, height: 23, minWidth: 35,
    maxWidth: compact ? '75%' : '36%', paddingHorizontal: 6 }]}>
    <Text numberOfLines={1} accessibilityLabel={port} style={[ui.micro, { color: '#C0C7D3' }]}>{portTag(port, portWidth)}</Text>
  </View>;
  const auto = reserved && <Blocks color={c.accent} size={16} accessibilityLabel="Управляет программа" />;
  const label = <Text numberOfLines={1} style={[ui.label, compact ? { maxWidth: '100%' } : { flexShrink: 1 },
    { fontFamily: fonts.medium, color: '#DEE2EA' }]}>{name}</Text>;
  const reading = control.kind === 'servo' ? <ServoReading control={control} /> : <Text numberOfLines={1} style={[ui.num, { color: value ? c.accent : c.text },
    vertical && { fontSize: narrow ? 15 : compact ? 17 : 19 },
    vertical && largeRpm && { fontSize: narrow ? 12 : width < 155 ? 14 : 17 }]}>
    {format(value)}{(!vertical || dc) && <Text style={ui.small}> {dc ? '%' : 'об/мин'}</Text>}
  </Text>;
  const button = (plus: boolean) => <IconButton icon={plus ? Plus : Minus} size={19} color={c.text} filled
    style={vertical ? { width: narrow ? 39 : 44, height: 38 } : { width: 40, height: 40, borderRadius: 11 }}
    label={(plus ? 'Увеличить ' : 'Уменьшить ') + (servo ? 'угол ' : '') + port} onPress={() => set(value + (plus ? step : -step))}
    disabled={disabled || (plus ? value >= limit : value <= min)} />;
  const slider = <Slider vertical={vertical} scale={scale} snapToZero={!servo} label={(servo ? 'Угол ' : 'Скорость ') + port} unit={servo ? '°' : dc ? '%' : 'об/мин'}
    min={min} limit={limit} value={value} step={step} disabled={disabled} set={set} />;

  if (!vertical) return <View testID={testID} style={[ui.grow, { justifyContent: 'center', gap: 7 }]}>
    {control.kind === 'servo' ? <View style={ui.row}>
      <Dial fraction={(control.angle - min) / (limit - min)} />
      <View style={[ui.grow, { gap: 2 }]}>
        <Text style={ui.label} numberOfLines={1}>{name}</Text>
        <View style={[ui.row, { gap: 3 }]}>
          <Text style={[ui.micro, { flexShrink: 1 }]} numberOfLines={1} accessibilityLabel={port}>{portTag(port, width - (reserved ? 208 : 198))}</Text>
          <Text style={[ui.micro, { flexShrink: 0 }]} numberOfLines={1}>· {speed}</Text>
        </View>
      </View>
      {auto}{reading}
    </View> : <View style={ui.row}>{badge}{auto}<View style={ui.grow}>{label}</View>{reading}</View>}
    <View style={[ui.row, { gap: 8 }]}>{button(false)}{slider}{button(true)}</View>
  </View>;

  return <View testID={testID} style={[ui.grow, { paddingHorizontal: narrow ? 3 : 7, gap: compact ? 5 : 10, paddingVertical: 4 }]}>
    {compact ? <View style={[ui.center, { gap: 1 }]}>
      <View style={[ui.row, { width: '100%', justifyContent: 'center' }]}>{badge}{auto}</View>{label}
    </View> : <View style={[ui.row, { justifyContent: 'center' }]}>{badge}{auto}{label}</View>}
    {!!speed && <Text style={[ui.micro, { textAlign: 'center' }]} numberOfLines={1}>{speed}</Text>}
    <View style={[ui.grow, { flexDirection: 'row', width: '100%', maxWidth: 182, alignSelf: 'center' }]}>
      {slider}
      <View style={{ width: '55%', alignItems: 'center', justifyContent: 'space-between' }}>
        {button(true)}
        <View style={ui.center}>
          {reading}
          {control.kind === 'bldc' && <Text style={ui.micro}>об/мин</Text>}
        </View>
        {button(false)}
      </View>
    </View>
  </View>;
}

function Rows({ controls, width }: { controls: Control[]; width: number }) {
  return <View style={ui.grow}>
    {controls.map((control, i) => <View key={control.port} style={[ui.grow, { borderColor: c.line, borderTopWidth: i ? 1 : 0 }]}>
      <Regulator control={control} width={width} />
    </View>)}
  </View>;
}

export function RegulatorGrid({ module: group, width, height, controls, edit }: PanelProps<Motors | Servos> & {
  height: number; controls: Control[];
}) {
  const columns = controls.filter(d => d.vertical);
  const rows = controls.filter(d => !d.vertical);
  const grid = columns.length ? motorGrid(motorCounts(group), width, height) : null;
  const padding = group.kind === 'servo' ? 15 : width < 365 ? 14 : 19;
  const rowWidth = width - 2 - 2 * (grid ? motorPadding : padding) - (grid?.side ? grid.verticalWidth + grid.divider : 0);
  return !grid ? <View style={[ui.grow, { paddingHorizontal: padding,
      paddingBottom: group.kind === 'servo' ? 8 : 6 }]} pointerEvents={edit ? 'none' : 'auto'}>
      <Rows controls={rows} width={rowWidth} />
    </View> : <View testID={'regulators-' + group.id} pointerEvents={edit ? 'none' : 'auto'}
      style={[ui.grow, { flexDirection: grid.side ? 'row' : 'column', paddingHorizontal: motorPadding, paddingBottom: 9, gap: (grid.divider - 1) / 2 }]}>
      <View style={rows.length ? grid.side ? { width: grid.verticalWidth } : { height: grid.verticalHeight } : ui.grow}>
        {Array.from({ length: grid.rows }, (_, row) => {
          const first = Math.ceil(row * columns.length / grid.rows);
          const items = columns.slice(first, Math.ceil((row + 1) * columns.length / grid.rows));
          return <View key={row} style={[ui.grow, { flexDirection: 'row', borderColor: c.line, borderTopWidth: row ? 1 : 0 }]}>
            {items.map((control, i) => <View key={control.port} style={[ui.grow, { borderColor: c.line, borderLeftWidth: i ? 1 : 0 }]}>
              <Regulator control={control} width={grid.verticalWidth / items.length} />
            </View>)}
          </View>;
        })}
      </View>
      {!!rows.length && <>
        <View style={{ backgroundColor: c.line, ...(grid.side ? { width: 1 } : { height: 1 }) }} />
        <Rows controls={rows} width={rowWidth} />
      </>}
    </View>;
}
