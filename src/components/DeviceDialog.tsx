import { useRef, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { Check, Plug, Unplug } from 'lucide-react-native';
import { cameraSources, devicePortLength, validDevicePort, type CameraSource } from '../model';
import { deviceIssue, deviceKinds, deviceModules, deviceNames, disconnectDevice, isDrive, isEncoder, portLabel, putDevice,
  suggestDevice, type CameraDevice, type Device, type DeviceKind, type EncoderDevice } from '../devices';
import { issueForBlock, walk } from '../program/blocks';
import type { Workspace } from '../sections';
import { Action, Button, c, ChoiceList, Dialog, Input, NumberInput, Row, Segments, ui } from '../ui';
import { DeviceIcon, deviceIcons } from './DeviceList';

// Keep the typed value visible until corrected. Clamping on blur would silently
// save a different travel limit or speed when the user taps Apply.
function ServoInput({ label, value, onChange, invalid }: {
  label: string; value: number; onChange: (value: number) => void; invalid: boolean;
}) {
  const [text, setText] = useState(Number.isFinite(value) ? String(value) : '');
  return <Input label={label} value={text} keyboardType="number-pad" selectTextOnFocus maxLength={12} style={invalid && { borderColor: c.red }}
    onChangeText={next => {
      setText(next);
      onChange(/^\d+$/.test(next.trim()) ? Number(next) : NaN);
    }} />;
}

function VideoConnection({ item, change }: { item: CameraDevice; change: (item: CameraDevice) => void }) {
  return <>
    <ChoiceList label="Источник видео" items={(Object.keys(cameraSources) as CameraSource[]).map(value => ({ value, title: cameraSources[value] }))}
      value={item.source} onChange={source => change({ ...item, source })} />
    {item.source === 'device' && <>
      <Segments wide value={item.facing} items={[{ value: 'back', title: 'Основная' }, { value: 'front', title: 'Фронтальная' }]}
        onChange={facing => change({ ...item, facing })} />
      <Text style={ui.small}>Доступ к камере запрашивается при запуске видео в режиме «Управление».</Text>
    </>}
    {item.source === 'url' && <>
      <Input label="Ссылка на кадр JPEG или PNG" maxLength={1024} value={item.url} keyboardType="url" placeholder="http://robot.local/camera.jpg"
        spellCheck={false} style={!/^https?:\/\/\S+$/i.test(item.url.trim()) && { borderColor: c.red }}
        onChangeText={url => change({ ...item, url })} />
      <NumberInput label="Интервал запросов, мс" value={item.refresh} min={100} max={60000} int onChange={refresh => change({ ...item, refresh })} />
      <Text style={ui.small}>Укажите адрес одного снимка. Интервал от 100 до 60.000 мс. Запуск с панели.</Text>
    </>}
    {item.source === 'sample' && <Text style={ui.small}>Для проверки модуля будет показан тестовый кадр поля.</Text>}
  </>;
}

function EncoderConnection({ item, change, devices }: {
  item: EncoderDevice; change: (item: EncoderDevice) => void; devices: Device[];
}) {
  const available = devices.filter(d => isDrive(d) && !devices.some(e => isEncoder(e) && e.id !== item.id && e.motorId === d.id));
  return <>
    <ChoiceList label="Мотор в симуляторе" value={item.motorId ?? ''}
      items={[{ value: '', title: 'Без мотора' }, ...available.map(d => ({ value: d.id, title: portLabel(d) }))]}
      onChange={id => change({ ...item, motorId: id || undefined })} />
    <Text style={ui.small}>{available.length ? 'При вращении выбранного мотора счётчик меняется автоматически.'
      : 'Нет свободных моторов для привязки.'} Диаметр колеса и калибровка задаются на схеме карты.</Text>
  </>;
}

export function DeviceDialog({ panel, initial, save, close }: {
  panel: Workspace; initial: Device; save: (value: Workspace) => void; close: () => void;
}) {
  const devices = panel.devices ?? [];
  const [d, change] = useState(initial);
  const drafts = useRef<Partial<Record<DeviceKind, Device>>>({});
  const { width } = useWindowDimensions();
  const small = width < 590;
  const stacked = width < 500 || initial.port.length > 25;
  const adding = !devices.some(x => x.id === d.id);
  const used = deviceModules(panel.modules, d.id);
  const issue = deviceIssue(d, devices);
  const portInvalid = !validDevicePort(d.port) || ((adding || d.port.trim() !== initial.port)
    && devices.some(x => x.id !== d.id && x.port === d.port.trim()));
  const badRange = d.kind === 'servo' && d.max <= d.min;
  const affected = d.kind === 'servo' && !issue ? used.flatMap(m => m.kind === 'program' ? m.programs
    .filter(script => [...walk(script.blocks)].some(b => b.op === 'servo' && b.deviceId === d.id && issueForBlock(b, d)))
    .map(script => m.title === script.title ? script.title : m.title + ' · ' + script.title) : []) : [];
  return <Dialog title={adding ? 'Подключить устройство' : 'Настройки устройства'} width={650} onClose={close} compactBody
    footer={<>
      {issue && <Text accessibilityLiveRegion="polite" style={[ui.error, { width: '100%' }]}>{issue}</Text>}
      {!adding && <Button title={width < 382 ? '' : 'Отключить'} label="Отключить устройство" tone="danger" small={small}
        icon={small && width >= 382 ? undefined : Unplug} style={small ? { paddingHorizontal: 10, gap: 0, minHeight: 44, minWidth: 44 } : undefined}
        onPress={() => save(disconnectDevice(panel, initial.id))} />}
      <View style={ui.grow} />
      <Button title="Отмена" tone="plain" small={small} onPress={close} />
      <Button title={adding ? 'Подключить' : 'Применить'} icon={adding ? Plug : Check} small={small}
        disabled={!!issue} onPress={() => save(putDevice(panel, d))} />
    </>}>
    {adding ? <View style={[ui.row, ui.wrap]}>
      {deviceKinds.map(kind => {
        const picked = d.kind === kind;
        const Icon = deviceIcons[kind];
        return <Action key={kind} label={'Тип · ' + deviceNames[kind]} selected={picked}
          onPress={() => {
            if (picked) return;
            drafts.current[d.kind] = d;
            change(drafts.current[kind] ?? suggestDevice(devices, kind));
          }}
          style={[ui.center, { flexGrow: 1, flexBasis: '30%', minHeight: small ? 62 : 69, gap: 7, borderRadius: 11,
            borderWidth: 1, backgroundColor: picked ? c.tint : c.ground, borderColor: picked ? c.accent : c.border }]}>
          <Icon size={small ? 20 : 23} color={picked ? c.accent : c.muted} />
          <Text style={[ui.micro, { color: picked ? c.accent : c.text }]}>{deviceNames[kind]}</Text>
        </Action>;
      })}
    </View> : <View style={[ui.row, { gap: 12 }]}>
      <DeviceIcon kind={d.kind} />
      <View style={ui.grow}>
        <Text style={ui.label}>{deviceNames[d.kind]}</Text>
        <Text style={ui.small}>{used.length ? 'Модули · ' + used.map(m => m.title).join(', ') : 'Без модуля'}</Text>
      </View>
    </View>}
    <View style={{ flexDirection: stacked ? 'column' : 'row', gap: 12 }}>
      <View style={!stacked && ui.grow}>
        <Input label="Название устройства" value={d.name} maxLength={isDrive(d) ? 26 : 32} selectTextOnFocus
          style={!d.name.trim() && { borderColor: c.red }} onChangeText={name => change({ ...d, name })} />
      </View>
      <View style={!stacked && ui.grow}>
        <Input label="Порт" value={d.port} maxLength={devicePortLength} autoCapitalize="none" spellCheck={false} selectTextOnFocus
          style={[small && d.port.length >= 32 && { fontSize: 13 }, portInvalid && { borderColor: c.red }]}
          onChangeText={port => change({ ...d, port })} />
      </View>
    </View>
    {d.kind === 'sensor' && <>
      <Input label="Единица измерения" placeholder="Например, кПа" value={d.unit} onChangeText={unit => change({ ...d, unit })} maxLength={10} />
      <Text style={ui.small}>Автоматические показания доступны на портах S1–S5.</Text>
    </>}
    {d.kind === 'servo' && <>
      <Row>
        <ServoInput label="Минимальный угол, °" value={d.min} invalid={badRange || !(d.min >= 0 && d.min < 360)}
          onChange={min => change({ ...d, min })} />
        <ServoInput label="Максимальный угол, °" value={d.max} invalid={badRange || !(d.max > 0 && d.max <= 360)}
          onChange={max => change({ ...d, max })} />
      </Row>
      <Row>
        <ServoInput label="Начальный угол, °" value={d.home} invalid={!badRange && !(d.home >= d.min && d.home <= d.max)}
          onChange={home => change({ ...d, home })} />
        <ServoInput label="Скорость, °/с" value={d.speed} invalid={!(d.speed >= 1 && d.speed <= 3600)}
          onChange={speed => change({ ...d, speed })} />
      </Row>
      <Text style={ui.small}>Используйте целые числа. Угол от 0 до 360°, скорость от 1 до 3.600 °/с. В программе можно задать скорость каждого поворота.</Text>
      {!!affected.length && <Text style={[ui.small, { color: c.accent }]}>
        Угол поворота в «{affected.join('», «')}» выходит за диапазон {d.min}–{d.max}°. Для запуска измените угол в программе или расширьте диапазон.
      </Text>}
    </>}
    {d.kind === 'encoder' && <EncoderConnection item={d} change={change} devices={devices} />}
    {d.kind === 'camera' && <VideoConnection item={d} change={change} />}
    {!adding && !!used.length && <Text style={ui.small}>Изменения применятся во всех разделах, где используется устройство.</Text>}
  </Dialog>;
}
