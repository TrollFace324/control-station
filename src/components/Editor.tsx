import { useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Platform, type ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Check, ChevronDown, ChevronUp, PencilRuler, Plus, SlidersHorizontal, SlidersVertical, Trash2 } from 'lucide-react-native';
import { boardIssue, cameraFields, cameraSources, cleanMeter, cleanWheels, format, isMotors, labels, meterPort,
  motorsPerGroup, replaceModule, validateModule, withServoOutputs, type Board, type Camera, type CameraInfo, type CameraProperty,
  type Meter, type Module, type Motors, type Sensors, type Servos } from '../model';
import { availableDrives, cameraOutput, deviceGroups, driveOutput, isCamera, isReading, isServo, meterOutput, portLabel,
  type Device, type ReadingDevice } from '../devices';
import { DeviceIcon, DeviceSearch, matchesSearch } from './DeviceList';
import { Action, Button, c, ChoiceList, Dialog, IconButton, Input, NumberInput, Row, Segments, Toggle, ui } from '../ui';
import { MapEditor, type MapTab } from './MapEditor';
import { ChassisEditor } from './ChassisEditor';
import { ButtonEditor } from './ButtonEditor';
import type { Workspace } from '../sections';

const directions = [
  { vertical: false, title: 'Горизонтально', short: 'Гориз.', icon: SlidersHorizontal },
  { vertical: true, title: 'Вертикально', short: 'Верт.', icon: SlidersVertical },
];

function SliderDirection({ port, vertical, set, short, stretch }: {
  port?: string; vertical?: boolean; set: (vertical: boolean) => void; short?: boolean; stretch?: boolean;
}) {
  return <View style={[ui.row, { backgroundColor: c.ground, padding: 3, borderWidth: 1, borderColor: c.border,
    borderRadius: 11, gap: 3 }, !stretch && { width: short ? 170 : 276 }]}>
    {directions.map(({ vertical: value, title, short: brief, icon: Icon }) => {
      const active = vertical === value;
      const color = active ? c.text : c.muted;
      return <Action key={title} label={(port ? 'Ползунок · ' + port : 'Все ползунки') + ' · ' + title}
        selected={active} onPress={() => set(value)}
        style={[ui.grow, ui.row, ui.center, { minHeight: 44, gap: 5, borderRadius: 8 }, active && { backgroundColor: c.control }]}>
        <Icon size={16} color={active ? c.accent : color} />
        <Text style={[ui.micro, { color, flexShrink: 1 }]} numberOfLines={1}>{short ? brief : title}</Text>
      </Action>;
    })}
  </View>;
}

function DrivesEditor({ group, board, change, devices }: {
  group: Motors | Servos; board: Board; change: (g: Motors | Servos) => void; devices: Device[];
}) {
  const { width } = useWindowDimensions();
  const stacked = width < 600;
  const servo = group.kind === 'servo';
  const [query, setQuery] = useState('');
  const available = servo ? devices.filter(isServo) : availableDrives(devices, group.kind);
  const shown = available.filter(d => matchesSearch(query, d.name, d.port));
  const active = new Set(servo ? group.deviceIds : group.motors.map(m => m.deviceId));
  const verticalIds = new Set(servo ? group.verticalIds : group.motors.filter(m => m.vertical).map(m => m.deviceId));
  const shared = new Set(board.flatMap(m => {
    if (m.id === group.id || m.kind !== group.kind) return [];
    return m.kind === 'servo' ? m.deviceIds : m.motors.map(d => d.deviceId);
  }));
  const common = verticalIds.size === 0 ? false : verticalIds.size === active.size ? true : undefined;
  const atLimit = !servo && active.size >= motorsPerGroup;
  function setDirection(vertical: boolean, id?: string) {
    if (servo) {
      const next = group.deviceIds.filter(other => (id === undefined || other === id) ? vertical : verticalIds.has(other));
      change(withServoOutputs(group, group.deviceIds, next));
      return;
    }
    const motors = group.motors.map(motor => {
      if (id !== undefined && motor.deviceId !== id) return motor;
      if (vertical) return { ...motor, vertical: true };
      const { vertical: _, ...horizontal } = motor;
      return horizontal;
    });
    change({ ...group, motors });
  }
  return <>
    <View style={stacked ? { gap: 8 } : ui.split}>
      <View style={!stacked && ui.grow}>
        <Text style={ui.label}>{servo ? 'Сервоприводы в модуле' : 'Моторы в модуле'}</Text>
        {available.length > 6 && <Text style={ui.small}>Выбрано {active.size}{!servo && ' из ' + motorsPerGroup}</Text>}
      </View>
      {active.size > 1 ? <View style={[ui.split, !stacked && { paddingRight: 7 }]}>
        <View style={{ flexShrink: 1 }}>
          <Text style={ui.small}>Все ползунки</Text>
          {common == null && <Text style={[ui.micro, { color: c.accent }]}>Разные</Text>}
        </View>
        <SliderDirection short={width < 440} vertical={common} set={setDirection} />
      </View> : active.size === 1 && <Text style={ui.small}>Ориентация ползунка</Text>}
    </View>
    {available.length > 6 && <DeviceSearch label={servo ? 'Найти сервопривод' : 'Найти мотор'} value={query} onChange={setQuery} />}
    {atLimit && available.length > motorsPerGroup && <Text style={[ui.small, { color: c.accent }]}>
      В модуле уже {motorsPerGroup} моторов. Снимите отметку с одного, чтобы выбрать другой.
    </Text>}
    <View style={{ gap: 7 }}>
      {!shown.length && <Text style={ui.small}>{available.length ? 'По запросу ничего не найдено.' : 'Сначала добавьте устройство на вкладке «Подключение».'}</Text>}
      {shown.map(d => {
        const checked = active.has(d.id);
        const toggle = () => {
          if (servo) {
            const ids = checked ? group.deviceIds.filter(id => id !== d.id) : [...group.deviceIds, d.id];
            change(withServoOutputs(group, ids));
          } else if (d.kind !== 'servo') {
            const motors = checked ? group.motors.filter(m => m.deviceId !== d.id) : [...group.motors, driveOutput(d, devices)];
            change({ ...group, motors });
          }
        };
        return <View key={d.id} style={[ui.inset, !stacked && ui.row, { gap: 0, padding: 0 },
          checked && { backgroundColor: '#2A221F', borderColor: '#815233' }]}>
          <Action label={(servo ? 'Выбрать сервопривод · ' : 'Выбрать мотор · ') + portLabel(d)} selected={checked}
            disabled={!checked && atLimit} onPress={toggle}
            style={[ui.row, !stacked && ui.grow, { minHeight: 60, padding: 10, gap: 10 }]}>
            <View style={[ui.center, { height: 23, width: 23, borderWidth: 1, borderRadius: 7,
              borderColor: checked ? c.accent : c.faint, backgroundColor: checked ? c.accent : 'transparent' }]}>
              {checked && <Check size={17} color={c.onAccent} strokeWidth={3} />}
            </View>
            <DeviceIcon kind={d.kind} size={33} />
            <View style={ui.grow}>
              <Text style={ui.label}>{d.name}</Text>
              {d.port.length > 8 && <Text style={ui.small}>{d.port}</Text>}
              {d.kind === 'servo' && <Text style={ui.small}>{d.min}–{d.max}° · {format(d.speed)} °/с</Text>}
              {shared.has(d.id) && <Text style={ui.small}>Есть в другом модуле</Text>}
            </View>
            {d.port.length <= 8 && <Text style={[ui.small, { maxWidth: '34%' }]}>{d.port}</Text>}
          </Action>
          {checked && <View style={stacked ? { paddingHorizontal: 8, paddingBottom: 8 } : { paddingRight: 6 }}>
            <SliderDirection port={d.port} vertical={verticalIds.has(d.id)} set={v => setDirection(v, d.id)}
              short={width < 330} stretch={stacked} />
          </View>}
        </View>;
      })}
    </View>
    {!servo && active.size > 1 && <View style={[ui.inset, { paddingVertical: 5, gap: 4 }]}>
      <Toggle title="Связать ползунки при запуске" value={group.linked} onChange={linked => change({ ...group, linked })} />
      <View style={ui.separator} />
      <Toggle title="Показывать кнопку «Связать»" value={group.showLinkButton !== false}
        onChange={showLinkButton => change({ ...group, showLinkButton })} />
    </View>}
    {!!shared.size && <Text style={ui.small}>{servo ? 'Заданный угол сервопривода общий для всех модулей.' : 'Команда для мотора общая во всех модулях.'} Ориентацию ползунка можно менять в каждом модуле отдельно.</Text>}
    <Text style={ui.small}>{servo ? 'Диапазон угла, исходное положение и скорость настраиваются на вкладке «Подключение».'
      : 'Добавить мотор и указать его порт можно на вкладке «Подключение».'}</Text>
  </>;
}

function ReadingChoices({ devices, choose }: { devices: ReadingDevice[]; choose: (d: ReadingDevice) => void }) {
  const [query, setQuery] = useState('');
  const matches = devices.filter(d => matchesSearch(query, d.port, d.name, deviceGroups[d.kind], d.kind === 'sensor' ? d.unit : ''));
  return <View style={{ gap: 10 }}>
    {devices.length > 6 && <DeviceSearch label="Найти устройство" value={query} onChange={setQuery} />}
    {(['sensor', 'encoder', 'servo', 'dc', 'bldc'] as const).map(kind => {
      const items = matches.filter(d => d.kind === kind);
      if (!items.length) return null;
      return <View key={kind} style={{ gap: 6 }}>
        <Text style={ui.small}>{deviceGroups[kind]}{kind === 'servo' ? ' · угол' : (kind === 'dc' || kind === 'bldc') ? ' · обороты' : ''}</Text>
        <View style={[ui.row, ui.wrap]}>
          {items.map(d => <Action key={d.id} label={'Вывести · ' + portLabel(d)} onPress={() => choose(d)}
            style={[ui.row, ui.inset, { flexBasis: '47%', minWidth: 190, flexGrow: 1, padding: 9, gap: 9 }]}>
            <DeviceIcon kind={d.kind} size={33} />
            <View style={ui.grow}>
              <Text style={ui.label}>{d.name}</Text>
              <Text style={ui.small}>{d.port}</Text>
            </View>
            <Plus size={17} color={c.accent} />
          </Action>)}
        </View>
      </View>;
    })}
    {!matches.length && <Text style={ui.small}>{devices.length ? 'По запросу ничего не найдено.' : 'Добавьте датчик, привод или энкодер на вкладке «Подключение».'}</Text>}
  </View>;
}
type ScrollHandle = ComponentRef<typeof ScrollView>;
function MetersEditor({ group, devices, change, scroll }: {
  group: Sensors; devices: Device[]; change: (m: Sensors) => void; scroll: RefObject<ScrollHandle | null>;
}) {
  const [index, setIndex] = useState<number | null>(0);
  const [choosing, setChoosing] = useState<number | null>(null);
  const pendingScroll = useRef<number | null>(null);
  const readings = devices.filter(isReading);
  function expand(i: number | null) {
    pendingScroll.current = i;
    setIndex(i);
    setChoosing(null);
  }
  function showDevices(i: number) {
    setChoosing(i);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }
  const update = (i: number, patch: Partial<Meter>) => change({ ...group, meters: group.meters.map((x, j) => i === j ? { ...x, ...patch } : x) });
  const choose = (d: ReadingDevice) => {
    const next = meterOutput(d);
    const current = choosing != null ? group.meters[choosing] : undefined;
    if (current && choosing != null) {
      if (current.deviceId !== d.id) update(choosing, { ...next, view: current.view });
      expand(choosing);
    } else {
      change({ ...group, meters: [...group.meters, next] });
      expand(group.meters.length);
    }
  };
  if (choosing != null || !group.meters.length) return <>
    <View style={ui.split}>
      <Text style={[ui.label, ui.grow]}>Выберите источник показаний</Text>
      {!!group.meters.length && <Button title="Назад" tone="light" onPress={() => expand(index)} />}
    </View>
    <ReadingChoices devices={readings} choose={choose} />
  </>;
  return <>
    <View style={ui.split}>
      <Text style={[ui.label, ui.grow]}>Показания · {group.meters.length}</Text>
      <Button tone="light" title="Добавить показание" icon={Plus} onPress={() => showDevices(group.meters.length)} />
    </View>
    {group.meters.map((m, i) => {
      const expanded = index === i;
      const Chevron = expanded ? ChevronUp : ChevronDown;
      const d = readings.find(item => item.id === m.deviceId);
      const badScale = m.max <= m.min;
      const invalid = badScale || !m.name.trim();
      return <View testID={'sensor-fields-' + i} key={i}
        onLayout={({ nativeEvent: { layout } }) => {
          if (!expanded || pendingScroll.current !== i) return;
          pendingScroll.current = null;
          scroll.current?.scrollTo({ y: Math.max(0, layout.y - 10), animated: true });
        }}
        style={[ui.inset, { paddingTop: 4, paddingHorizontal: 12, paddingBottom: expanded ? 14 : 4, gap: 9 },
          invalid && { borderColor: c.red }]}>
        <View style={ui.row}>
          <Action style={[ui.row, ui.grow, { minHeight: 44 }]} label={'Настроить датчик ' + (i + 1)} onPress={() => expand(expanded ? null : i)}>
            <Chevron size={18} color={c.muted} />
            <Text style={[ui.label, ui.grow, invalid && { color: c.red }]} numberOfLines={2}>{m.name || 'Показание ' + (i + 1)}</Text>
            <Text numberOfLines={2} style={[ui.small, { maxWidth: '46%' }]}>{expanded ? m.unit : [meterPort(m.source), m.unit].filter(Boolean).join(' · ')}</Text>
          </Action>
          <IconButton icon={Trash2} label={'Убрать показание ' + (i + 1)} color={c.red} style={{ height: 44, width: 44 }}
            onPress={() => { change({ ...group, meters: group.meters.filter((_, n) => n !== i) }); setIndex(null); }} />
        </View>
        {expanded && <>
          <Action label={'Выбрать устройство · ' + (i + 1)} onPress={() => showDevices(i)}
            style={[ui.row, ui.input, { gap: 10, height: 'auto', minHeight: 48, paddingVertical: 6, paddingHorizontal: 10 }]}>
            {d && <DeviceIcon kind={d.kind} size={30} />}
            <View style={ui.grow}>
              <Text style={ui.label}>{!d ? 'Выберите устройство' : d.port.length <= 8 ? portLabel(d) : d.name}</Text>
              {d && d.port.length > 8 && <Text style={ui.small}>{d.port}</Text>}
            </View>
            <ChevronDown size={16} color={c.muted} />
          </Action>
          <View style={[ui.row, ui.wrap, { gap: 10, alignItems: 'flex-end' }]}>
            <View style={{ flexGrow: 3, flexBasis: 185 }}>
              <Input label="Подпись" value={m.name} onChangeText={name => update(i, { name })} maxLength={32}
                style={!m.name.trim() && { borderColor: c.red }} />
            </View>
            <View style={{ flexGrow: 1, flexBasis: 85 }}>
              <Input label="Единица" value={m.unit} onChangeText={unit => update(i, { unit })} maxLength={10} />
            </View>
            <View style={{ flexGrow: 1, flexBasis: 154 }}>
              <NumberInput label="Знаков после запятой" min={0} max={4} int value={m.precision} onChange={precision => update(i, { precision })} />
            </View>
          </View>
          <Segments wide value={m.view} items={[{ value: 'line', title: 'График' }, { value: 'bar', title: 'Шкала' }, { value: 'number', title: 'Число' }]}
            onChange={view => { if (view === 'bar' && view !== m.view) pendingScroll.current = i; update(i, { view }); }} />
          {(m.view === 'bar' || badScale) && <Row>
            <NumberInput label="Минимум" value={m.min} min={-100000000} max={100000000} onChange={min => update(i, { min })} />
            <NumberInput label="Максимум" value={m.max} min={-100000000} max={100000000} onChange={max => update(i, { max })} />
          </Row>}
        </>}
      </View>;
    })}
  </>;
}
function CameraEditor({ camera: m, devices, change }: { camera: Camera; devices: Device[]; change: (m: Camera) => void }) {
  const cameras = devices.filter(isCamera);
  return <>
    <ChoiceList label="Подключённая камера" items={cameras.map(d => ({ value: d.id, title: portLabel(d) }))}
      value={m.deviceId ?? ''} onChange={id => change({ ...m, ...cameraOutput(cameras.find(d => d.id === id)!) })} />
    <Text style={ui.small}>{cameraSources[m.source]} · Источник настраивается на вкладке «Подключение».</Text>
    <View style={[ui.inset, { paddingVertical: 5, gap: 4 }]}>
      <Toggle title="Перекрестие" value={m.crosshair} onChange={crosshair => change({ ...m, crosshair })} />
      <View style={ui.separator} />
      <Toggle title="Отразить по горизонтали" value={m.mirror} onChange={mirror => change({ ...m, mirror })} />
    </View>
  </>;
}
function InfoEditor({ info: m, change, board, devices }: { board: Board; devices: Device[]; info: CameraInfo; change: (m: CameraInfo) => void }) {
  const videos = board.filter(item => item.kind === 'camera');
  const cameras = devices.filter(isCamera);
  const choices = [
    ...videos.map(v => ({ value: 'video/' + v.id, title: v.title + ' · ' + (cameras.find(d => d.id === v.deviceId)?.port ?? '') })),
    ...cameras.map(d => ({ value: 'device/' + d.id, title: portLabel(d) })),
  ];
  return <>
    {!!choices.length && <ChoiceList label="Источник данных" items={choices}
      value={m.cameraId ? 'video/' + m.cameraId : 'device/' + m.deviceId}
      onChange={value => {
        const video = videos.find(v => 'video/' + v.id === value);
        if (video) change({ ...m, cameraId: video.id, deviceId: video.deviceId });
        else change({ ...m, cameraId: null, deviceId: value.slice('device/'.length) });
      }} />}
    {!choices.length ? <Text style={ui.small}>Добавьте камеру на вкладке «Подключение».</Text>
      : !!videos.length && <Text style={ui.small}>{m.cameraId
        ? 'Выбран видеомодуль. При смене камеры в нём источник данных обновится.'
        : 'Выбрана камера. При смене камеры в видеомодуле источник данных останется прежним.'}</Text>}
    <View style={[ui.inset, { paddingVertical: 5, gap: 4 }]}>
      {(Object.keys(cameraFields) as CameraProperty[]).map((k, i) => <View key={k} style={{ gap: 4 }}>
        {i > 0 && <View style={ui.separator} />}
        <Toggle title={cameraFields[k]} value={m.properties.includes(k)}
          onChange={v => change({ ...m, properties: v ? [...m.properties, k] : m.properties.filter(p => p !== k) })} />
      </View>)}
    </View>
    <Text style={ui.small}>Недоступные данные будут отмечены прочерком.</Text>
  </>;
}
type SettingsProps = {
  buttonId?: string; encoders?: boolean;
  panel: Workspace; initial: Module; save: (m: Module, target: string) => void; close: () => void; remove: () => void; adding?: boolean;
};
export function Settings({ panel, initial, save, close, remove, adding, buttonId, encoders }: SettingsProps) {
  const board = panel.modules;
  const devices = panel.devices ?? [];
  const scroll = useRef<ScrollHandle>(null);
  const [target, setTarget] = useState(panel.active);
  const [m, change] = useState(initial);
  const [movingWheel, setMovingWheel] = useState(false);
  const [mapTab, setMapTab] = useState<MapTab>(encoders ? 'od' : 'start');
  const shared = panel.sections.filter(s => s.id !== panel.active && s.cards.some(card => card.id === m.id));
  const already = shared.some(s => s.id === target);
  const apply = () => {
    let cleaned = m;
    if (isMotors(m)) {
      cleaned = { ...m, motors: m.motors.map(d => ({ ...d, name: d.name.trim(), port: d.port.trim() })) };
    } else if (m.kind === 'sensors') {
      cleaned = { ...m, meters: m.meters.map(d => cleanMeter(d, board)) };
    } else if (m.kind === 'buttons') {
      cleaned = { ...m, buttons: m.buttons.map(b => ({ ...b, title: b.title.trim() })) };
    } else if (m.kind === 'field') {
      cleaned = { ...m, odometry: cleanWheels(m.odometry) };
    }
    save({ ...cleaned, title: m.title.trim() }, target);
  };
  const issue = isMotors(m) && !m.motors.length ? 'Выберите хотя бы один мотор.'
    : m.kind === 'sensors' && !m.meters.length ? 'Выберите хотя бы одно устройство.'
    : validateModule(m) ?? boardIssue(adding ? [...board, m] : replaceModule(board, m));
  const { width } = useWindowDimensions();
  const canDesign = m.kind === 'field' && mapTab === 'od';
  // React Native Web also dismisses the keyboard on programmatic scrollTo.
  const keepFocus = m.kind === 'buttons' && Platform.OS === 'web';
  const settings = (openDesign?: () => void) => <Dialog width={m.kind === 'field' ? 748 : 645} scrollEnabled={!movingWheel} scrollRef={scroll} compactBody
    keyboardDismissMode={keepFocus ? 'none' : 'on-drag'}
    title={canDesign && width < 525 ? (width < 370 ? 'Карта' : 'Карта поля') : (m.kind === 'servo' && width < 390) || (m.kind === 'buttons' && width < 500) ? labels[m.kind] :
      (adding ? 'Новый модуль · ' : 'Настройки · ') + labels[m.kind]} onClose={close}
    header={canDesign && openDesign && <Action label="Изменить схему" onPress={openDesign}
      style={[ui.row, { backgroundColor: c.tint, paddingHorizontal: 12, minHeight: 36, borderRadius: 9 }]}>
      <PencilRuler color={c.accent} size={16} />
      <Text style={[ui.label, { color: c.accent, fontSize: 13 }]}>Изменить схему</Text>
    </Action>}
    footer={<>
      {issue && <Text accessibilityLiveRegion="polite" style={[ui.error, { width: '100%' }]}>{issue}</Text>}
      {!adding && <IconButton label="Удалить модуль" icon={Trash2} color={c.red} onPress={remove} />}
      <View style={ui.grow} />
      <Button tone="plain" title="Отмена" onPress={close} />
      <Button title={adding ? 'Добавить' : 'Применить'} icon={Check} disabled={!!issue} onPress={apply} />
    </>}>
    {m.kind === 'field' && <>
      <MapEditor devices={devices} field={m} onChange={change} setDragging={setMovingWheel} tab={mapTab} setTab={setMapTab} />
      <View style={ui.separator} />
    </>}
    <Row>
      <Input label="Название модуля" value={m.title} maxLength={40} onChangeText={title => change({ ...m, title })}
        style={!m.title.trim() && { borderColor: c.red }} />
      {panel.sections.length > 1 && <ChoiceList label={adding ? 'Раздел' : 'Переместить в раздел'} value={target}
        items={panel.sections.map(s => ({ value: s.id, title: s.title }))} onChange={setTarget} />}
    </Row>
    {shared.length > 0 && <Text style={ui.small}>{already ? 'В этом разделе модуль уже есть.' :
      'Настройки также изменятся в других разделах – ' + shared.map(s => s.title).join(', ') + '.'}</Text>}
    {m.kind !== 'field' && <View style={ui.separator} />}
    {(isMotors(m) || m.kind === 'servo') && <DrivesEditor devices={devices} group={m} board={board} change={change} />}
    {m.kind === 'buttons' && <ButtonEditor group={m} board={board} change={change} scroll={scroll} buttonId={buttonId} />}
    {m.kind === 'sensors' && <MetersEditor group={m} devices={devices} change={change} scroll={scroll} />}
    {m.kind === 'camera' && <CameraEditor devices={devices} camera={m} change={change} />}
    {m.kind === 'cameraInfo' && <InfoEditor devices={devices} board={board} info={m} change={change} />}
  </Dialog>;
  return m.kind === 'field'
    ? <ChassisEditor initial={m.odometry} save={odometry => change({ ...m, odometry })}>{settings}</ChassisEditor>
    : settings();
}
