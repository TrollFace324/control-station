import { useEffect, useRef, useState, type ComponentRef, type Ref } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { AlertCircle, ArrowLeft, ArrowRight, Check, Copy, List, Pencil, Plus, Trash2 } from 'lucide-react-native';
import type { ProgramScript } from '../../model';
import { Action, c, Dialog, IconButton, Input, ui } from '../../ui';

const tabGap = 5;

type Props = {
  programs: ProgramScript[]; index: number; title: string; width: number; errors: boolean[];
  titleRef: Ref<ComponentRef<typeof TextInput>>;
  select: (index: number) => void; rename: (name: string) => void;
  add: () => void; copy: () => void; remove: () => void; move: (offset: number) => void; showList: () => void;
};

export function ProgramTabs({ programs, index, title, titleRef, width, errors, select, rename, add, copy, remove, move, showList }: Props) {
  const stacked = width < 730;
  const wide = width >= 1000;
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewport = useRef(0);
  const [available, setAvailable] = useState(0);
  const [content, setContent] = useState(0);
  const widths = useRef(new Map<string, number>());
  const selected = programs[index]!.id;
  function reveal() {
    const size = widths.current.get(selected);
    if (!size || !viewport.current) return;
    // Moving a tab without resizing it does not trigger onLayout on web.
    // Calculate its offset from the current order and the measured widths.
    let x = 0;
    for (let i = 0; i < index; i++) {
      const w = widths.current.get(programs[i]!.id);
      if (!w) return;
      x += w + tabGap;
    }
    list.current?.scrollTo({ x: Math.max(0, x - (viewport.current - size) / 2), animated: false });
  }
  useEffect(() => { reveal(); }, [selected, index]);
  return <View style={[!stacked && ui.row, { backgroundColor: '#15181E', borderBottomWidth: 1, borderColor: c.line,
    paddingHorizontal: stacked ? 9 : 13, paddingVertical: 8, gap: stacked ? 6 : 12 }]}>
    <View style={[ui.row, !stacked && ui.grow, { height: 40 }]}>
      <View style={[ui.row, ui.grow]} onLayout={e => setAvailable(e.nativeEvent.layout.width)}>
        {available > 0 && content > available + 1 &&
          <IconButton label="Список программ" icon={List} size={19} filled onPress={showList} />}
        <ScrollView horizontal ref={list} style={ui.grow} contentContainerStyle={{ alignItems: 'center', gap: tabGap }}
          keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} testID="program-tabs"
          onLayout={e => { viewport.current = e.nativeEvent.layout.width; reveal(); }}
          onContentSizeChange={w => { setContent(w); reveal(); }}>
          {programs.map((program, i) => {
            const active = i === index;
            const name = program.title || 'Без названия';
            // Keep the number identifying a duplicate visible even when the
            // base title is longer than the tab (including on React Native Web).
            const suffix = name.length > 15 ? name.match(/ \(?\d{1,6}\)?$/)?.[0] : undefined;
            const text = { color: active ? c.accent : c.muted, fontSize: 13 };
            return <View key={program.id} onLayout={e => {
              widths.current.set(program.id, e.nativeEvent.layout.width);
              if (i <= index) reveal();
            }}>
              <Action label={'Выбрать программу · ' + name} tooltip={name} selected={active} onPress={() => select(i)}
                style={[ui.row, { height: 39, maxWidth: wide ? 208 : 165, borderRadius: 9, paddingHorizontal: 13,
                  gap: 7, backgroundColor: active ? c.tint : c.panel2, borderWidth: 1, borderColor: active ? '#98542F' : 'transparent' }]}>
                {errors[i] && <AlertCircle size={14} color={c.accent} />}
                <View style={[ui.row, { minWidth: 0, flexShrink: 1, gap: 0 }]}>
                  <Text numberOfLines={1} style={[ui.label, text, { minWidth: 0, flexShrink: 1 }]}>{suffix ? name.slice(0, -suffix.length) : name}</Text>
                  {!!suffix && <Text numberOfLines={1} style={[ui.label, text, { flexShrink: 0, marginLeft: 3 }]}>{suffix.trim()}</Text>}
                </View>
              </Action>
            </View>;
          })}
        </ScrollView>
      </View>
      <Action label="Добавить программу" tooltip="Добавить программу" onPress={add} style={[ui.row, ui.center, {
        minWidth: 40, height: 40, paddingHorizontal: wide ? 12 : 8, backgroundColor: c.control, borderRadius: 10, gap: 5 }]}>
        <Plus size={19} color={c.accent} />
        {wide && <Text style={[ui.label, { color: c.accent, fontSize: 13 }]}>Программа</Text>}
      </Action>
    </View>
    <View style={[ui.row, { gap: 4 }]}>
      {!stacked && <View style={{ width: 1, height: 27, backgroundColor: c.border, marginRight: 7 }} />}
      {width >= 1120 && <Text style={[ui.micro, { marginRight: 5 }]}>На кнопке</Text>}
      <View style={[ui.row, ui.input, stacked ? ui.grow : { width: wide ? 232 : 176 },
        { paddingHorizontal: 10, height: 40, marginRight: 3 }]}>
        <Pencil size={14} color={c.muted} />
        <TextInput ref={titleRef} key={selected} value={title} onChangeText={rename} selectTextOnFocus autoCorrect={false}
          placeholder="Название программы" placeholderTextColor={c.faint} accessibilityLabel="Название программы"
          maxLength={40} selectionColor={c.accent} keyboardAppearance="dark" returnKeyType="done"
          style={[ui.grow, ui.label, { height: 36, fontSize: 13, padding: 0 }]} />
      </View>
      {programs.length > 1 && <>
        <IconButton label="Сдвинуть программу влево" icon={ArrowLeft} disabled={!index} onPress={() => move(-1)} size={17} />
        <IconButton label="Сдвинуть программу вправо" icon={ArrowRight} disabled={index === programs.length - 1} onPress={() => move(1)} size={17} />
      </>}
      <IconButton label="Дублировать программу" icon={Copy} onPress={copy} size={17} filled />
      <IconButton label="Удалить программу" icon={Trash2} onPress={remove} disabled={programs.length === 1} color={c.red} size={17} />
    </View>
  </View>;
}

export function ProgramList({ programs, index, errors, select, close }: Pick<Props, 'programs' | 'index' | 'errors' | 'select'> & { close: () => void }) {
  const [query, setQuery] = useState('');
  const rows = programs.map((p, i) => ({ id: p.id, title: p.title || 'Без названия', i }))
    .filter(p => p.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <Dialog title="Программы" width={460} compactBody onClose={close}>
    {programs.length > 6 && <Input label="Поиск по названию" value={query} onChangeText={setQuery} />}
    {!rows.length && <Text style={ui.small}>Ничего не найдено</Text>}
    {rows.map(({ id, title, i }) => <Action key={id} label={'Открыть программу · ' + title} selected={i === index}
      style={[ui.row, ui.inset, { paddingVertical: 11 }, i === index && { borderColor: c.accent }]} onPress={() => select(i)}>
      {errors[i] && <AlertCircle size={16} color={c.accent} />}
      <Text style={[ui.label, ui.grow]}>{title}</Text>
      {i === index && <Check size={17} color={c.accent} />}
    </Action>)}
  </Dialog>;
}
