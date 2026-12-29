import { memo, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Expand } from 'lucide-react-native';
import { buttonGap, buttonGrid, buttonPadding, buttonSize, expandedButtonColumns } from '../buttonLayout';
import type { ButtonModule, CommandButton } from '../model';
import { Action, c, IconButton, ui } from '../ui';
import { Header, type PanelProps } from './Panel';

type Props = PanelProps<ButtonModule> & {
  height: number;
  full?: boolean;
  expand: (id: string) => void;
  locked: boolean;
  send: (moduleId: string, id: string) => boolean;
};

function CommandKey({ button, moduleId, edit, full, roomy, lines, locked, send }: Pick<Props, 'edit' | 'full' | 'locked' | 'send'> & {
  button: CommandButton; moduleId: string; roomy: boolean; lines: number;
}) {
  const [sent, setSent] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function press() {
    if (edit) {
      if (edit.configureButton) edit.configureButton(button.id);
      else edit.configure();
      return;
    }
    if (locked || !send(moduleId, button.id)) return;
    clearTimeout(timer.current);
    setSent(true);
    timer.current = setTimeout(() => setSent(false), 300);
  }

  return <Action label={edit ? 'Настроить кнопку · ' + button.title : button.title} tooltip={button.title}
    testID={'command-button-' + button.id} disabled={!edit && locked} onPress={press}
    style={[ui.grow, ui.center, { borderRadius: 11,
      backgroundColor: edit ? c.control : sent && !locked ? c.green : c.accent }, full && { paddingVertical: 12 }]}>
    <Text numberOfLines={full ? undefined : lines} adjustsFontSizeToFit minimumFontScale={0.85}
      style={[ui.label, { width: '100%', paddingHorizontal: 8, textAlign: 'center', fontSize: roomy ? 16 : 14,
        lineHeight: roomy ? 21 : 19, color: edit ? c.text : c.onAccent }]}>{button.title}</Text>
  </Action>;
}

export const CommandPanel = memo(function CommandPanel({ module: m, width, height, edit, full, expand, locked, send }: Props) {
  const count = m.buttons.length;
  const columns = full ? expandedButtonColumns(count, width) : buttonGrid(count, width, height).columns;
  const rows = Math.max(1, Math.ceil(count / columns));
  const lines = height >= buttonSize(count, columns).height + 21 * rows ? 3 : 2;
  const body = <View style={[{ gap: buttonGap }, !full && { flex: 1, alignSelf: 'center', width: '100%',
    maxWidth: columns * 340 + (columns - 1) * buttonGap, maxHeight: rows * 76 + (rows - 1) * buttonGap }]}>
    {Array.from({ length: rows }, (_, row) => {
      const buttons = m.buttons.slice(row * columns, (row + 1) * columns);
      return <View key={row} style={[{ flexDirection: 'row', gap: buttonGap }, full ? { minHeight: 56 } : ui.grow]}>
        {buttons.map(button => <CommandKey key={button.id} button={button} moduleId={m.id} full={full}
          edit={edit} roomy={width / columns >= 186} lines={lines} locked={locked} send={send} />)}
        {Array.from({ length: columns - buttons.length }, (_, i) => <View key={'gap:' + i} style={ui.grow} />)}
      </View>;
    })}
  </View>;
  if (full) return body;
  return <View style={ui.grow}>
    <Header edit={edit} width={width} module={m}>
      {!edit && <IconButton label={'Развернуть кнопки · ' + m.title} icon={Expand} size={17} onPress={() => expand(m.id)} />}
    </Header>
    <View style={[ui.grow, { justifyContent: 'center', paddingHorizontal: buttonPadding, paddingTop: 2, paddingBottom: buttonPadding }]}>
      {body}
    </View>
  </View>;
});
