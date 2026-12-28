import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Check, ChevronDown, ChevronRight, CircleGauge, LayoutGrid, Plug, Plus, Radio, Search, Unplug, X } from 'lucide-react-native';
import { cameraSources, format, type Board } from '../model';
import { deviceGroups, deviceKinds, deviceModules, deviceNames, isEncoder, portLabel, suggestDevice, type Device, type DeviceKind } from '../devices';
import { Action, Button, c, Dialog, Dot, IconButton, ui } from '../ui';
import type { Workspace } from '../sections';
import { inlineDeviceWidth, inlineToolbarWidth } from '../toolbar';
import { icons, ModuleIcon } from './Panel';
import { linkStatus, RobotLink, type DemoSession } from './RobotLink';

export const deviceIcons = { dc: icons.dc, bldc: icons.bldc, servo: icons.servo, sensor: icons.sensors, encoder: CircleGauge, camera: icons.camera };
const filterNames = { all: 'Все устройства', ...deviceGroups, free: 'Без модуля' };
const filters = ['all', ...deviceKinds, 'free'] as const;
type Filter = typeof filters[number];

export function matchesSearch(query: string, ...fields: string[]) {
  if (!query.trim()) return true;
  const text = fields.join(' ').toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every(word => text.includes(word));
}

export function DeviceSearch({ value, onChange, label, placeholder = 'Название или порт', inline }: {
  value: string; onChange: (value: string) => void; label: string; placeholder?: string; inline?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return <View style={[ui.row, styles.search, inline ? styles.inlineSearch : styles.searchBox, focused && { borderColor: c.accent }]}>
    <Search color={focused ? c.accent : c.muted} size={18} />
    <TextInput value={value} onChangeText={onChange} autoCorrect={false} autoCapitalize="none" maxLength={100}
      accessibilityLabel={label} placeholder={placeholder} returnKeyType="search" spellCheck={false}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      placeholderTextColor={c.faint} keyboardAppearance="dark" selectionColor={c.accent}
      style={[ui.body, ui.grow, { height: 44, paddingHorizontal: 4 }]} />
    {!!value && <IconButton label="Очистить поиск" onPress={() => onChange('')} icon={X} size={17} style={styles.clear} />}
  </View>;
}

export function DeviceIcon({ kind, size = 39 }: { kind: DeviceKind; size?: number }) {
  if (kind !== 'encoder') return <ModuleIcon kind={kind === 'sensor' ? 'sensors' : kind} size={size} />;
  return <View style={[ui.center, { width: size, height: size, borderRadius: 10, backgroundColor: c.accent + '1B' }]}>
    <CircleGauge color={c.accent} size={size * 0.58} />
  </View>;
}

function FilterItem({ item, count, active, onPress }: {
  item: Filter; count: number; active: boolean; onPress: () => void;
}) {
  const Icon = item === 'all' ? LayoutGrid : item === 'free' ? Unplug : deviceIcons[item];
  const color = active ? c.accent : c.muted;
  return <Action label={'Фильтр · ' + filterNames[item]} onPress={onPress} selected={active}
    style={[ui.row, styles.filter, active && styles.selected]}>
    <Icon size={18} color={color} />
    <Text numberOfLines={1} style={[ui.label, ui.grow, { color }]}>{filterNames[item]}</Text>
    <Text style={[ui.micro, { color, minWidth: 13, textAlign: 'right' }]}>{count}</Text>
  </Action>;
}

function Entry({ device, modules, devices, open, small, tiny }: {
  device: Device; modules: Board; devices: Device[]; open: () => void; small: boolean; tiny: boolean;
}) {
  const target = modules.map(m => m.title).join(', ');
  const longPort = small && device.port.length > 8;
  const port = <View style={styles.port}>
    <Text style={[ui.label, { fontSize: 13 }]}>{device.port}</Text>
  </View>;
  const motor = isEncoder(device) && devices.find(d => d.id === device.motorId);
  const info = device.kind === 'camera' ? (device.name !== cameraSources[device.source] ? cameraSources[device.source] : '') : motor ? 'Мотор ' + motor.port
    : device.kind === 'servo' ? device.min + '–' + device.max + '° · ' + format(device.speed) + '\u00A0°/с'
    : device.kind === 'sensor' && device.unit ? device.unit : '';
  return <Action testID={'device-row-' + device.id} label={'Настроить устройство · ' + portLabel(device)} onPress={open}
    style={[ui.row, styles.entry, small && { paddingHorizontal: 12, gap: 9 }]}>
    {!tiny && <DeviceIcon kind={device.kind} size={small ? 35 : 40} />}
    <View style={[ui.grow, { gap: 2 }]}>
      <Text style={ui.label} numberOfLines={2}>{device.name}</Text>
      {longPort && port}
      <Text style={ui.small} numberOfLines={2}>{deviceNames[device.kind]}{info ? ' · ' + info : ''}</Text>
      {small && <Text style={[ui.micro, { color: target ? c.green : c.faint }]} numberOfLines={2}>{target || 'Без модуля'}</Text>}
    </View>
    {!longPort && <View style={{ width: small ? '25%' : '21%', alignItems: 'flex-start' }}>{port}</View>}
    {!small && <View style={[ui.row, { width: '31%', gap: 9 }]}>
      <Dot color={target ? c.green : c.faint} size={7} />
      <Text style={[ui.small, ui.grow, target ? { color: c.text } : { color: c.muted }]} numberOfLines={2}>{target || 'Без модуля'}</Text>
    </View>}
    <ChevronRight color={c.muted} size={17} />
  </Action>;
}

export function DeviceList({ panel, width, open, renderNavigation, session }: {
  panel: Workspace; width: number; open: (device: Device) => void;
  renderNavigation: (header?: ReactNode) => ReactNode;
  session?: DemoSession;
}) {
  const devices = panel.devices ?? [];
  const [filter, setFilter] = useState<Filter>('all');
  const [choosing, setChoosing] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [search, setSearch] = useState('');
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const prev = useRef(devices);
  const [short, setShort] = useState(false);
  const compact = width < inlineDeviceWidth;
  const sidebar = compact ? (session ? 76 : 0) : width > 1100 ? 240 : 212;
  const gap = !sidebar ? 0 : compact ? 8 : width < 850 ? 10 : 14;
  const contentWidth = width - sidebar - gap;
  const small = contentWidth < 480, narrow = contentWidth < 360;
  const smallHeader = width < inlineToolbarWidth;
  const linking = !!session && showLink;
  const rows = useMemo(() => devices.map(device => {
    const modules = deviceModules(panel.modules, device.id);
    const fields = [device.port, device.name, deviceNames[device.kind], deviceGroups[device.kind],
      ...modules.map(m => m.title)];
    if (device.kind === 'sensor') fields.push(device.unit);
    if (device.kind === 'camera') fields.push(cameraSources[device.source]);
    return { device, modules, fields };
  }), [devices, panel.modules]);
  const matches = (item: Filter, row: typeof rows[number]) =>
    item === 'all' || (item === 'free' ? !row.modules.length : row.device.kind === item);
  const query = search.trim().toLowerCase();
  const shown = rows.filter(row => matches(filter, row) && matchesSearch(query, ...row.fields));
  const clearFilter = () => { setSearch(''); selectFilter('all'); };
  const searchFor = (text: string) => {
    setSearch(text);
    scrollY.current = 0;
    list.current?.scrollTo({ y: 0, animated: false });
  };
  const add = () => open(suggestDevice(devices, filter === 'all' || filter === 'free' ? 'dc' : filter));
  useLayoutEffect(() => {
    if (!linking && scrollY.current > 0) list.current?.scrollTo({ y: scrollY.current, animated: false });
  }, [linking]);
  useEffect(() => {
    const added = devices.find(d => !prev.current.some(old => old.id === d.id));
    if (added) {
      setSearch('');
      if (filter !== 'all' && filter !== 'free' && filter !== added.kind) setFilter(added.kind);
      const frame = requestAnimationFrame(() => list.current?.scrollToEnd({ animated: true }));
      prev.current = devices;
      return () => cancelAnimationFrame(frame);
    }
    prev.current = devices;
  }, [devices]);
  function selectFilter(item: Filter) {
    if (item !== filter || !linking) {
      scrollY.current = 0;
      list.current?.scrollTo({ y: 0 });
    }
    setFilter(item);
    setChoosing(false);
    setShowLink(false);
  }
  const options = filters.map(item => <FilterItem key={item} item={item}
    active={!linking && filter === item} count={rows.filter(row => matches(item, row)).length}
    onPress={() => selectFilter(item)} />);
  const status = session && linkStatus(session.link);
  const linkTab = status && <Action label="Связь с роботом" testID="robot-link-tab" selected={linking}
    hint={status.text + ' · Имитация'} tooltip={'Связь с роботом · ' + status.text + ' · Имитация'} onPress={() => setShowLink(true)}
    style={[compact ? styles.smallTab : [ui.row, styles.filter], linking && styles.selected]}>
    <View style={ui.center}>
      <Radio size={compact ? 21 : 18} color={linking ? c.accent : c.muted} />
      {compact && <View style={styles.indicator}><Dot color={status.color} size={6} /></View>}
    </View>
    <Text numberOfLines={1} style={[compact ? styles.tabLabel : [ui.label, ui.grow], { color: linking ? c.accent : c.muted }]}>
      {compact ? 'Связь' : 'Связь с роботом'}
    </Text>
    {!compact && <Dot color={status.color} size={7} />}
  </Action>;
  const menu = !!sidebar && <View testID="connection-menu"
    style={[ui.block, { width: sidebar, overflow: 'hidden' }, compact && styles.smallMenu]}>
    {compact ? <>
      {linkTab}
      <Action label="Устройства робота" testID="devices-tab" selected={!linking} onPress={() => setShowLink(false)}
        style={[styles.smallTab, !linking && styles.selected]}>
        <LayoutGrid size={20} color={linking ? c.muted : c.accent} />
        <Text style={[styles.tabLabel, { color: linking ? c.muted : c.accent }]}>Устройства</Text>
      </Action>
    </> : <>
      {linkTab && <View style={{ padding: 10, paddingBottom: 0, gap: 10 }}>
        {linkTab}
        <View style={ui.separator} />
      </View>}
      <ScrollView contentContainerStyle={{ padding: 10, gap: 4 }}>
        {options.slice(0, -1)}<View style={[ui.separator, { margin: 6 }]} />{options.at(-1)}
      </ScrollView>
    </>}
  </View>;
  const filterButton = <Action label="Фильтр устройств" onPress={() => setChoosing(true)}
    style={[ui.split, styles.filterButton, short && ui.grow]}>
    <Text numberOfLines={1} style={[ui.label, ui.grow, { color: c.accent }, narrow && { fontSize: 12 }]}>
      {filterNames[filter]} · {shown.length}
    </Text>
    <ChevronDown size={17} color={c.muted} />
  </Action>;
  const header = <View testID="device-heading" style={[ui.split, !compact && ui.grow]}>
    {short && compact ? filterButton :
      <Text numberOfLines={1} adjustsFontSizeToFit style={[ui.heading, smallHeader && { fontSize: 17 }, !compact && styles.centerTitle]}>
        {compact && narrow ? 'Устройства' : 'Устройства робота'}
      </Text>}
    {compact && (contentWidth < 240 || short) ?
      <IconButton label="Подключить устройство" icon={Plus} color={c.accent} style={styles.add} onPress={add} /> :
      <Button title={smallHeader ? 'Добавить' : 'Подключить устройство'} label="Подключить устройство"
        icon={Plus} small={smallHeader} onPress={add} />}
  </View>;
  const content = linking ? <RobotLink width={contentWidth} short={short} session={session} /> :
    <View testID="device-browser" style={[ui.grow, { gap: small || short ? 9 : 14 }]}>
      {compact && header}
      {!short && compact && filterButton}
      {choosing && <Dialog width={420} title="Фильтр устройств" onClose={() => setChoosing(false)} compactBody>
        <View style={{ gap: 4 }}>{options}</View>
      </Dialog>}
      <View style={[ui.block, ui.grow, { overflow: 'hidden' }]}>
        <DeviceSearch inline value={search} onChange={searchFor} label="Поиск устройств"
          placeholder={narrow ? 'Поиск' : small ? 'Название, порт или модуль' : 'Поиск по названию, порту или модулю'} />
        {!small && !short && <View style={[ui.row, styles.columns]}>
          <Text style={[ui.micro, ui.grow]}>Устройство</Text>
          <Text style={[ui.micro, { width: '21%' }]}>Порт</Text>
          <Text style={[ui.micro, { width: '31%' }]}>Модули</Text>
          <View style={{ width: 17 }} />
        </View>}
        {shown.length ? <ScrollView ref={list} style={ui.grow} contentContainerStyle={{ paddingBottom: 8 }} keyboardShouldPersistTaps="handled"
          scrollEventThrottle={32} onScroll={event => { scrollY.current = event.nativeEvent.contentOffset.y; }}>
          {shown.map(({ device, modules }) => <Entry key={device.id} device={device} modules={modules}
            devices={devices} open={() => open(device)} small={small} tiny={contentWidth < 260} />)}
        </ScrollView> : <ScrollView contentContainerStyle={[ui.center, { flexGrow: 1, gap: 12, padding: 18 }]} keyboardShouldPersistTaps="handled">
          {query ? <Search size={26} color={c.muted} /> : filter === 'free' && devices.length
            ? <Check size={26} color={c.green} /> : <Plug size={26} color={c.muted} />}
          <Text style={[ui.title, { textAlign: 'center' }]}>{query ? 'Ничего не найдено' :
            !devices.length || filter === 'all' ? 'Пока нет подключённых устройств' :
            filter === 'free' ? 'Все устройства уже в модулях' : 'В категории «' + filterNames[filter] + '» пока нет устройств'}</Text>
          {query ? <Button title="Сбросить поиск" tone="light" onPress={() => searchFor('')} /> :
            <Button icon={Plus} title="Добавить устройство" tone="light" onPress={add} />}
          {filter !== 'all' && !!devices.length && <Button title="Показать все устройства" tone="plain" onPress={clearFilter} />}
        </ScrollView>}
      </View>
    </View>;
  return <>
    {renderNavigation(!linking && !compact ? header : undefined)}
    <View testID="device-manager" onLayout={e => setShort(e.nativeEvent.layout.height < 460)}
      style={[ui.grow, { flexDirection: 'row', gap, marginTop: compact ? 8 : 12 }]}>
      {menu}
      {content}
    </View>
  </>;
}

const styles = StyleSheet.create({
  centerTitle: { flex: 1, textAlign: 'center' },
  selected: { backgroundColor: c.tint },
  smallMenu: { alignSelf: 'flex-start', padding: 4, gap: 4, borderRadius: 13 },
  smallTab: { minHeight: 62, gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  tabLabel: { ...ui.micro, fontSize: 10.5, letterSpacing: -0.15 },
  indicator: { position: 'absolute', top: 0, right: -9 },
  add: { width: 44, height: 44, backgroundColor: c.tint, borderRadius: 10 },
  filterButton: { paddingHorizontal: 10, height: 44, backgroundColor: c.panel, borderRadius: 9 },
  filter: { minHeight: 46, borderRadius: 10, paddingHorizontal: 11, gap: 10 },
  search: { paddingLeft: 12, paddingRight: 4, minHeight: 46, borderColor: c.line },
  inlineSearch: { paddingLeft: 17, paddingRight: 8, minHeight: 52, borderBottomWidth: 1 },
  searchBox: { borderWidth: 1, borderRadius: 10, backgroundColor: c.ground, borderColor: '#393F4A' },
  clear: { height: 44, width: 44 },
  entry: { borderBottomWidth: 1, borderColor: c.line, minHeight: 60, paddingVertical: 7, paddingHorizontal: 18, gap: 12 },
  columns: { paddingHorizontal: 18, minHeight: 36, gap: 12, backgroundColor: '#15181E' },
  port: { maxWidth: '100%', alignSelf: 'flex-start', backgroundColor: c.control, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7 },
});
