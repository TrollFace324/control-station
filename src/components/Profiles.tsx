import { useMemo, useState } from 'react';
import { Platform, Text, TextInput, View, useWindowDimensions } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Check, Copy, Download, FileJson, FolderOpen, Layers, Plug, PanelsTopLeft } from 'lucide-react-native';
import { exportProfile, readProfile } from '../profile';
import { withDevices } from '../devices';
import { Button, c, Dialog, Segments, ui } from '../ui';

import type { Workspace } from '../sections';

function Contents({ panel }: { panel: Workspace }) {
  const parts = [
    { Icon: Plug, label: 'Устройства', value: panel.devices?.length ?? 0 },
    { Icon: PanelsTopLeft, label: 'Разделы', value: panel.sections.length },
    { Icon: Layers, label: 'Модули', value: panel.modules.length },
  ];
  return <View style={[ui.row, ui.inset, { padding: 10, gap: 0 }]}>
    {parts.map(({ Icon, label, value }, i) => <View key={label} style={[ui.grow, ui.center, {
      gap: 4, borderColor: c.border, borderLeftWidth: i ? 1 : 0 }]}>
      <View style={ui.row}><Icon size={16} color={c.accent} /><Text style={ui.num}>{value}</Text></View>
      <Text style={ui.micro}>{label}</Text>
    </View>)}
  </View>;
}

export function Profiles({ panel, close, load }: { panel: Workspace; close: () => void; load: (b: Workspace) => void }) {
  const [mode, setMode] = useState<'out' | 'in'>('out');
  const [json, setJson] = useState('');
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState<Workspace>();
  const exported = useMemo(() => exportProfile(panel), [panel]);
  const { width, height } = useWindowDimensions();
  const narrow = width < 440;
  const web = Platform.OS === 'web';
  const reset = () => { setStatus(''); setFailure(''); setPending(undefined); };
  const download = () => {
    const file = new Blob([exported], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.download = 'panel.json'; anchor.href = url; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };
  const preview = (value: string) => {
    setJson(value);
    reset();
    if (!value) return;
    try { setPending(withDevices(readProfile(value))); }
    catch (e) { setFailure(e instanceof Error ? e.message : 'Ошибка импорта.'); }
  };
  const upload = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const content = await file.text();
        preview(content);
        if (!content.trim()) setFailure('Файл пуст. Выберите файл с настройками панели.');
      } catch {
        preview('');
        setFailure('Не удалось прочитать файл.');
      }
    };
    input.click();
  };
  async function copy() {
    reset();
    try {
      const ok = await Clipboard.setStringAsync(exported);
      if (!ok) throw new Error();
      setStatus('Настройки скопированы.');
    } catch { setFailure('Выделите и скопируйте текст вручную.'); }
  }
  return <Dialog compactBody title="Перенос панели" contentKey={mode} onClose={close} footer={<>
    {!narrow && <Button title="Закрыть" onPress={close} tone="plain" />}
    {mode === 'in' ? <Button title="Загрузить в редактор" style={narrow && ui.grow} icon={Check} disabled={!pending} onPress={() => { if (pending) load(pending); }} />
      : <Button title="Скопировать" style={narrow && ui.grow} icon={Copy} onPress={copy} />}
  </>}>
    <Segments wide value={mode} items={[{ value: 'out', title: 'Экспорт' }, { value: 'in', title: 'Импорт' }]}
      onChange={v => { setMode(v); reset(); setJson(''); }} />
    {mode === 'out' ? <>
      <Contents panel={panel} />
      <Text style={ui.small}>В файл войдут настройки устройств, модули, программы, раскладка и стартовые позиции. Текущие показания и ход выполнения программ сохраняются только на время сеанса.</Text>
      {(panel.modules.some(m => m.kind === 'camera' && m.url) || panel.devices?.some(d => d.kind === 'camera' && d.url)) &&
        <Text style={[ui.small, { color: c.accent }]}>В настройках есть адрес камеры. Проверьте его перед передачей файла.</Text>}

      {web && <Button tone="light" title="Скачать panel.json" icon={Download} onPress={download} />}
    </> : <>
      <Text style={ui.body}>{web ? 'Откройте файл или вставьте код панели.' : 'Вставьте код панели.'} Импорт заменит черновик. Изменения вступят в силу после нажатия «Сохранить».</Text>
      {web && <Button tone="light" title="Открыть файл JSON" icon={FolderOpen} onPress={upload} />}
    </>}
    <View style={{ gap: 6 }}>
      <View style={ui.row}><FileJson size={15} color={c.muted} /><Text style={ui.small}>Код панели · JSON</Text></View>
      <TextInput key={mode} accessibilityLabel="Код панели" multiline autoCorrect={false} autoCapitalize="none" selectTextOnFocus={mode === 'out'}
        readOnly={mode === 'out'} spellCheck={false} keyboardAppearance="dark" selectionColor={c.accent}
        style={[ui.input, { height: Math.max(108, Math.min(196, height - 525)), textAlignVertical: 'top', paddingVertical: 10,
          fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 13, lineHeight: 18, color: '#D5DBE6' }]}
        value={mode === 'out' ? exported : json} placeholder="Вставьте JSON" placeholderTextColor={c.faint}
        onChangeText={value => { if (mode === 'in') preview(value); }} />
    </View>
    {!!failure && <Text style={ui.error}>{failure}</Text>}
    {!!status && <Text style={[ui.label, { color: c.green }]}>{status}</Text>}
    {pending && <>
      <Contents panel={pending} />
      <Text style={ui.small}>{pending.sections.map(s => s.title).join(', ')}</Text>
    </>}
  </Dialog>;
}
