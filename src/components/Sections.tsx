import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Platform, StyleSheet, Text, View, type ScrollView } from 'react-native';
import { ArrowLeft, ArrowRight, Check, FileJson, LayoutDashboard, Layers, Map as MapIcon, MoreHorizontal, Pencil, Plus, SquarePlus, Trash2, Video } from 'lucide-react-native';
import { Action, Button, c, Dialog, fonts, IconButton, Input, ui } from '../ui';
import { blankSection, cardFor, currentSection, putSection, removeSection, titleIssue, type Section, type Workspace } from '../sections';
import { icons, moduleColors } from './Panel';
import { PagedSectionOrder, SectionOrder, type MoveSection } from './SectionOrder';
import { SectionPager, SectionScroll, type DriveTabSlot } from './SectionScroll';
import { revealSectionStart, sectionLayout, tabGap } from '../toolbar';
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
  onSelect: (id: string) => void;
  onMove?: MoveSection;
  open: (what: 'new' | 'change' | 'profile' | 'gallery' | 'layout' | 'modules') => void;
}

// Switching modes while a finger is down can remove the touched arrow. Its
// touchend still reaches the old element, but a synthetic click would land
// on the new control occupying the same spot.
function cancelDetachedTap(event: Event) {
  if (!(event.currentTarget as Element).isConnected) event.preventDefault();
}

// Telemetry refreshes the board several times a second. Keep a long tab strip
// independent of those updates while the user is scrolling.
export const SectionBar = memo(function SectionBar({ panel, width, editing, tabRequest, onSelect, onMove, open }: NavProps) {
  const active = currentSection(panel);
  const byId = useMemo(() => new Map(panel.modules.map(m => [m.id, m.kind])), [panel.modules]);
  const held = useRef(false);
  const [more, setMore] = useState(false);
  const longNames = useMemo(() => panel.sections.filter(s => s.title.length > 8).length * 2 > panel.sections.length,
    [panel.sections]);
  const { tuckPencil, tool, gap, actionGap, addTitle, profileTitle, moduleTitle, fullTitle, addWidth, profileWidth,
    moduleWidth, arrows, tabRoom, take } = sectionLayout(width, editing, panel.sections.length, longNames);
  const index = panel.sections.indexOf(active);
  const count = panel.sections.length;
  const [offset, setOffset] = useState(() => revealSectionStart(0, index, take, count));
  const placing = useRef(false);
  const start = arrows ? Math.min(offset, count - take) : 0;
  const step = useCallback((by: number) => {
    setOffset(value => Math.max(0, Math.min(count - take, value + by)));
  }, [count, take]);
  useLayoutEffect(() => {
    // Dropping another tab across the active one also changes its index.
    // Keep the drop in view instead of jumping back to the active tab.
    if (!placing.current) setOffset(value => arrows ? revealSectionStart(value, index, take, count) : 0);
  }, [arrows, width, index, active.id, count, take, tabRequest]);
  useLayoutEffect(() => { placing.current = false; });
  const movePaged = (from: number, to: number, first: number) => {
    placing.current = true;
    setOffset(first);
    onMove?.(panel.sections[from]!.id, panel.sections[to]!.id);
  };
  const draggable = editing && !!onMove && count > 1;
  const tap = (section: Section) => { if (section !== active) onSelect(section.id); };
  const hold = (section: Section) => {
    if (section !== active || section.cards.length < 2) return false;
    held.current = true;
    open(editing ? 'layout' : 'modules');
    return true;
  };

  const available = tabRoom - (take - 1) * tabGap;
  const tabWidth = !editing ? tabRoom : arrows ? available / take : Math.floor(available / take);
  const showIcon = editing ? tabWidth >= (longNames ? 136 : 88) : tabRoom >= (longNames ? 420 : 320);
  const short = editing && !arrows ? panel.sections.filter(s => s.title.length <= 3).length : 0;
  const shortWidth = Math.min(tabWidth, showIcon ? 82 : 48);
  const otherWidth = Math.min(196, Math.floor((available - short * shortWidth) / Math.max(1, take - short)));
  const small = tabWidth < 64;
  const side = small ? 3 : arrows && tabWidth < 94 ? 4 : !showIcon ? 7 : tabWidth < 105 ? 8 : 12;
  const iconStyle = { width: tool, height: 40 };

  function renderTab(section: Section, moving: boolean, activate?: () => void,
    { slot, position }: { slot?: DriveTabSlot; position?: number } = {}) {
    const picked = section === active;
    const hasTools = picked && section.cards.length > 1;
    const color = picked || moving ? c.text : c.muted;
    const Icon = iconFor(section, byId);
    const maxWidth = section.title.length <= 3 ? shortWidth : otherWidth;
    // In drive mode the title sets the tab width. Only the editor needs
    // fixed slots so that its drag targets and arrows stay in place.
    const size = slot ? { minWidth: Math.min(68, tabRoom), maxWidth: slot.width, flexShrink: 0 }
      : arrows ? { width: tabWidth } : { minWidth: Math.min(maxWidth, 56), maxWidth };
    const face = [ss.tab, size, { paddingHorizontal: side }, picked && ss.active];
    const contents = <>
      {showIcon && <Icon size={16} color={picked ? c.accent : color} strokeWidth={2} style={{ flexShrink: 0 }} />}
      {editing ? <View style={{ flexShrink: 1, alignItems: 'center' }}>
        <Text style={{ color, fontFamily: fonts.bold, fontSize: small ? 12 : tabWidth < 116 ? 13 : 14, maxWidth: '100%' }}
          numberOfLines={1}>{section.title}</Text>
        {position !== undefined && <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
          style={{ color: c.accent, fontFamily: fonts.bold, fontSize: 11, lineHeight: 14 }}>{position} из {count}</Text>}
      </View> :
        <DriveTitle key={slot?.width} title={section.title} color={color} />}
    </>;
    if (!activate) return <View aria-hidden importantForAccessibility="no-hide-descendants" style={face}>{contents}</View>;
    return <Action key={section.id} tooltip={section.title} testID={'section-' + section.id} label={'Раздел · ' + section.title} selected={picked}
      onPress={() => { if (!slot || slot.canPress()) activate(); }}
      onLongPress={hasTools ? () => { if (!slot || slot.canPress()) hold(section); } : undefined}
      hint={draggable ? 'Перетащите для изменения порядка.' + (hasTools ? ' Удерживайте для выбора раскладки.' : '')
        : hasTools ? (editing ? 'Удерживайте для выбора раскладки' : 'Удерживайте для списка модулей') : undefined}
      style={[face, moving && ss.moving,
        draggable && Platform.OS === 'web' && { ...{ cursor: moving ? 'grabbing' : 'grab', touchAction: 'none', userSelect: 'none' } },
        slot?.scrollable && Platform.OS === 'web' && { ...{ cursor: 'grab', touchAction: 'pan-x', userSelect: 'none' } }]}>
      {contents}
    </Action>;
  }
  const tabs = !editing ? <SectionScroll key={showIcon ? 'icons' : 'labels'} width={tabRoom} selected={active.id} tabRequest={tabRequest} sections={panel.sections}>
    {(section, slot) => renderTab(section, false, section === active ? slot.reveal : () => tap(section), { slot })}
  </SectionScroll> : <SectionOrder items={panel.sections} onMove={onMove} tap={tap} hold={hold}>{renderTab}</SectionOrder>;
  return <View style={[ss.nav, { width, gap }]} testID="section-strip"
    onTouchStart={event => {
      held.current = false;
      if (arrows && Platform.OS === 'web') {
        const target = event.target as unknown as Element;
        target.addEventListener('touchend', cancelDetachedTap, { once: true, passive: false });
      }
    }}
    onTouchEnd={event => {
      // The browser would otherwise click through to the newly opened dialog.
      if (Platform.OS === 'web' && held.current) event.preventDefault();
    }}>
    <View style={[ui.row, ui.grow, { gap: tabGap }]}>
      {arrows ? <SectionPager key={count} start={start} take={take} count={count} active={index} width={tabRoom} tool={tool} step={step}
        preview={i => renderTab(panel.sections[i]!, false)}>
        {strip => <PagedSectionOrder strip={strip} items={panel.sections} onMove={onMove ? movePaged : undefined}
          tap={tap} hold={hold}>{renderTab}</PagedSectionOrder>}
      </SectionPager> : tabs}
      {editing && !tuckPencil && <IconButton label="Настроить раздел" style={iconStyle} icon={Pencil} color={c.muted} size={16} onPress={() => open('change')} />}
      {editing && <Action label="Добавить раздел" tooltip="Добавить раздел" style={[ss.action, { width: addWidth }]}
        onPress={() => open('new')}>
        <Plus size={19} color={c.muted} />
        {addTitle && <Text style={ss.actionLabel}>Раздел</Text>}
      </Action>}
    </View>
    {editing && <View style={[ui.row, { gap: actionGap }]}>
      {tuckPencil ? <IconButton icon={MoreHorizontal} label="Действия с панелью" style={iconStyle} color={c.text} onPress={() => setMore(true)} />
        : <Action label="Перенос панели" tooltip="Перенос панели" style={[ss.action, { width: profileWidth }]} onPress={() => open('profile')}>
          <FileJson size={17} color={c.muted} />
          {profileTitle && <Text style={ss.actionLabel}>Перенос панели</Text>}
        </Action>}
      <Action label="Добавить модуль" tooltip="Добавить модуль" style={[ss.action, { width: moduleWidth, backgroundColor: c.control }]}
        onPress={() => open('gallery')}>
        {moduleTitle ? <><Plus size={17} color={c.accent} />
          <Text style={ss.actionLabel}>{fullTitle ? 'Добавить модуль' : 'Модуль'}</Text></> : <SquarePlus size={19} color={c.accent} />}
      </Action>
    </View>}
    {more && editing && <Dialog title="Действия с панелью" width={435} onClose={() => setMore(false)}>
      <Button title="Настроить раздел" icon={Pencil} tone="light" onPress={() => { setMore(false); open('change'); }} />
      <Button title="Перенос панели" icon={FileJson} tone="light" onPress={() => { setMore(false); open('profile'); }} />
    </Dialog>}
  </View>;
});

export function SectionList({ panel, select, close, onMove, stop }: {
  panel: Workspace; select: (id: string) => void; close: () => void; onMove?: MoveSection; stop?: () => void;
}) {
  const byId = new Map(panel.modules.map(m => [m.id, m.kind]));
  const [query, search] = useState('');
  const [dragging, lock] = useState(false);
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const term = query.trim().toLowerCase();
  const matching = term ? panel.sections.filter(s => s.title.toLowerCase().includes(term)) : panel.sections;
  const reorder = !term && panel.sections.length > 1 ? onMove : undefined;
  return <Dialog title="Все разделы" width={465} onClose={close} scrollRef={ref} scrollEnabled={!dragging}
    footer={stop && <Button title="СТОП" tone="danger" onPress={stop} />}
    onScroll={e => { offset.current = e.nativeEvent.contentOffset.y; }}>
    {panel.sections.length > 7 && <Input label="Найти раздел" placeholder="Название раздела" value={query} onChangeText={search} />}
    {!matching.length && <Text style={ui.small}>Совпадений нет. Измените запрос.</Text>}
    <SectionOrder items={matching} onMove={reorder} list={{ ref, offset, lock }}>{(s, moving) => {
      const Icon = iconFor(s, byId);
      return <Action label={'Открыть · ' + s.title} key={s.id} selected={s.id === panel.active}
        onPress={() => select(s.id)} style={[ui.inset, ui.row, !!reorder && { flex: 1, minHeight: 50 },
          s.id === panel.active && { borderColor: '#805132', backgroundColor: c.tint }, moving && { borderColor: c.accent }]}>
        <Icon color={c.muted} size={19} />
        <Text style={[ui.label, ui.grow]}>{s.title}</Text>
        <Layers size={15} color={c.muted} /><Text style={ui.micro}>{s.cards.length}</Text>
        {s.id === panel.active && <Check size={19} color={c.accent} />}
      </Action>;
    }}</SectionOrder>
  </Dialog>;
}

export function SectionEditor({ panel, creating, save, close }: {
  panel: Workspace; creating: boolean; save: (value: Workspace) => void; close: () => void;
}) {
  const [original] = useState(() => creating ? blankSection(panel) : currentSection(panel));
  const [section, setSection] = useState(original);
  const [position, setPosition] = useState(creating ? panel.sections.length : panel.sections.indexOf(original));
  const limit = panel.sections.length + (creating ? 1 : 0);
  const issue = titleIssue(panel, section);
  return <Dialog compactBody title={creating ? 'Новый раздел' : 'Настройки раздела'} width={585} onClose={close}
    footer={<>
      {!creating && limit > 1 && <IconButton label="Удалить раздел" icon={Trash2} color={c.red}
        onPress={() => save(removeSection(panel, original.id))} />}
      <View style={ui.grow} />
      <Button title="Отмена" tone="plain" onPress={close} />
      <Button title={creating ? 'Создать' : 'Применить'} icon={Check} disabled={!!issue}
        onPress={() => save(putSection(panel, section, position))} />
    </>}>
    <Input label="Название раздела" placeholder="Например, Диагностика" autoFocus={creating} maxLength={32}
      value={section.title} onChangeText={title => setSection(prev => ({ ...prev, title }))} />
    {!!issue && !!section.title && <Text style={ui.error}>{issue}</Text>}
    {limit > 1 && <View style={ui.split}>
      <Text style={[ui.label, ui.grow]}>Позиция вкладки</Text>
      <View style={ui.row}>
        <IconButton label="Переместить раздел влево" icon={ArrowLeft} disabled={!position} filled onPress={() => setPosition(position - 1)} />
        <Text style={[ui.label, { minWidth: 48, textAlign: 'center' }]}>{position + 1} из {limit}</Text>
        <IconButton label="Переместить раздел вправо" icon={ArrowRight} disabled={position >= limit - 1} filled onPress={() => setPosition(position + 1)} />
      </View>
    </View>}
    <View style={ui.separator} />
    <View style={ui.split}>
      <Text style={[ui.title, ui.grow]}>Модули на экране</Text>
      <Text style={ui.small}>{section.cards.length} из {panel.modules.length}</Text>
    </View>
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
  </Dialog>;
}
const ss = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', height: 44 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 40, gap: 6, borderRadius: 10 },
  actionLabel: { fontFamily: fonts.bold, fontSize: 13, color: c.text },
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderBottomWidth: 2, borderColor: 'transparent', flexShrink: 1 },
  driveTitle: { minWidth: 0, flexShrink: 1, fontFamily: fonts.bold, lineHeight: 18, textAlign: 'center' },
  active: { borderColor: c.accent },
  moving: { borderRadius: 9, borderColor: c.accent, backgroundColor: c.tint },
});
