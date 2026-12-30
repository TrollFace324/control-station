import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, Check, ChevronDown, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react-native';
import { currentSection, type Section, type Workspace } from '../sections';
import { sectionMenuLayout, sectionMenuOffset, type SectionAnchor } from '../toolbar';
import { Action, c, ui, useReducedMotion } from '../ui';
import { SectionOrder, type MoveSection } from './SectionOrder';

type MenuProps = {
  panel: Workspace;
  close: () => void;
  icon: (s: Section) => LucideIcon;
  onSelect: (id: string) => void;
  onEdit: (id: string, creating: boolean) => void;
  onDelete: (id: string) => void;
  onMove?: MoveSection;
};
type TriggerProps = MenuProps & {
  visible: boolean;
  toggle: () => void;
  layout?: () => void;
  width: number;
};

export function SectionDropdown({ visible, toggle, layout, width, ...menu }: TriggerProps) {
  const active = currentSection(menu.panel);
  const Icon = menu.icon(active);
  const host = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<SectionAnchor>();
  const screen = useWindowDimensions();
  const measure = useCallback(() => {
    host.current?.measureInWindow((x, y, w, h) => {
      if (w && h) setAnchor({ x, y, width: w, height: h });
    });
  }, []);
  useLayoutEffect(() => {
    if (visible) measure();
    else setAnchor(undefined);
  }, [visible, measure, width, screen.width, screen.height]);

  return <View style={{ width }} ref={host} collapsable={false} onLayout={visible ? measure : undefined}>
    <Action testID="section-dropdown" label={'Разделы · ' + active.title} tooltip={active.title} expanded={visible}
      hint={layout ? 'Открыть разделы. Удерживайте для выбора раскладки.' : 'Открыть разделы'}
      onPress={visible ? menu.close : toggle} onLongPress={layout}
      style={[ui.row, styles.trigger, visible && { borderColor: c.accent }, width < 164 && { paddingHorizontal: 8, gap: 4 }]}>
      {width >= 170 && <Icon size={17} color={c.accent} />}
      <Text style={[ui.grow, ui.label, { lineHeight: 17 }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.82}>
        {active.title}
      </Text>
      <ChevronDown size={18} color={visible ? c.accent : c.muted} style={{ transform: [{ rotate: visible ? '180deg' : '0deg' }] }} />
    </Action>
    {visible && anchor && <SectionMenu {...menu} anchor={anchor} />}
  </View>;
}

const actions = [
  { id: 'go', title: 'Перейти', icon: ArrowRight },
  { id: 'add', title: 'Добавить', icon: Plus },
  { id: 'rename', title: 'Переименовать', icon: Pencil },
  { id: 'delete', title: 'Удалить', icon: Trash2 },
] as const;

function SectionMenu({ panel, close, icon, onSelect, onEdit, onDelete, onMove, anchor }: MenuProps & { anchor: SectionAnchor }) {
  const { sections, active } = panel;
  const screen = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { left, top, width, rowHeight, rows, actionHeight, twoLines, iconsOnly } = sectionMenuLayout(anchor, screen, insets, sections.length);
  const [selected, select] = useState('');
  const [dragging, lock] = useState(false);
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const [scrollY] = useState(() => new Animated.Value(0));
  const [nativeBar, setNativeBar] = useState(false);
  const removed = useRef<number | null>(null);
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(reduced ? 1 : 0));
  const selectedIndex = sections.findIndex(s => s.id === selected);
  const viewHeight = rows * rowHeight;
  const scrollable = sections.length > rows;
  const thumb = Math.max(24, viewHeight * rows / sections.length);

  useLayoutEffect(() => {
    if (reduced) { progress.setValue(1); return; }
    const show = Animated.timing(progress, { toValue: 1, duration: 145, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' });
    show.start();
    return () => show.stop();
  }, [progress, reduced]);

  // Track the selected item by ID, even after moving it through several screens.
  const reveal = useCallback(() => {
    const index = selectedIndex >= 0 ? selectedIndex : removed.current ?? sections.findIndex(s => s.id === active);
    const y = sectionMenuOffset(index, sections.length, rows, rowHeight, offset.current);
    ref.current?.scrollTo({ y, animated: false });
    offset.current = y;
    scrollY.setValue(y);
    if (Platform.OS === 'web' && ref.current) {
      const el = ref.current as unknown as HTMLElement;
      setNativeBar(el.offsetWidth > el.clientWidth);
    }
  }, [active, sections, selectedIndex, rows, rowHeight, scrollY]);
  useLayoutEffect(() => {
    if (selectedIndex >= 0) reveal();
  }, [reveal, selectedIndex]);

  function perform(id: typeof actions[number]['id']) {
    if (selectedIndex < 0 || dragging) return;
    if (id === 'go') onSelect(selected);
    else if (id === 'delete') {
      if (sections.length < 2) return;
      // Stay at the deletion point even when the active screen is far away.
      removed.current = Math.min(selectedIndex, sections.length - 2);
      select('');
      onDelete(selected);
    } else onEdit(selected, id === 'add');
  }

  return <Modal transparent animationType="none" statusBarTranslucent onRequestClose={close}>
    <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.24)' }]} onPress={close} accessibilityLabel="Закрыть список разделов" />
    <Animated.View testID="section-menu" style={[styles.menu, { left, top, width, opacity: progress,
      transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-5, 0] }) }] }]}>
      <ScrollView ref={ref} testID="section-menu-list" onLayout={reveal} onContentSizeChange={reveal}
        scrollEnabled={scrollable && !dragging} showsVerticalScrollIndicator={scrollable && Platform.OS === 'web'}
        style={[styles.list, { height: viewHeight }, Platform.OS === 'web' && { ...{
          overscrollBehavior: 'contain', overflowAnchor: 'none', scrollSnapType: dragging ? 'none' : 'y mandatory',
        } }]}
        bounces={false} scrollsToTop={false} scrollEventThrottle={16}
        snapToInterval={dragging || Platform.OS === 'web' ? undefined : rowHeight} decelerationRate="fast"
        onScroll={event => {
          const y = event.nativeEvent.contentOffset.y;
          offset.current = y;
          scrollY.setValue(y);
          // Do not leave destructive actions enabled for a row hidden by a swipe.
          if (!dragging && selectedIndex >= 0 && ((selectedIndex + 1) * rowHeight <= y || selectedIndex * rowHeight >= y + viewHeight)) select('');
        }}>
        <SectionOrder items={sections} selected={selected} rowHeight={rowHeight} list={{ ref, offset, lock }}
          tap={s => select(s.id)} onMove={onMove && ((from, to) => { select(from); onMove(from, to); })}>
          {(s, moving) => {
            const Icon = icon(s);
            const picked = s.id === selected;
            const current = s.id === active;
            const long = s.title.length > 20 && width < 410;
            return <Action label={'Выбрать раздел · ' + s.title} testID={'section-option-' + s.id} tooltip={s.title} selected={picked}
              onPress={() => select(s.id)} style={[ui.row, ui.grow, styles.option,
                Platform.OS === 'web' && { ...{ touchAction: 'pan-y', userSelect: 'none', cursor: moving ? 'grabbing' : 'pointer' } }]}>
              {width >= 380 && <Icon size={17} color={picked || moving ? c.accent : c.muted} />}
              <Text style={[ui.label, ui.grow, { lineHeight: 18, ...(Platform.OS === 'web' && { overflowWrap: 'anywhere' }) },
                long && { fontSize: 12, lineHeight: 14 }]} numberOfLines={long ? 3 : 2} adjustsFontSizeToFit>{s.title}</Text>
              {current && <Text style={[ui.micro, { color: c.muted }]}>Открыт</Text>}
              {picked && <Check size={18} color={c.accent} strokeWidth={2.5} />}
            </Action>;
          }}
        </SectionOrder>
      </ScrollView>
      {scrollable && !nativeBar && <View pointerEvents="none" style={[styles.track, { height: viewHeight }]}>
        <Animated.View style={{ width: 4, height: thumb, borderRadius: 2, backgroundColor: c.faint,
          transform: [{ translateY: scrollY.interpolate({ inputRange: [0, (sections.length - rows) * rowHeight],
            outputRange: [0, viewHeight - thumb], extrapolate: 'clamp' }) }] }} />
      </View>}
      <View testID="section-actions" style={[ui.row, styles.footer, twoLines && ui.wrap]}>
        {actions.map(({ id, icon: Icon, title }) => {
          const disabled = selectedIndex < 0 || dragging || (id === 'delete' && sections.length === 1);
          const danger = id === 'delete', primary = id === 'go' && !disabled;
          const color = danger ? c.red : primary ? c.onAccent : c.text;
          return <Action key={id} testID={'section-' + id} label={title} tooltip={title} disabled={disabled}
            onPress={() => perform(id)} style={[ui.center, { height: actionHeight, borderRadius: 10,
              flexBasis: twoLines ? '46%' : 0, flexGrow: !twoLines && !iconsOnly && id === 'rename' ? 1.42 : 1,
              flexDirection: twoLines ? 'row' : 'column', gap: twoLines ? 6 : 3,
              backgroundColor: danger ? c.redBg : primary ? c.accent : c.control }]}>
            <Icon size={iconsOnly ? 20 : 17} color={color} strokeWidth={2.2} />
            {!iconsOnly && <Text numberOfLines={1} adjustsFontSizeToFit style={[ui.label, { fontSize: width < 340 ? 12 : 13, color }]}>{title}</Text>}
          </Action>;
        })}
      </View>
    </Animated.View>
  </Modal>;
}

const styles = StyleSheet.create({
  trigger: { height: 40, paddingHorizontal: 12, borderWidth: 1, borderRadius: 10, borderColor: c.border, backgroundColor: c.panel2 },
  menu: { position: 'absolute', backgroundColor: c.panel, borderRadius: 15, borderWidth: 1, borderColor: '#454C59',
    boxShadow: '0px 14px 38px rgba(0,0,0,0.45)' },
  list: { flexGrow: 0, flexShrink: 0, margin: 6 },
  track: { position: 'absolute', top: 6, right: 4, width: 4, borderRadius: 2, backgroundColor: c.border },
  option: { alignSelf: 'stretch', paddingRight: 12, borderRadius: 9, gap: 10 },
  footer: { padding: 8, borderTopWidth: 1, borderColor: c.border, gap: 6 },
});
