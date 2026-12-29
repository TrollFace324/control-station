import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Platform, type ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Check, Copy, Plus, Trash2 } from 'lucide-react-native';
import { newButton } from '../buttons';
import type { Board, ButtonModule, CommandButton } from '../model';
import { Action, Button, c, IconButton, ui } from '../ui';

type Props = {
  group: ButtonModule;
  board: Board;
  change: (module: ButtonModule) => void;
  scroll: RefObject<ComponentRef<typeof ScrollView> | null>;
  buttonId?: string;
};

const idWidth = 188;
const removeWidth = 42;

function CommandId({ id }: { id: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  useEffect(() => {
    if (status !== 'copied') return;
    const timeout = setTimeout(() => setStatus('idle'), 1300);
    return () => clearTimeout(timeout);
  }, [status]);

  const copy = async () => {
    try {
      setStatus(await Clipboard.setStringAsync(id) ? 'copied' : 'manual');
    } catch { setStatus('manual'); }
  };
  const copied = status === 'copied';
  const Icon = copied ? Check : Copy;
  const color = copied ? c.green : c.accent;
  const code = <Text selectable={status === 'manual'} style={{ color: copied ? c.green : c.text,
    fontSize: 14, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }}>{id}</Text>;

  if (status === 'manual') return <View style={[ui.center, { width: idWidth, gap: 3 }]}>
    {code}<Text style={ui.micro}>Выделите ID для копирования</Text>
  </View>;
  return <Action label={'Скопировать ID · ' + id} tooltip={copied ? 'Скопировано' : 'Скопировать ID'} onPress={copy}
    style={[ui.row, { width: idWidth, height: 44, paddingHorizontal: 13, justifyContent: 'space-between',
      borderRadius: 10, backgroundColor: copied ? c.green + '17' : c.control }]}>
    {code}
    <Icon color={color} size={17} />
  </Action>;
}

function ButtonRow({ button, index, rename, remove, reveal, narrow }: {
  button: CommandButton; index: number; rename: (name: string) => void; remove: () => void;
  reveal: (y: number) => boolean; narrow: boolean;
}) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  return <View onLayout={e => {
    if (reveal(e.nativeEvent.layout.y)) input.current?.focus();
  }} style={narrow ? { gap: 6 } : ui.row}>
    <TextInput ref={input} accessibilityLabel={'Название кнопки ' + (index + 1)} value={button.title}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} autoCorrect={false} selectTextOnFocus
      placeholder="Название кнопки" placeholderTextColor={c.faint} maxLength={40} onChangeText={rename}
      selectionColor={c.accent} keyboardAppearance="dark" returnKeyType="done"
      style={[ui.input, !narrow && ui.grow, focused && { borderColor: c.accent }, !button.title.trim() && { borderColor: c.red }]} />
    <View style={ui.split}>
      <CommandId id={button.id} />
      <IconButton label={'Удалить кнопку ' + (index + 1)} icon={Trash2} color={c.red} onPress={remove}
        style={{ width: removeWidth, height: 44 }} />
    </View>
  </View>;
}

export function ButtonEditor({ group, board, change, scroll, buttonId }: Props) {
  const narrow = useWindowDimensions().width < 510;
  const pending = useRef(buttonId);
  const { buttons } = group;
  const add = () => {
    const button = newButton(board, buttons);
    pending.current = button.id;
    change({ ...group, buttons: [...buttons, button] });
  };

  return <>
    {!!buttons.length && <View style={ui.row}>
      <Text style={[ui.small, ui.grow]}>{narrow ? 'Название кнопки и ID команды' : 'Название кнопки'}</Text>
      {!narrow && <Text style={[ui.small, { width: idWidth, marginRight: removeWidth + 8 }]}>ID команды</Text>}
    </View>}
    {buttons.map((button, index) => <ButtonRow key={button.id} button={button} index={index} narrow={narrow}
      reveal={y => {
        if (button.id !== pending.current) return false;
        pending.current = undefined;
        scroll.current?.scrollTo({ y: Math.max(0, y - 16), animated: false });
        return true;
      }}
      rename={title => change({ ...group, buttons: buttons.map(b => b.id === button.id ? { ...b, title } : b) })}
      remove={() => change({ ...group, buttons: buttons.filter(b => b.id !== button.id) })} />)}
    <Button title="Добавить кнопку" onPress={add} icon={Plus} tone="light" />
  </>;
}
