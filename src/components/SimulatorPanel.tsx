import { useState } from 'react';
import { Text, TextInput, View, useWindowDimensions } from 'react-native';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CircleGauge, Map as MapIcon, RadioTower, RotateCcw, RotateCw, Send } from 'lucide-react-native';
import type { Controller, State } from '../controller';
import { isRpmSource, encoders, format, getField, isField, meterPort, type Board, type Values } from '../model';
import { hasPair, installed } from '../chassis';
import { sensorNames } from '../wheels';
import { degrees, isTracking } from '../odometry';
import { motionCounts, revolutionCounts } from '../simulation';
import { Button, c, ChoiceList, Dialog, NumberInput, Segments, Toggle, ui } from '../ui';
import { Arena } from './Arena';
import { isEncoder, meterOutput, type Device } from '../devices';
import { DeviceSearch, matchesSearch } from './DeviceList';

type Tab = 'motion' | 'counts' | 'sensors';
export type SimulatorProps = { controller: Controller; board: Board; state: State; devices?: Device[]; initialFieldId?: string };

function EmptyTab({ tab, title, hint }: { tab: Tab; title: string; hint: string }) {
  const Icon = tab === 'motion' ? MapIcon : tab === 'counts' ? CircleGauge : RadioTower;
  return <View style={[ui.center, { paddingVertical: 20, gap: 8 }]}>
    <Icon color={c.muted} size={26} />
    <Text style={[ui.title, { textAlign: 'center' }]}>{title}</Text>
    <Text style={[ui.small, { textAlign: 'center', maxWidth: 430 }]}>{hint}</Text>
  </View>;
}

// Keep unfinished edits separate from the simulated counts. A press applies
// the whole row set together, including negative values, or none of it.
function CounterInputs({ ports, names, current, edits, change, add }: {
  ports: string[]; names: Map<string, string>; current: Values; edits: Record<string, string>;
  change: (key: string, value: string) => void; add: (values: Values) => void;
}) {
  const [focus, setFocus] = useState('');
  const small = useWindowDimensions().width < 520;
  const rows = ports.map(key => {
    const text = Object.hasOwn(edits, key) ? edits[key]! : '';
    const delta = Number(text);
    const valid = !text.trim() || (/^[-+]?\d+$/.test(text.trim()) && Math.abs(delta) <= 1000000);
    return { key, text, delta, valid, name: names.get(key) };
  });
  const invalid = rows.some(row => !row.valid);
  const amount = { width: small ? 108 : 152 };
  return <>
    <Text style={ui.small}>Введите, сколько импульсов добавить к каждому счётчику. Отрицательные значения уменьшают счётчик.</Text>
    <View style={[ui.inset, { padding: small ? 10 : 14, gap: 8 }]}>
      <View style={ui.row}>
        <Text style={[ui.micro, ui.grow]}>Энкодер</Text>
        {!small && <Text style={[ui.micro, ui.grow]}>Сейчас, имп.</Text>}
        <Text style={[ui.micro, amount]}>Добавить, имп.</Text>
      </View>
      {rows.map(({ key, text, name, valid }) => <View key={key} style={{ gap: 8 }}>
        <View style={ui.separator} />
        <View style={ui.row}>
          <View style={ui.grow}>
            <Text style={[ui.label, name && { color: c.accent }]}>{key}{name ? ' · ' + name : ''}</Text>
            {small && <Text style={ui.small}>{format(current[key]!)} имп.</Text>}
          </View>
          {!small && <Text style={[ui.num, ui.grow, { fontSize: 15 }]}>{format(current[key]!)}</Text>}
          <TextInput value={text} keyboardType="numbers-and-punctuation" keyboardAppearance="dark" selectTextOnFocus
            autoCorrect={false} accessibilityLabel={'Добавить к ' + key} onChangeText={value => change(key, value)}
            placeholder="0" placeholderTextColor={c.faint} selectionColor={c.accent} maxLength={12}
            style={[ui.input, amount, focus === key && { borderColor: c.accent }, !valid && { borderColor: c.red }]}
            onFocus={() => setFocus(key)} onBlur={() => setFocus('')} />
        </View>
      </View>)}
      {invalid && <Text style={ui.error} accessibilityLiveRegion="polite">Введите целые числа от −1.000.000 до 1.000.000.</Text>}
    </View>
    <Button title="Добавить импульсы" tone="light" icon={Send} disabled={invalid || !rows.some(row => row.delta)}
      onPress={() => add(Object.fromEntries(rows.map(row => [row.key, row.delta])))} />
  </>;
}

export function SimulatorDialog({ close, ...props }: SimulatorProps & { close: () => void }) {
  const wide = useWindowDimensions().width >= 735 && props.board.some(m => isField(m) && isTracking(m.odometry));
  return <SimulatorPanel {...props} wide={wide} close={close} />;
}

export function SimulatorPanel({ controller, board, state, devices, initialFieldId, wide = false, close }: SimulatorProps & {
  wide?: boolean; close?: () => void;
}) {
  const { height, width } = useWindowDimensions();
  const fields = board.filter(isField);
  const [fieldId, chooseField] = useState(initialFieldId ?? fields.find(f => isTracking(f.odometry))?.id);
  const field = getField(fields, fieldId) ?? fields[0];
  const track = field && state.tracks.get(field.id);
  const od = field?.odometry;
  const names = new Map(od ? installed(od).map(m => [m.wheel.channel, sensorNames[m.slot]]) : []);
  const active = od && isTracking(od);
  const tracked = active ? [...names.keys()] : [];
  const ports = [...new Set([...names.keys(), ...(devices ? devices.filter(isEncoder).map(d => d.port) : encoders)])];
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [tab, select] = useState<Tab>(tracked.length ? 'motion' : 'counts');
  const pose = track?.pose;
  const meters = devices ? devices.filter(d => d.kind === 'sensor').map(meterOutput) : board.flatMap(m => m.kind === 'sensors' ? m.meters : [])
    .filter((m, i, all) => all.findIndex(s => s.source === m.source) === i && !isRpmSource(m.source) &&
      (!ports.includes(meterPort(m.source)) || Object.hasOwn(state.data.sensors, meterPort(m.source))));
  const shown = meters.filter(m => matchesSearch(search, m.name, meterPort(m.source), m.unit));
  const motion = (forward: number, turn = 0, right = 0) => {
    if (active) controller.addCounts(motionCounts(od, forward, turn, right));
  };
  const revolution = (direction: 1 | -1) => {
    if (!active) return;
    controller.addCounts(revolutionCounts(od, direction));
  };
  const small = width < 500 || (wide && width < 860);
  const movement = [ui.grow, { minHeight: 44, paddingHorizontal: small ? 7 : 12, gap: small ? 5 : 8 }];
  const status = pose && active && <View style={[ui.split, { gap: 5 }]}>
    <Text style={[ui.label, ui.grow, { color: c.accent, fontSize: small ? 13 : 15 }]}>X {format(pose.x)} мм · Y {format(pose.y)} мм · {degrees(pose.angle)}°</Text>
    <Button title="К старту" icon={RotateCcw} tone="plain" small style={{ minHeight: 44, paddingHorizontal: 6 }}
      onPress={() => controller.reset(field?.id)} />
  </View>;
  const body = <>
    <Segments wide small={width < 365} value={tab} onChange={select}
      items={[{ value: 'motion', title: 'Движение' }, { value: 'counts', title: 'Импульсы' }, { value: 'sensors', title: 'Датчики' }]} />
    {fields.length > 1 && field && tab !== 'sensors' && <ChoiceList label="Карта для проверки"
      items={fields.map(item => ({ value: item.id, title: item.title }))} value={field.id} onChange={chooseField} />}
    {tab === 'motion' && (field && active && pose ? <>
      <View style={wide ? { flexDirection: 'row', gap: 12, alignItems: 'stretch' } : { gap: 8 }}>
        <View style={[ui.inset, { gap: 4, paddingVertical: 6, paddingHorizontal: 10 }, wide && ui.grow]}>
          <View style={wide ? { flexGrow: 1, minHeight: Math.max(212, Math.min(365, height - (fields.length > 1 ? 545 : 462), width * .4)) } :
            { height: Math.max(140, Math.min(280, height * 0.24)) }}>
            <Arena field={field} track={track} />
          </View>
          {status}
        </View>
        <View style={[{ gap: 8 }, wide && ui.grow]}>
          <View style={[ui.inset, { gap: 0, paddingVertical: wide ? 10 : 5, flexGrow: 1 }]}>
            {wide && <Text style={ui.label}>Энкодеры</Text>}
            {tracked.map((key, i) => <View key={key} style={[ui.split, { flexGrow: 1, minHeight: 28, paddingVertical: 3 },
              i > 0 && { borderTopWidth: 1, borderTopColor: c.line }]}>
              <Text style={[ui.small, ui.grow]}>
                {key} · {names.get(key)}
              </Text>
              <Text style={[ui.num, { fontSize: 15, flexShrink: 1 }]} numberOfLines={1}>
                {format(state.data.encoders[key]!)} <Text style={ui.small}>имп.</Text>
              </Text>
            </View>)}
          </View>
          <View style={ui.row}>
            <Button style={movement} small={small} title="Оборот вперёд" icon={ArrowUp} tone="light" onPress={() => revolution(1)} />
            <Button style={movement} small={small} title="Оборот назад" icon={ArrowDown} tone="light" onPress={() => revolution(-1)} />
          </View>
          <View style={ui.row}>
            <Button style={movement} small={small} title="Влево на 15°" icon={RotateCcw} tone="light" onPress={() => motion(0, -15)} />
            <Button style={movement} small={small} title="Вправо на 15°" icon={RotateCw} tone="light" onPress={() => motion(0, 15)} />
          </View>
          {od.side && <View style={ui.row}>
            <Button style={movement} small={small} title="Сдвиг влево" icon={ArrowLeft} tone="light" onPress={() => motion(0, 0, -od.tile / 2)} />
            <Button style={movement} small={small} title="Сдвиг вправо" icon={ArrowRight} tone="light" onPress={() => motion(0, 0, od.tile / 2)} />
          </View>}
        </View>
      </View>
      <Text style={ui.small}>Кнопки добавляют импульсы энкодеров.{od.side ? ' Сдвиг равен половине клетки.' : ''}</Text>
    </> : <EmptyTab tab="motion" title={!field ? 'Нет карты поля' : od && hasPair(od) ? 'Показ положения выключен' : 'Не хватает колёс для расчёта'}
      hint={!field ? 'В редакторе добавьте модуль «Карта поля» и настройте его энкодеры.'
        : od && hasPair(od) ? 'В настройках карты откройте «Энкодеры» и включите показ положения робота.'
          : 'В настройках карты откройте «Энкодеры». Установите хотя бы одно левое и одно правое колесо и включите показ положения робота.'} />)}
    {tab === 'counts' && (ports.length ? <>
      {status}
      <CounterInputs ports={ports} names={names} current={state.data.encoders} edits={counts}
        change={(key, text) => setCounts(old => ({ ...old, [key]: text }))} add={controller.addCounts} />
    </> : <EmptyTab tab="counts" title="Нет энкодеров" hint="Добавьте энкодер на вкладке «Подключение»." />)}
    {tab === 'sensors' && (meters.length ? <>
      <Text style={ui.small}>Включите ручной ввод для нужного датчика. Выключите его, чтобы вернуть автоматические показания.</Text>
      {meters.length > 6 && <DeviceSearch label="Найти датчик" value={search} onChange={setSearch} />}
      {!shown.length && <Text style={ui.small}>По запросу ничего не найдено.</Text>}
      {shown.map(m => {
        const port = meterPort(m.source);
        const override = controller.manualSensors[port];
        const manual = typeof override === 'number';
        const now = Object.hasOwn(state.data.sensors, port) ? state.data.sensors[port] : undefined;
        return <View style={[ui.inset, { paddingVertical: 10, gap: 8 }, manual && { borderColor: '#815233' }]} key={m.source}>
          <Toggle title={m.name + (m.unit ? ', ' + m.unit : '')} value={manual}
            hint={'Порт ' + port + '  ·  ' + (manual ? 'Вручную' : now == null ? 'Нет данных' : 'Авто') + '  ·  ' + format(now!, m.precision)}
            onChange={on => controller.setSensor(port, on ? Number((now ?? 0).toFixed(m.precision)) : null)} />
          {manual && <NumberInput label={'Значение · ' + m.name} min={-1e8} max={1e8} value={override} onChange={v => controller.setSensor(port, v)} />}
        </View>;
      })}
    </> : <EmptyTab tab="sensors" title="Нет датчиков" hint="Добавьте датчик на вкладке «Подключение»." />)}
  </>;
  const compact = width < 380 || (width < 480 && controller.programActive);
  const reset = (!devices || devices.length > 0 || !!active) && <Button label="Сбросить симулятор"
    title={compact ? 'Сбросить' : 'Сбросить симулятор'} icon={RotateCcw} tone="plain" small={compact}
    style={{ minHeight: 44, paddingHorizontal: 6 }} onPress={() => { controller.resetSimulator(); setCounts({}); }} />;
  if (!close) return <>{body}{reset}</>;
  return <Dialog title="Симулятор робота" onClose={close} width={wide ? 898 : 686} compactBody
    footer={<>
      {reset}
      <View style={ui.grow} />
      {controller.programActive && <Button title="СТОП" tone="danger" onPress={() => { controller.halt(true); close(); }} />}
      <Button title="Готово" onPress={close} />
    </>}>
    {body}
  </Dialog>;
}
