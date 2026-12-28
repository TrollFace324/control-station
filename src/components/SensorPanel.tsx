import { memo, useId, useState } from 'react';
import { Platform, Pressable, Text, View, useWindowDimensions, type ViewProps } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { Activity, BatteryMedium, Gauge, LineChart, Pause, Play, Ruler, Thermometer, Zap } from 'lucide-react-native';
import { clamp, format, meterPort, simulatorPorts, type Meter, type Sensors, type Values } from '../model';
import { historyFor, type History } from '../simulation';
import { Action, Button, c, Dialog, fonts, IconButton, portTag, ui } from '../ui';
import { Header, type PanelProps } from './Panel';

const plotWidth = 490;
const inset = 6;
export const Trace = memo(function Trace({ data, color, big, marker }: { data: number[]; color: string; big?: boolean; marker?: number }) {
  const name = 'line' + useId().replace(/[^a-z0-9]/gi, '');
  if (data.length < 2) return <View style={{ width: '100%', height: 1, backgroundColor: c.line }} />;
  const bottom = Math.min(...data);
  const range = Math.max(0.00001, Math.max(...data) - bottom);
  const w = big ? plotWidth : 110;
  const h = big ? 110 : 35;
  const left = big ? inset : 0;
  const step = (w - left * 2) / (data.length - 1);
  const y = (v: number) => range === 0.00001 ? h / 2 : h - (big ? inset : 4) - ((v - bottom) / range * (h - (big ? inset * 2 : 8)));
  let d = 'M' + left + ' ' + y(data[0]!);
  for (let i = 1; i < data.length; i++) {
    const mid = left + (i - 0.5) * step;
    d += ' C' + mid + ' ' + y(data[i - 1]!) + ' ' + mid + ' ' + y(data[i]!) + ' ' + (left + i * step) + ' ' + y(data[i]!);
  }
  return <Svg width="100%" height="100%" viewBox={'0 0 ' + w + ' ' + h} preserveAspectRatio="none">
    <Defs><LinearGradient id={name} x1={0} x2={0} y1="0%" y2="100%">
      <Stop offset="0" stopColor={color} stopOpacity={0.28} /><Stop offset="1" stopColor={color} stopOpacity={0} />
    </LinearGradient></Defs>
    {big && [6, h / 2, h - 6].map(n => <Line key={n} x1={0} x2={w} y1={n} y2={n} stroke="#36404B" strokeDasharray="4 5" />)}
    <Path d={d + ' L' + (w - left) + ' ' + h + ' L' + left + ' ' + h + ' Z'} fill={'url(#' + name + ')'} />
    <Path d={d} fill="none" stroke={color} strokeWidth={big ? 2.2 : 2} strokeLinecap="round" />
    {big && marker !== undefined && marker >= 0 && <>
      {marker < data.length - 1 && <Line x1={left + marker * step} x2={left + marker * step} y1={0} y2={h} stroke={color} />}
      <Circle cx={left + marker * step} cy={y(data[marker]!)} r={4.5} stroke="#13161B" strokeWidth={2} fill={color} />
    </>}
  </Svg>;
});
function sensorLook(key: string) {
  switch (simulatorPorts.get(key) ?? key) {
    case 'battery': return { Icon: BatteryMedium, color: c.green };
    case 'temperature': return { Icon: Thermometer, color: '#FBAC65' };
    case 'distance': return { Icon: Ruler, color: c.blue };
    case 'current': return { Icon: Zap, color: '#F6D778' };
    case 'speed': return { Icon: Gauge, color: c.cyan };
    default: return { Icon: Activity, color: c.purple };
  }
}
function RowMeter({ v, meter: m, color }: { v: number; meter: Meter; color: string }) {
  return <View style={{ width: '100%', height: 6, backgroundColor: c.control, borderRadius: 4 }}>
    {Number.isFinite(v) && <View style={{ height: 6, backgroundColor: color, borderRadius: 4,
      width: (100 * clamp((v - m.min) / (m.max - m.min), 0, 1)) + '%' as '0%' }} />}
  </View>;
}
function HistoryPlot({ data, color, name, offset, select }: {
  data: number[]; color: string; name: string; offset: number; select: (offset: number) => void;
}) {
  const [width, measure] = useState(0);
  const last = data.length - 1;
  const marker = last - offset;
  const set = (index: number) => select(last - clamp(index, 0, last));
  const move = (key: string) => {
    if (key === 'ArrowLeft') set(marker - 1);
    else if (key === 'ArrowRight') set(marker + 1);
    else if (key === 'Home') set(0);
    else if (key === 'End') set(last);
    else return false;
    return true;
  };
  const onKeyDown: ViewProps['onKeyDown'] = e => { if (move(e.nativeEvent.key)) e.preventDefault(); };
  return <Pressable onKeyDown={Platform.OS === 'web' ? onKeyDown : undefined} accessibilityRole="adjustable" accessibilityLabel={'Отсчёт · ' + name}
    accessibilityValue={{ min: 1, max: data.length, now: Math.max(1, marker + 1) }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={e => set(marker + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
    onLayout={e => measure(e.nativeEvent.layout.width)}
    onPress={e => {
      // RN Web emits a click here, without the touch-only locationX.
      const bounds = Platform.OS === 'web' ? (e.currentTarget as unknown as HTMLElement).getBoundingClientRect() : undefined;
      const x = bounds ? e.nativeEvent.pageX - bounds.left : e.nativeEvent.locationX;
      const length = bounds?.width ?? width;
      if (length && Number.isFinite(x)) set(Math.round((plotWidth * x / length - inset) / (plotWidth - 2 * inset) * last));
    }}
    style={[{ height: 100 }, Platform.OS === 'web' && { ...{ cursor: 'crosshair' } }]}>
    <View pointerEvents="none" style={ui.grow}><Trace data={data} color={color} big marker={marker} /></View>
  </Pressable>;
}

function Charts({ group, detail, history, values, stop, close }: {
  group: Sensors; detail: number; history: History; values: Values; stop?: () => void; close: () => void;
}) {
  const narrow = useWindowDimensions().width < 490;
  // A snapshot freezes only the displayed samples. The robot, programs and
  // remaining panel keep receiving live values while the graph is inspected.
  const [snapshot, freeze] = useState<{ history: History; offset: number }>();
  const select = (offset: number) => freeze(prev => ({ history: prev?.history ?? history, offset }));
  const toggle = () => snapshot ? freeze(undefined) : select(0);
  const toggleLabel = snapshot ? 'Возобновить графики' : 'Зафиксировать графики';
  const ToggleIcon = snapshot ? Play : Pause;
  return <Dialog compactBody title={detail === -1 ? group.title : group.meters[detail]?.name ?? group.title} onClose={close}
    header={narrow ? <IconButton label={toggleLabel} icon={ToggleIcon} onPress={toggle} selected={!!snapshot} filled /> :
      <Button title={snapshot ? 'Обновлять' : 'Пауза'} label={toggleLabel} icon={ToggleIcon} onPress={toggle} small tone={snapshot ? 'accent' : 'light'} />}
    footer={stop && <Button title="СТОП" tone="danger" onPress={() => { stop(); close(); }} />}>
    <Text style={[ui.small, snapshot && { color: c.accent }]}>{snapshot
      ? 'Графики на паузе. Показания на пульте продолжают обновляться.'
      : 'Коснитесь графика, чтобы посмотреть значение в этой точке.'}</Text>
    {group.meters.map((m, i) => {
      if (detail !== -1 && detail !== i) return null;
      const series = historyFor(snapshot?.history ?? history, m.source);
      const offset = snapshot?.offset ?? 0;
      const index = series.length - 1 - offset;
      const reading = series[index] ?? (snapshot ? NaN : values[m.source]);
      const { Icon, color } = sensorLook(m.source);
      return <View key={i} style={[ui.inset, { gap: 9, padding: 13 }]}>
        <View style={[ui.row, ui.wrap]}>
          <Icon color={color} size={19} />
          <View style={[ui.grow, { minWidth: 105 }]}>
            <Text style={ui.label} numberOfLines={2}>{m.name}</Text>
            <Text style={ui.micro} numberOfLines={1} accessibilityLabel={meterPort(m.source)}>{portTag(meterPort(m.source), narrow ? 107 : 265)}</Text>
          </View>
          <Text style={[ui.num, { color, maxWidth: '100%' }]}>{format(reading!, m.precision)} {m.unit}</Text>
        </View>
        {series.length > 1 ? <>
          <HistoryPlot data={series} name={m.name} color={color} offset={offset} select={select} />
          <View style={[ui.split, ui.wrap, { gap: 5 }]}>
            <Text style={ui.small}>Мин. {format(Math.min(...series), m.precision)}</Text>
            <Text style={ui.small}>Макс. {format(Math.max(...series), m.precision)}</Text>
            <Text style={[ui.small, snapshot && { color }]}>{snapshot
              ? index < 0 ? 'Нет отсчёта' : (index + 1) + ' из ' + series.length
              : series.length + ' отсчётов'}</Text>
          </View>
        </> : <Text style={ui.small}>Ожидание данных · {meterPort(m.source)}</Text>}
      </View>;
    })}
  </Dialog>;
}

export function SensorPanel({ module: group, width, height, edit, values, history, onDetail, stop }: PanelProps<Sensors> & {
  height: number; values: Values; history: History; onDetail: () => void; stop?: () => void;
}) {
  const [detail, setDetail] = useState<number | null>(null);
  const open = (i: number) => { onDetail(); setDetail(i); };
  const small = width < 365;
  const meters = group.meters;
  return <View style={ui.grow}>
    <Header edit={edit} width={width} module={group}>
      <IconButton icon={LineChart} size={19} onPress={() => open(-1)} label="Графики датчиков" />
    </Header>
    <View style={[ui.grow, { paddingHorizontal: small ? 14 : 19, paddingBottom: 8 }]} pointerEvents={edit ? 'none' : 'auto'}>
      {meters.map((m, i) => {
        const { Icon, color } = sensorLook(m.source);
        const v = values[m.source]!;
        const amount = format(v, m.precision);
        const long = amount.length + m.unit.length > (small ? 8 : 10);
        const showPort = (height - 65) / meters.length >= 58 && !long && width >= 340 && m.name.length < width / 28;
        return <Action key={i} label={'Показания · ' + m.name} onPress={() => open(i)}
          style={[ui.row, { gap: small ? 7 : 10, flex: 1, borderTopWidth: i > 0 ? 1 : 0, borderColor: c.line }]}>
          <View style={[ui.center, { width: small ? 30 : 35, height: small ? 30 : 35, borderRadius: 10, backgroundColor: color + '1B' }]}>
            <Icon size={small ? 17 : 19} color={color} strokeWidth={2} />
          </View>
          <View style={[ui.grow, { gap: 1 }]}>
            <Text style={[ui.label, { fontFamily: fonts.medium, fontSize: small ? 13 : 14, color: '#E1E5ED' }]} numberOfLines={showPort ? 1 : 2}>{m.name}</Text>
            {showPort && <Text style={ui.micro} numberOfLines={1} accessibilityLabel={meterPort(m.source)}>{portTag(meterPort(m.source), width * .23)}</Text>}
          </View>
          {m.view !== 'number' && (!long || width >= 500) && <View style={{ width: small ? '20%' : '26%', height: 32, justifyContent: 'center' }}>
            {m.view === 'line' ? <Trace data={historyFor(history, m.source)} color={color} /> : <RowMeter v={v} color={color} meter={m} />}
          </View>}
          <Text style={[ui.num, { fontSize: long ? 14 : small ? 16 : 18, textAlign: 'right', minWidth: small ? 63 : 76, maxWidth: long ? '57%' : '40%' }]} numberOfLines={long ? 2 : 1} adjustsFontSizeToFit>
            {amount}<Text style={ui.small}> {m.unit}</Text>
          </Text>
        </Action>;
      })}
    </View>
    {detail != null && !edit && <Charts group={group} detail={detail} history={history} values={values} stop={stop} close={() => setDetail(null)} />}
  </View>;
}
