import { StyleSheet, Text, View } from 'react-native';
import type { ReactNode } from 'react';
import { Check, ChevronDown, Gamepad2, PencilRuler, Radio, Redo2, Square, Undo2, X } from 'lucide-react-native';
import { Action, c, Dot, fonts, IconButton, ui } from '../ui';
import type { State } from '../controller';
import { toolbarLayout } from '../toolbar';

interface Props {
  width: number; state: State; edit: boolean; devices: boolean; start: (devices: boolean) => void; save: () => void; cancel: () => void;
  undo?: () => void; redo?: () => void;
  openLink?: () => void; openSections?: () => void; stop: () => void; saving: boolean;
  deviceHeader?: ReactNode;
  children: (available: number) => ReactNode;
}

const modes = [
  { id: 'drive', title: 'Управление', icon: Gamepad2 },
  { id: 'edit', title: 'Редактор', icon: PencilRuler },
  { id: 'devices', title: 'Подключение', icon: Radio },
] as const;
type Mode = typeof modes[number]['id'];

function Modes({ width, active, onSelect, openSections }: {
  width: number; active: Mode; onSelect: (mode: Mode) => void; openSections?: () => void;
}) {
  const captions = width >= 212;
  const icons = width >= 340 || !captions;
  const tight = width < 236;
  const fontSize = width >= 362 ? 14 : width >= 264 ? 13 : tight ? 11.5 : 12;
  const letterSpacing = tight ? -0.2 : width < 250 ? -0.1 : 0;
  return <View style={[ss.modes, { width }, tight && { paddingHorizontal: 1 }]}>
    {modes.map(({ id, title, icon: Icon }) => {
      const selected = id === active;
      const color = selected ? c.accent : c.muted;
      const list = selected && id !== 'devices' ? openSections : undefined;
      return <Action key={id} label={title} tooltip={list ? 'Все разделы' : title} hint={list ? 'Открыть все разделы' : undefined}
        selected={selected} onPress={list ?? (() => onSelect(id))}
        style={[ss.mode, selected && ss.selected]}>
        {icons && <Icon size={16} color={color} strokeWidth={2.2} />}
        {captions && <Text numberOfLines={1} adjustsFontSizeToFit style={{ color, fontSize, letterSpacing, fontFamily: fonts.bold }}>{title}</Text>}
      </Action>;
    })}
  </View>;
}

export function TopBar({ width, state, edit, devices, deviceHeader, start, save, cancel, undo, redo, openLink, openSections, stop, saving, children }: Props) {
  const active = devices ? 'devices' : edit ? 'edit' : 'drive';
  const { inline, splitHistory, gap, icon, toolGap, showSave, showCancel, saveWidth, cancelWidth,
    stopWidth, sourceWidth, modesWidth, sectionsWidth } = toolbarLayout(width, active, !!openLink);
  const history = <View style={[ui.row, ss.history]}>
    <IconButton icon={Undo2} label="Отменить действие" disabled={saving || !undo} onPress={() => undo?.()}
      style={{ width: icon, height: 38 }} size={17} color={c.text} />
    <IconButton icon={Redo2} label="Повторить действие" disabled={saving || !redo} onPress={() => redo?.()}
      style={{ width: icon, height: 38 }} size={17} color={c.text} />
  </View>;
  const actions = devices ? deviceHeader : <View style={[ui.row, { gap: toolGap, justifyContent: 'flex-end' }]}>
    {edit ? <>
      {!splitHistory && history}
      <Action label="Отмена" tooltip="Отмена" disabled={saving} onPress={cancel} style={[ss.tool, { width: cancelWidth }]}>
        <X color={c.muted} size={18} />
        {showCancel && <Text style={[ss.text, { color: c.muted }]}>Отмена</Text>}
      </Action>
      <Action label={saving ? 'Сохранение…' : 'Сохранить'} tooltip="Сохранить" disabled={saving} onPress={save}
        style={[ss.tool, { width: saveWidth, backgroundColor: c.accent }]}>
        {(!saving || !showSave) && <Check size={showSave ? 17 : 20} color={c.onAccent} strokeWidth={2.5} />}
        {showSave && <Text style={[ss.text, { color: c.onAccent }]} numberOfLines={1}>{saving ? 'Сохранение…' : 'Сохранить'}</Text>}
      </Action>
    </> : <>
      {openLink && <Action label="Выбрать источник данных" tooltip="Выбрать источник данных" onPress={openLink}
        style={[ss.tool, { width: sourceWidth, backgroundColor: c.panel }]}>
        <Dot color={state.fault ? c.red : !state.link ? c.muted : state.armed ? c.green : c.accent} />
        {sourceWidth > 40 && <Text style={[ss.text, { flexShrink: 1 }]} numberOfLines={1}>
          {state.fault ? 'Нет связи' : state.link?.kind ?? 'Источник'}
        </Text>}
        <ChevronDown size={16} color={c.muted} />
      </Action>}
      {/* Keep the second-finger stop independent of the slider's responder. */}
      <View onTouchStart={stop}>
        <Action label="СТОП" onPress={() => { if (!state.stop) stop(); }} style={[ss.tool, ss.stop, { width: stopWidth }]}>
          {stopWidth >= 80 && <Square color="white" fill="white" size={14} strokeWidth={2.6} />}
          <Text style={ss.stopLabel}>СТОП</Text>
        </Action>
      </View>
    </>}
  </View>;

  return <View testID="station-toolbar" style={{ gap: 4 }}>
    <View style={[ss.line, { gap }]}>
      <Modes width={modesWidth} active={active} openSections={saving ? undefined : openSections} onSelect={mode => {
        if (mode === active || saving) return;
        if (mode === 'drive') save();
        else start(mode === 'devices');
      }} />
      {inline && !devices && children(sectionsWidth)}
      {actions}
    </View>
    {!inline && !devices && <View style={[ss.line, { gap }]}>
      {children(sectionsWidth)}
      {splitHistory && history}
    </View>}
  </View>;
}

const ss = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 44 },
  modes: { flexDirection: 'row', height: 44, gap: 2, padding: 3, borderRadius: 12, borderWidth: 1,
    borderColor: c.border, backgroundColor: '#13161B' },
  mode: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexGrow: 1, gap: 6, borderRadius: 8 },
  selected: { backgroundColor: c.tint, boxShadow: 'inset 0 0 0 1px #704029' },
  history: { gap: 0, borderRadius: 10, backgroundColor: c.panel },
  tool: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', height: 40, gap: 6, borderRadius: 10 },
  text: { fontSize: 13, fontFamily: fonts.bold, color: c.text },
  stop: { height: 44, gap: 8, backgroundColor: '#D53742' },
  stopLabel: { color: 'white', fontFamily: fonts.heavy, fontSize: 14, letterSpacing: 0.6 },
});
