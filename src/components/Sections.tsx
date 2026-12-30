import { memo, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronDown, FileJson, LayoutDashboard, Layers, Map as MapIcon, Plus, SquarePlus, Video } from 'lucide-react-native';
import { Action, Button, c, Dialog, fonts, Input, ui } from '../ui';
import { blankSection, cardFor, currentSection, saveMenuSection, titleIssue, type Section, type Workspace } from '../sections';
import { icons, moduleColors } from './Panel';
import { SectionDropdown } from './SectionDropdown';
import type { MoveSection } from './SectionOrder';
import { SectionScroll } from './SectionScroll';
import { editorSectionLayout } from '../toolbar';
import type { Kind } from '../model';

function iconFor(section: Section, byId: Map<string, Kind>) {
  const kinds = new Set(section.cards.map(card => byId.get(card.id)));
  if (kinds.size && [...kinds].every(k => k === 'camera' || k === 'cameraInfo')) return Video;
  if (kinds.size === 1 && kinds.has('field')) return MapIcon;
  return LayoutDashboard;
}

// React Native Web doesn't implement adjustsFontSizeToFit. Use the actual
// line height to handle unusually wide names without shrinking ordinary ones.
function DriveTitle({ title, color }: { title: string; color: string }) {
  const [size, setSize] = useState(14);
  const web = Platform.OS === 'web';
  return <Text key={size} style={[ss.driveTitle, { color, fontSize: size, ...(web && { overflowWrap: 'anywhere', textWrap: 'balance' }) }]}
    adjustsFontSizeToFit minimumFontScale={0.75} numberOfLines={web ? undefined : 2}
    onLayout={web && size > 9 ? e => { if (e.nativeEvent.layout.height > 40) setSize(size - 1); } : undefined}>
    {title}
  </Text>;
}
interface NavProps {
  panel: Workspace;
  width: number;
  editing: boolean;
  tabRequest: number;
  menuOpen: boolean;
  onSelect: (id: string) => void;
  onMove?: MoveSection;
  onDelete: (id: string) => void;
  close: () => void;
  open: (what: 'sections' | 'profile' | 'gallery' | 'layout' | 'modules' | { sectionId: string; creating: boolean }) => void;
}

// Telemetry updates must not interrupt a swipe or a dragged row.
export const SectionBar = memo(function SectionBar({ panel, width, editing, tabRequest, onSelect, onMove, onDelete, menuOpen, open, close }: NavProps) {
  const active = currentSection(panel);
  const byId = useMemo(() => new Map(panel.modules.map(m => [m.id, m.kind])), [panel.modules]);
  const held = useRef(false);
  const longNames = useMemo(() => panel.sections.filter(s => s.title.length > 8).length * 2 > panel.sections.length,
    [panel.sections]);
  const showIcon = width >= (longNames ? 420 : 320);
  const { triggerWidth, profileWidth, moduleWidth, gap, profileTitle, moduleTitle, fullTitle } = editorSectionLayout(width);

  return <View style={[ss.nav, { width, gap: editing ? gap : 0 }]} testID="section-strip"
    onTouchStart={() => { held.current = false; }}
    onTouchEnd={event => {
      // A long press must not click through to the newly opened dialog.
      if (Platform.OS === 'web' && held.current) event.preventDefault();
    }}>
    {editing ? <>
      <SectionDropdown panel={panel} width={triggerWidth} visible={menuOpen} close={close} toggle={() => open('sections')}
        icon={section => iconFor(section, byId)} onSelect={onSelect} onMove={onMove} onDelete={onDelete}
        onEdit={(sectionId, creating) => open({ sectionId, creating })}
        layout={active.cards.length > 1 ? () => { held.current = true; open('layout'); } : undefined} />
      <Action label="Перенос панели" tooltip="Перенос панели" style={[ss.action, { width: profileWidth }]} onPress={() => open('profile')}>
        <FileJson size={17} color={c.muted} />
        {profileTitle && <Text style={ss.actionLabel}>Перенос панели</Text>}
      </Action>
      <Action label="Добавить модуль" tooltip="Добавить модуль" style={[ss.action, { width: moduleWidth, backgroundColor: c.control }]}
        onPress={() => open('gallery')}>
        {moduleTitle ? <><Plus size={17} color={c.accent} />
          <Text style={ss.actionLabel}>{fullTitle ? 'Добавить модуль' : 'Модуль'}</Text></> : <SquarePlus size={19} color={c.accent} />}
      </Action>
    </> : <SectionScroll key={showIcon ? 'icons' : 'labels'} width={width} selected={active.id} tabRequest={tabRequest} sections={panel.sections}>
      {(section, slot) => {
        const picked = section === active;
        const hasTools = picked && section.cards.length > 1;
        const color = picked ? c.text : c.muted;
        const Icon = iconFor(section, byId);
        return <Action tooltip={section.title} testID={'section-' + section.id} label={'Раздел · ' + section.title} selected={picked}
          onPress={() => { if (slot.canPress()) picked ? slot.reveal() : onSelect(section.id); }}
          onLongPress={hasTools ? () => { if (slot.canPress()) { held.current = true; open('modules'); } } : undefined}
          hint={hasTools ? 'Удерживайте для списка модулей' : undefined}
          style={[ss.tab, { minWidth: Math.min(68, width), maxWidth: slot.width, flexShrink: 0, paddingHorizontal: showIcon ? 12 : 7 },
            picked && ss.active, slot.scrollable && Platform.OS === 'web' && { ...{ cursor: 'grab', touchAction: 'pan-x', userSelect: 'none' } }]}>
          {showIcon && <Icon size={16} color={picked ? c.accent : color} strokeWidth={2} style={{ flexShrink: 0 }} />}
          <DriveTitle key={slot.width} title={section.title} color={color} />
        </Action>;
      }}
    </SectionScroll>}
  </View>;
});

export function SectionList({ panel, select, close, stop }: {
  panel: Workspace; select: (id: string) => void; close: () => void; stop?: () => void;
}) {
  const byId = new Map(panel.modules.map(m => [m.id, m.kind]));
  const [query, search] = useState('');
  const term = query.trim().toLowerCase();
  const matching = term ? panel.sections.filter(s => s.title.toLowerCase().includes(term)) : panel.sections;
  return <Dialog title="Все разделы" width={465} onClose={close}
    footer={stop && <Button title="СТОП" tone="danger" onPress={stop} />}>
    {panel.sections.length > 7 && <Input label="Найти раздел" placeholder="Название раздела" value={query} onChangeText={search} />}
    {!matching.length && <Text style={ui.small}>Совпадений нет. Измените запрос.</Text>}
    {matching.map(s => {
      const Icon = iconFor(s, byId);
      return <Action label={'Открыть · ' + s.title} key={s.id} selected={s.id === panel.active}
        onPress={() => select(s.id)} style={[ui.inset, ui.row, s.id === panel.active && { borderColor: '#805132', backgroundColor: c.tint }]}>
        <Icon color={c.muted} size={19} />
        <Text style={[ui.label, ui.grow]}>{s.title}</Text>
        <Layers size={15} color={c.muted} /><Text style={ui.micro}>{s.cards.length}</Text>
        {s.id === panel.active && <Check size={19} color={c.accent} />}
      </Action>;
    })}
  </Dialog>;
}

export function SectionEditor({ panel, sectionId, creating, save, close }: {
  panel: Workspace; sectionId: string; creating: boolean; save: (value: Workspace) => void; close: () => void;
}) {
  const [original] = useState(() => creating ? blankSection(panel) : panel.sections.find(s => s.id === sectionId)!);
  const [section, setSection] = useState(original);
  const [showModules, setShowModules] = useState(creating);
  const issue = titleIssue(panel, section);
  const submit = () => { if (!issue) save(saveMenuSection(panel, sectionId, section)); };
  return <Dialog compactBody title={creating ? 'Новый раздел' : 'Переименовать раздел'} width={585} onClose={close}
    footer={<>
      <View style={ui.grow} />
      <Button title="Отмена" tone="plain" onPress={close} />
      <Button title={creating ? 'Создать' : 'Применить'} icon={Check} disabled={!!issue} onPress={submit} />
    </>}>
    <Input label="Название раздела" placeholder="Например, Диагностика" autoFocus selectTextOnFocus maxLength={32}
      returnKeyType="done" onSubmitEditing={submit} value={section.title} onChangeText={title => setSection(prev => ({ ...prev, title }))} />
    {!!issue && !!section.title && <Text style={ui.error}>{issue}</Text>}
    {panel.modules.length > 0 && <>
      <View style={ui.separator} />
      <Action label="Модули на экране" expanded={showModules} style={[ui.row, { minHeight: 36 }]} onPress={() => setShowModules(!showModules)}>
        <Text style={[ui.label, ui.grow]}>Модули на экране</Text>
        <Text style={ui.small}>{section.cards.length} из {panel.modules.length}</Text>
        <ChevronDown size={17} color={c.muted} style={{ transform: [{ rotate: showModules ? '180deg' : '0deg' }] }} />
      </Action>
    </>}
    {showModules && panel.modules.length > 0 && <>
      <Text style={ui.small}>{creating ? 'Можно оставить экран пустым или выбрать готовые модули. ' : ''}У модуля общие настройки во всех разделах. Размер и положение зависят от раздела.</Text>
      <View style={[ui.row, ui.wrap, { gap: 9 }]}>
        {panel.modules.map(m => {
          const picked = section.cards.some(card => card.id === m.id);
          const Icon = icons[m.kind];
          const toggle = () => setSection({
            ...section, cards: picked ? section.cards.filter(c => c.id !== m.id) :
              [...section.cards, original.cards.find(c => c.id === m.id) ?? cardFor(m)],
          });
          return <Action key={m.id} label={'В разделе · ' + m.title} onPress={toggle} selected={picked}
            style={[ui.row, { padding: 13, borderRadius: 10, borderWidth: 1, borderColor: picked ? '#B76635' : c.border,
              backgroundColor: picked ? c.tint : c.ground, flexBasis: '47%', flexGrow: 1, minWidth: 190 }]}>
            <Icon color={picked ? c.accent : moduleColors[m.kind]} size={18} />
            <Text style={[ui.label, ui.grow]} numberOfLines={2}>{m.title}</Text>
            {picked && <Check color={c.accent} size={18} />}
          </Action>;
        })}
      </View>
    </>}
  </Dialog>;
}
const ss = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', height: 44 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 40, gap: 6, borderRadius: 10 },
  actionLabel: { fontFamily: fonts.bold, fontSize: 13, color: c.text },
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderBottomWidth: 2, borderColor: 'transparent', flexShrink: 1 },
  driveTitle: { minWidth: 0, flexShrink: 1, fontFamily: fonts.bold, lineHeight: 18, textAlign: 'center' },
  active: { borderColor: c.accent },
});
