import { useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { ChevronRight, Copy, Expand, Plug, Plus, Settings2 } from 'lucide-react-native';
import { copyModule, isMotors, kinds, labels, meterPort, mountedPorts, type Board, type Kind, type Module } from '../model';
import { isCamera, isReading, newOutput, type Device, type DeviceKind } from '../devices';
import { Action, Button, c, Dialog, Input, Segments, ui } from '../ui';
import { icons, ModuleIcon } from './Panel';

const descriptions: Record<typeof kinds[number], string> = {
  field: 'Старт, позиция и след робота',
  dc: 'Мощность и направление',
  bldc: 'Скорость в оборотах в минуту',
  sensors: 'Графики, шкалы и числа',
  camera: 'Видео или тестовый кадр',
  cameraInfo: 'Состояние и параметры видео',
  servo: 'Угол и положение привода',
  buttons: 'Кнопки команд с уникальными ID',
};
function requiresDevice(kind: Kind, devices: Device[]): { kind: DeviceKind; title: string } | undefined {
  if ((kind === 'dc' || kind === 'bldc') && !devices.some(d => d.kind === kind)) {
    return { kind, title: kind === 'dc' ? 'Подключить мотор' : 'Подключить БЛДС-мотор' };
  }
  if ((kind === 'camera' || kind === 'cameraInfo') && !devices.some(isCamera)) {
    return { kind: 'camera', title: 'Подключить камеру' };
  }
  if (kind === 'servo' && !devices.some(d => d.kind === 'servo')) return { kind: 'servo', title: 'Подключить сервопривод' };
  if (kind === 'sensors' && !devices.some(isReading)) return { kind: 'sensor', title: 'Подключить датчик' };
}

function summary(m: Module, devices: Device[]) {
  if (m.kind === 'buttons') return m.buttons.map(b => b.title).join(' · ');
  if (m.kind === 'program') return m.programs.map(script => script.title).join(' · ');
  if (m.kind === 'servo') {
    const ids = new Set(m.deviceIds);
    return devices.filter(d => ids.has(d.id)).map(d => d.port).join(' · ');
  }
  if (isMotors(m)) return m.motors.map(d => d.port).join(' · ');
  if (m.kind === 'sensors') return m.meters.map(d => meterPort(d.source)).join(' · ');
  if (m.kind === 'field') return ['Старт ' + m.starts[m.alliance].cell, ...mountedPorts(m.odometry)].join(' · ');
  const device = devices.find(d => d.id === m.deviceId);
  return device ? device.port + ' · ' + device.name : labels[m.kind];
}

interface ModuleListProps {
  board: Board;
  devices: Device[];
  action: 'Копировать' | 'Настроить' | 'Развернуть';
  choose: (m: Module) => void;
}

function ModuleList({ board, devices, action, choose }: ModuleListProps) {
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/);
  const options = board.map(m => ({ m, detail: summary(m, devices) }))
    .filter(({ m, detail }) => {
      const ids = m.kind === 'buttons' ? m.buttons.map(b => b.id).join(' ') : '';
      const row = [m.title, labels[m.kind], detail, ids].join(' ').toLowerCase();
      return words.every(word => row.includes(word));
    });
  const ButtonIcon = action === 'Копировать' ? Copy : action === 'Настроить' ? Settings2 : Expand;
  return <>
    {(board.length > 8 || board.some(m => m.kind === 'buttons')) &&
      <Input label="Найти модуль" value={query} placeholder="Название модуля, кнопки, ID или порт" onChangeText={setQuery} />}
    <View style={{ gap: 8 }}>
      {options.map(({ m, detail }) => {
        return <Action key={m.id} label={action + ' · ' + m.title} onPress={() => choose(m)}
          style={[ui.row, ui.inset, { paddingVertical: 11 }]}>
          <ModuleIcon kind={m.kind} />
          <View style={[ui.grow, { gap: 2 }]}>
            <Text style={ui.label} numberOfLines={2}>{m.title}</Text>
            <Text style={ui.small} numberOfLines={m.kind === 'buttons' ? 2 : 1}>{detail}</Text>
          </View>
          <ButtonIcon size={17} color={c.muted} />
        </Action>;
      })}
      {!options.length && <Text style={ui.small}>Модули не найдены. Проверьте название, ID или порт.</Text>}
    </View>
  </>;
}

export function ModulePicker({ close, stop, ...props }: ModuleListProps & { close: () => void; stop?: () => void }) {
  return <Dialog title="Модули раздела" onClose={close} width={525}
    footer={stop && <Button title="СТОП" tone="danger" onPress={stop} />}>
    <ModuleList {...props} />
  </Dialog>;
}

export function Gallery({ board, visible, add, reuse, close, devices, openDevices, connect }: {
  connect: (module: Kind, device: DeviceKind) => void;
  devices: Device[]; openDevices: () => void; board: Board; visible: Board; add: (m: Module) => void; reuse: (m: Module) => void; close: () => void;
}) {
  const [mode, setMode] = useState<'new' | 'copy'>('new');
  const small = useWindowDimensions().width < 560;
  const here = new Set(visible.map(m => m.id));
  const others = board.filter(m => !here.has(m.id));
  const copies = mode === 'copy';
  return <Dialog compactBody title="Добавить модуль" onClose={close} contentKey={mode} width={656}>
    {!!board.length && <Segments wide small={small} value={mode} onChange={setMode} items={[
      { value: 'new', title: 'Новый модуль', icon: Plus }, { value: 'copy', title: 'Создать копию', icon: Copy },
    ]} />}
    {copies ? <>
      <Text style={ui.small}>У копии будут свои настройки и те же подключённые устройства. Кнопки получат новые ID.</Text>
      <ModuleList board={[...visible, ...others]} devices={devices} action="Копировать" choose={m => add(copyModule(m, board))} />
    </> : <>
      <View style={[ui.row, ui.wrap, { gap: small ? 8 : 10, alignItems: 'stretch' }]}>
        {kinds.map(kind => {
          const missing = requiresDevice(kind, devices);
          const title = labels[kind];
          const create = () => add(newOutput(kind, board, devices));
          return <Action key={kind} onPress={missing ? () => connect(kind, missing.kind) : create}
            label={missing ? missing.title + ' · ' + title : 'Добавить · ' + title}
            style={[ui.inset, ui.row, { flexBasis: small ? '100%' : '47%', flexGrow: 1, gap: 11,
              minHeight: small ? 64 : 89, padding: small ? 9 : 12, borderColor: missing ? '#62442F' : c.border }]}>
            <ModuleIcon kind={kind} size={small ? 35 : 40} />
            <View style={[ui.grow, { gap: small ? 2 : 4 }]}>
              <Text style={ui.label}>{title}</Text>
              <Text style={[ui.small, missing && { color: c.accent }]}>{missing ? missing.title : descriptions[kind]}</Text>
            </View>
            {missing ? <ChevronRight size={18} color={c.accent} /> : <Plus size={19} color={c.muted} />}
          </Action>;
        })}
      </View>
      <Button title="Перейти к подключению" icon={Plug} tone="light" onPress={openDevices} />
      {others.length > 0 && <>
        <View style={ui.separator} />
        <View style={{ gap: 4 }}>
          <Text style={ui.title}>Из других разделов</Text>
          <Text style={ui.small}>Покажите тот же модуль на этом экране. Его настройки останутся общими.</Text>
        </View>
        <View style={[ui.row, ui.wrap]}>
          {others.map(m => <Button key={m.id} label={'Показать · ' + m.title} icon={icons[m.kind]} title={m.title}
            style={{ maxWidth: '100%' }} onPress={() => reuse(m)} tone="light" />)}
        </View>
      </>}
    </>}
  </Dialog>;
}
