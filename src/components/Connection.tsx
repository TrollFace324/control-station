import { useEffect, useRef, useState } from 'react';
import { Platform, Text, View, useWindowDimensions } from 'react-native';
import { Bluetooth, Cable, ChevronRight, Unplug, Wifi } from 'lucide-react-native';
import type { Controller, State } from '../controller';
import { format, type Board } from '../model';
import { SimulatorPanel } from './SimulatorPanel';
import { Action, Button, c, Dialog, Dot, Input, Segments, Toggle, ui } from '../ui';
import { defaults, type Peripheral, type Uuids } from '../connections/protocol';
import { bluetoothAvailable, connectBluetooth, scanBluetooth } from '../connections/bluetooth';
import { connectWebSocket, normalizeIds, type Session } from '../connections/link';

type Source = 'sim' | 'Wi-Fi' | 'BLE';

export function Connection({ controller, board, state, close }: {
  controller: Controller; board: Board; state: State; close: () => void;
}) {
  const [tab, setTab] = useState<Source>(state.link?.kind ?? 'sim');
  const [url, setUrl] = useState('');
  const [uuids, setUuids] = useState(defaults);
  const [devices, setDevices] = useState<Peripheral[]>([]);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const narrow = useWindowDimensions().width < 450;
  const job = useRef<AbortController | null>(null);
  const cancel = () => { job.current?.abort(); job.current = null; };
  useEffect(() => () => cancel(), []);
  function choose(v: Source) {
    cancel();
    setBusy('');
    setNotice('');
    setConfirmed(false);
    setTab(v);
  }
  async function begin(title: string, operation: (signal: AbortSignal) => Promise<Session | Peripheral[]>) {
    cancel();
    const task = new AbortController();
    job.current = task;
    setConfirmed(false);
    setNotice('');
    setBusy(title);
    try {
      const result = await operation(task.signal);
      if (task.signal.aborted) {
        if (!Array.isArray(result)) result.link.close();
        return;
      }
      if (Array.isArray(result)) {
        setDevices(result);
        if (!result.length) setNotice('Контроллер не выбран или не найден.');
      } else {
        controller.connect(result.link, result.first);
        job.current = null;
      }
    } catch (e) {
      if (!task.signal.aborted) setNotice(e instanceof Error ? e.message : 'Не удалось установить соединение.');
    } finally { if (!task.signal.aborted) setBusy(''); }
  }
  const editId = (key: keyof Uuids, value: string) => {
    setUuids(prev => ({ ...prev, [key]: value }));
    setNotice('');
    setDevices([]);
  };
  return <Dialog title="Источник данных" compactBody contentKey={tab} onClose={close} footer={<>
    {!!busy && <Button title="Отменить" tone="plain" onPress={() => choose(tab)} />}
    <Button title="Готово" onPress={close} />
  </>}>
    <Segments wide small={narrow} value={tab} onChange={choose} items={[
      { value: 'sim', title: 'Симулятор' }, { value: 'Wi-Fi', title: 'Wi-Fi', icon: Wifi }, { value: 'BLE', title: 'BLE', icon: Bluetooth },
    ]} />
    {state.fault && <Text style={ui.error}>{state.fault}</Text>}
    {tab === 'sim' && (state.link || state.fault) && <>
      <Text style={ui.body}>Вернуться к виртуальному роботу и обнулить его команды? Для разблокировки после потери связи потребуется отдельное нажатие.</Text>
      <Button title="Перейти в симулятор" icon={Unplug} onPress={() => { controller.simulate(); setConfirmed(false); }} />
    </>}
    {tab === 'sim' && !state.link && !state.fault && <SimulatorPanel controller={controller} board={board} state={state} />}
    {tab !== 'sim' && state.link && <>
      <View style={ui.inset}>
        <View style={ui.row}><Dot /><Text style={[ui.label, ui.grow]}>{state.link.kind} · {state.link.name}</Text></View>
        <Text style={ui.small}>{state.armed ? 'Телеметрия принимается. Передача команд включена.' : 'Телеметрия принимается. Команды заблокированы.'}</Text>
        <View style={[ui.row, ui.wrap]}>
          {Object.entries(state.data.encoders).map(([k, v]) => <Text style={[ui.label, { color: c.muted, maxWidth: '100%' }]} key={k}>{k} · {format(v)}</Text>)}
        </View>
        <Button label="Отключить и вернуться в симулятор" title={narrow ? 'Вернуться в симулятор' : 'Отключить и вернуться в симулятор'}
          icon={Unplug} tone="light" onPress={() => { controller.simulate(); choose('sim'); }} />
      </View>
      {state.link.canWrite ? <>
        <Text style={ui.label}>Передача команд на контроллер</Text>
        <Text style={ui.small}>Пакеты drive содержат dc в процентах и bldc в об/мин. Используйте только совместимую прошивку с автоматическим отключением приводов при пропаже пакетов. Программный «СТОП» не заменяет физический выключатель.</Text>
        {state.stop ? <Text style={ui.error}>Сначала снимите блокировку на панели.</Text> : <>
          <Toggle title="Протокол и отключение приводов проверены" value={confirmed} onChange={setConfirmed} />
          <Button title="Включить передачу команд" icon={Cable} disabled={!confirmed} onPress={() => {
            controller.arm();
            if (controller.snapshot().armed) close();
            else setNotice('Нет свежих данных с контроллера.');
          }} />
        </>}
      </> : <Text style={ui.small}>Доступно только чтение. Характеристика BLE с записью не найдена.</Text>}
    </>}
    {tab === 'Wi-Fi' && !state.link && <>
      <Text style={ui.body}>Для контроллера, который передаёт JSON через WebSocket. До отдельного включения управления пульт только слушает.</Text>
      <Input label="Адрес WebSocket" keyboardType="url" maxLength={1024} value={url} placeholder="ws://robot.local:8765"
        spellCheck={false} onChangeText={next => { setUrl(next); setNotice(''); }} editable={!busy} />
      <Button title="Подключиться по Wi-Fi" icon={Wifi} disabled={!!busy || !url.trim()} onPress={() =>
        void begin('Ожидание первого пакета…', signal => connectWebSocket(url, signal))} />
    </>}
    {tab === 'BLE' && !state.link && <>
      <Text style={ui.body}>Укажите UUID контроллера. По умолчанию выбран профиль Nordic UART с одним JSON-пакетом на строку. Пустое поле записи оставляет только приём.</Text>
      {(['service', 'notify', 'write'] as const).map(key =>
        <Input key={key} label={{ service: 'Сервис', notify: 'Уведомления от робота', write: 'Запись команд' }[key]}
          value={uuids[key]} spellCheck={false} onChangeText={v => editId(key, v)} editable={!busy} />)}
      {!bluetoothAvailable && <Text style={ui.error}>В этом браузере нет Web Bluetooth. Для Windows используйте Chrome или Edge на localhost.</Text>}
      <Button title={Platform.OS === 'web' ? 'Выбрать устройство' : 'Найти устройства'} icon={Bluetooth}
        disabled={!!busy || !bluetoothAvailable} onPress={() => void begin('Идёт поиск…', signal => scanBluetooth(normalizeIds(uuids), signal))} />
      {devices.map(device => <Action style={[ui.row, ui.inset]} key={device.id} label={'Подключить ' + device.name}
        disabled={!!busy} onPress={() => void begin('Ожидание первого пакета…', signal => connectBluetooth(device, normalizeIds(uuids), signal))}>
        <Bluetooth size={18} color={c.blue} /><Text style={[ui.label, ui.grow]}>{device.name}</Text>
        {device.rssi != null && <Text style={ui.small}>{device.rssi} dBm</Text>}<ChevronRight size={18} color={c.muted} />
      </Action>)}
    </>}
    {!!busy && <Text accessibilityLiveRegion="polite" style={[ui.label, { color: c.accent }]}>{busy}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={ui.error}>{notice}</Text>}
    {tab !== 'sim' && !state.link && <View style={ui.inset}>
      <Text style={ui.label}>Пример пакета телеметрии</Text>
      <Text selectable style={ui.small}>{'{"encoders":{"E1":120,"E2":124},"sensors":{"battery":12.5,"distance":84,"temperature":33}}'}</Text>
      <Text style={ui.small}>Передавайте полные показания не реже 5 раз в секунду. При отсутствии данных дольше 1,2 секунды пульт разрывает соединение.</Text>
    </View>}
  </Dialog>;
}
