import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ActivityIndicator, AppState, Platform, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Manrope_800ExtraBold } from '@expo-google-fonts/manrope/800ExtraBold';
import { AlertCircle, LayoutDashboard, Lock, Plus, Unlock, X } from 'lucide-react-native';
import { isMotors, type Field, type Kind, type Module } from './src/model';
import { closedEditor, editorReducer } from './src/history';
import { Controller } from './src/controller';
import { openStation } from './src/profile';
import { outputForDevice, suggestDevice, withDevices, type Device } from './src/devices';
import { DeviceList } from './src/components/DeviceList';
import { useDemoLink } from './src/components/RobotLink';
import { DeviceDialog } from './src/components/DeviceDialog';
import { currentSection, defaultWorkspace, putModule, removeCard, removeSection, reorderCards, reorderSections, screenBoard, selectSection, setArrangement, type Workspace } from './src/sections';
import { SectionBar, SectionEditor, SectionList } from './src/components/Sections';
import bundled from './panel.json';
import { valuesOf } from './src/simulation';
import { LayoutEditor } from './src/components/LayoutEditor';
import { ModuleGrid } from './src/components/ModuleGrid';
import { Button, c, Dialog, IconButton, ui } from './src/ui';
import { CameraInfoPanel, CameraPanel } from './src/components/CameraPanel';
import { useCameraViews } from './src/components/useCameraViews';
import { MapPanel } from './src/components/MapPanel';
import { MotorPanel } from './src/components/MotorPanel';
import { motorCounts, motorGrid } from './src/motorLayout';
import { ServoPanel } from './src/components/ServoPanel';
import { CommandPanel } from './src/components/CommandPanel';
import { SensorPanel } from './src/components/SensorPanel';
import { Settings } from './src/components/Editor';
import { Gallery, ModulePicker } from './src/components/ModuleGallery';
import { cardSize } from './src/planning';
import { Connection } from './src/components/Connection';
import { robotLinksEnabled } from './src/features';
import { TopBar } from './src/components/TopBar';
import { inlineToolbarWidth } from './src/toolbar';
import { Profiles } from './src/components/Profiles';
import type { EditActions } from './src/components/Panel';


const key = 'control-station/board/v2';
const legacyKey = 'control-station/board/v1';
const lastTab = 'control-station/lastSection';
const demoStation = () => withDevices(defaultWorkspace(), true);
type Popup = 'layout' | 'gallery' | 'source' | 'profile' | 'none' | 'sections' | 'modules'
  | { sectionId: string; creating: boolean }
  | { settings: Module; adding: boolean; buttonId?: string; encoders?: boolean } | { expanded: string } | { device: Device; fromGallery?: Kind };

export default function App() {
  const [fonts, fontError] = useFonts({ Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold });
  const [panel, setPanel] = useState<Workspace>();
  const [warning, setWarning] = useState('');
  useEffect(() => {
    AsyncStorage.multiGet([key, legacyKey, lastTab]).then(entries => {
      const storage = Object.fromEntries(entries);
      const saved = storage[key] ?? storage[legacyKey];
      const loaded = saved == null ? (bundled.modules == null ? demoStation() : openStation(bundled)) : openStation(saved);
      setPanel(selectSection(loaded, storage[lastTab] ?? loaded.active));
    }).catch(() => {
      setPanel(demoStation());
      setWarning('Не удалось загрузить панель. Открыта начальная раскладка.');
    });
  }, []);
  return <SafeAreaProvider style={{ backgroundColor: c.ground }}>
    <StatusBar style="light" />
    {panel && (fonts || fontError) ? <Station initial={panel} warning={warning} />
      : <View style={[ui.grow, ui.center]}><ActivityIndicator size="large" color={c.accent} /></View>}
  </SafeAreaProvider>;
}

function Station({ initial, warning }: { initial: Workspace; warning: string }) {
  const [controller] = useState(() => new Controller(initial.modules, robotLinksEnabled, initial.devices));
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const [saved, setSaved] = useState(initial);
  const [{ draft, past, future }, dispatch] = useReducer(editorReducer, closedEditor);
  const [deviceMode, showDevices] = useState(false);
  const demoLink = useDemoLink();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(warning);
  const [popup, setPopup] = useState<Popup>('none');
  const [tabRequest, revealTab] = useReducer((n: number) => n + 1, 0);
  const [selection, setCell] = useState<{ id: string; cell: string } | null>(null);
  const [startError, setStartError] = useState(false);
  const screen = useWindowDimensions();
  const orientation = screen.width >= screen.height ? 'landscape' : 'portrait';
  const [canvas, setCanvas] = useState({ width: 0, height: 0 });
  const insets = useSafeAreaInsets();
  const margin = screen.width >= 1200 ? 24 : screen.width >= 760 ? 16 : 12;
  const width = Math.min(1750, Math.max(1, screen.width - insets.left - insets.right - margin * 2));
  const top = width >= inlineToolbarWidth ? 10 : 6;
  const gap = width >= inlineToolbarWidth ? 10 : 7;
  const editing = !!draft;
  const connecting = editing && deviceMode;
  const panel = draft ?? saved;
  const current = currentSection(panel);
  const arrangement = current.layouts?.[orientation];
  const shown = useMemo(() => screenBoard(panel), [panel]);
  const readings = useMemo(() => valuesOf(state.data), [state.data]);
  const cameras = useCameraViews(panel, shown);
  const selectCell = useCallback((cell: string | null, id?: string) => {
    if (saving) return;
    setStartError(false);
    setCell(cell && id ? { id, cell } : null);
  }, [saving]);
  const confirmStart = async () => {
    if (editing || saving || !selection) return;
    setSaving(true);
    setStartError(false);
    try {
      const modules = await controller.confirmStart(selection.cell, modules =>
        AsyncStorage.setItem(key, JSON.stringify({ ...saved, modules })), selection.id);
      if (modules) {
        setSaved({ ...saved, modules });
        setCell(null);
      }
    } catch { setStartError(true); }
    finally { setSaving(false); }
  };
  const expandedId = typeof popup === 'object' && 'expanded' in popup ? popup.expanded : null;
  const expanded = shown.find(m => m.id === expandedId);
  const buttonDialogWidth = expanded?.kind === 'buttons' && expanded.buttons.length > 6 ? 900 : 630;
  const expandedWidth = Math.min(664, screen.width - (screen.width < 600 ? 42 : 86));
  const expandedHeight = Math.min(560, Math.max(210, screen.height - (screen.width < 600 ? 202 : 258)));
  const expandedControls = expanded && (isMotors(expanded) || expanded.kind === 'servo') ? motorCounts(expanded) : null;
  const expandedGrid = expandedControls?.vertical ? motorGrid(expandedControls, expandedWidth, expandedHeight) : null;
  const disabled = !!(state.stop || editing || state.fault || (state.link && !state.armed));
  const close = useCallback(() => setPopup('none'), []);
  const driving = !editing && controller.hasMotion();
  const stopFromDialog = () => { controller.halt(true); close(); };
  const update = useCallback((panel: Workspace) => { dispatch({ type: 'change', panel }); setMessage(''); close(); }, [close]);
  // Keep the menu open for consecutive edits. A drop is one history entry.
  const deleteSection = useCallback((id: string) => {
    if (!draft || saving) return;
    dispatch({ type: 'change', panel: removeSection(draft, id) });
    setMessage('');
  }, [draft, saving]);
  const moveSection = useMemo(() => draft && !saving ? (from: string, to: string) => {
    const index = (id: string) => draft.sections.findIndex(section => section.id === id);
    dispatch({ type: 'change', panel: reorderSections(draft, index(from), index(to)) });
    setMessage('');
  } : undefined, [draft, saving]);
  const reverse = (type: 'undo' | 'redo') => { dispatch({ type }); setMessage(''); };
  useEffect(() => {
    if (!editing || popup !== 'none' || saving || Platform.OS !== 'web') return;
    const keys = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.code !== 'KeyZ' && e.code !== 'KeyY')) return;
      e.preventDefault();
      reverse(e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [editing, popup, saving]);
  const changeField = useCallback((field: Field) => { if (draft) update(putModule(draft, field)); }, [draft, update]);
  const openSectionDialog = useCallback((what: Popup) => {
    if (what === 'modules' && state.armed) controller.halt();
    setPopup(what);
  }, [state.armed, controller]);
  const { keepVisible } = cameras;
  const choose = useCallback((id: string) => {
    close();
    if (id === panel.active || saving) return;
    const next = selectSection(panel, id);
    if (editing) { dispatch({ type: 'select', panel: next }); setMessage(''); return; }
    selectCell(null);
    if (state.armed) controller.halt();
    keepVisible(screenBoard(next));
    setSaved(next);
    void AsyncStorage.setItem(lastTab, next.active).catch(() => setMessage('Не удалось запомнить активный раздел.'));
  }, [close, panel, saving, editing, selectCell, state.armed, controller, keepVisible]);
  const start = (devices = false) => {
    if (saving) return;
    close();
    showDevices(devices);
    if (draft) return;
    selectCell(null);
    controller.changeMode(true);
    dispatch({ type: 'start', panel: saved });
    cameras.reset();
    setMessage('');
  };
  const cancel = () => {
    controller.changeMode(false);
    dispatch({ type: 'close' });
    setMessage('');
    close();
  };
  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const validated = openStation(draft);
      await AsyncStorage.multiSet([[key, JSON.stringify(validated)], [lastTab, validated.active]]);
      setSaved(validated);
      controller.changeMode(false, validated.modules, validated.devices);
      dispatch({ type: 'close' });
      setMessage('');
      cameras.reset();
      close();
    } catch (e) { setMessage('Не удалось сохранить панель. ' + (e instanceof Error ? e.message : 'Проверьте хранилище.')); }
    finally { setSaving(false); }
  };
  const openSource = () => { if (!controller.programActive) controller.halt(); setPopup('source'); };
  useEffect(() => {
    const interval = setInterval(() => controller.tick(), 100);
    const stop = () => {
      controller.halt();
      cameras.reset();
    };
    const handler = AppState.addEventListener('change', s => { if (s !== 'active') stop(); });
    const blur = () => { controller.halt(); };
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && controller.hasMotion()) {
        controller.halt(true);
      }
    };
    if (Platform.OS === 'web') {
      window.addEventListener('blur', blur);
      window.addEventListener('pagehide', stop);
      window.addEventListener('keydown', keys);
    }
    return () => {
      clearInterval(interval);
      handler.remove();
      controller.halt();
      controller.disconnect();
      if (Platform.OS === 'web') {
        window.removeEventListener('blur', blur);
        window.removeEventListener('pagehide', stop);
        window.removeEventListener('keydown', keys);
      }
    };
  }, [controller, cameras.reset]);
  // Keep callbacks stable between telemetry packets so a sensor update
  // doesn't redraw every slider, video and static map on a large dashboard.
  const driveActions = useMemo(() => new Map(shown.filter(isMotors).map(m => [m.id, {
    onLink: () => controller.toggleLink(m), reset: () => controller.clear(m),
    onSet: (i: number, v: number) => controller.set(m, i, v),
  }])), [shown, controller]);
  const expand = useCallback((id: string) => { if (!controller.programActive) controller.halt(); setPopup({ expanded: id }); }, [controller]);
  // Use the same command-preserving path as the module picker. Physical
  // outputs, if enabled, still disarm before the controls change size.
  const expandControls = useCallback((id: string) => {
    if (controller.snapshot().armed) controller.halt();
    setPopup({ expanded: id });
  }, [controller]);
  function cardContent(m: Module, cardWidth: number, height: number, scale: number, edit?: EditActions, full = false) {
    const common = { width: cardWidth, edit };
    const enlarge = full || edit || shown.length < 2 ? undefined : expandControls;
    if (isMotors(m)) return <MotorPanel {...common} expand={enlarge} module={m} height={height} scale={scale} values={state.commands} owners={state.owners}
      linked={edit ? m.linked : !!state.linked[m.id]} locked={disabled} {...driveActions.get(m.id)!} />;
    if (m.kind === 'servo') return <ServoPanel {...common} expand={enlarge} module={m} height={height} scale={scale} devices={panel.devices ?? []}
      state={state} locked={disabled || !!state.link} set={(id, value) => controller.setServo(id, value)} />;
    if (m.kind === 'buttons') return <CommandPanel {...common} module={m} height={height} full={full}
      expand={expandControls} locked={disabled} send={controller.sendButton} />;
    if (m.kind === 'program') return null; // Legacy cards are converted when opening a profile.
    if (m.kind === 'sensors') return <SensorPanel {...common} module={m} height={height} values={readings} history={state.history}
      onDetail={() => { if (!controller.programActive) controller.halt(); }} stop={controller.programActive ? stopFromDialog : undefined} />;
    if (m.kind === 'field') return <MapPanel {...common} module={m} full={full} expand={full ? close : () => expand(m.id)}
      track={state.tracks.get(m.id)} changeField={changeField}
      setup={editing || driving || saving || state.stop || state.link || state.fault ? undefined : () => {
        if (controller.hasMotion()) return;
        start(false);
        setPopup({ settings: m, adding: false, encoders: true });
      }}
      reset={() => controller.reset(m.id)} height={height} encoders={state.data.encoders}
      selected={selection?.id === m.id ? selection.cell : null} setSelected={selectCell}
      confirmStart={confirmStart} saving={saving} startError={startError && selection?.id === m.id} />;
    if (m.kind === 'camera') return <CameraPanel {...common} height={height} module={m} full={full} expand={full ? close : expand} camera={cameras.stateFor(m)}
      onState={cameras.report} inactive={!full && expandedId === m.id} />;
    return <CameraInfoPanel {...common} module={m} {...cameras.infoFor(m)} telemetry={state.data.camera} />;
  }

  function renderNavigation(deviceHeader?: ReactNode) {
    return <>
      <TopBar state={state} edit={editing} devices={connecting} width={width} start={start} save={save} cancel={cancel} saving={saving}
        deviceHeader={deviceHeader}
        openSections={editing || panel.sections.length > 1 ? () => openSectionDialog('sections') : undefined}
        undo={past.length ? () => reverse('undo') : undefined}
        redo={future.length ? () => reverse('redo') : undefined}
        openLink={robotLinksEnabled ? openSource : undefined} stop={() => controller.halt(true)}>
        {space => <SectionBar panel={panel} width={space} editing={editing} onSelect={choose} tabRequest={tabRequest}
          onMove={moveSection} onDelete={deleteSection} menuOpen={editing && popup === 'sections'}
          open={openSectionDialog} close={close} />}
      </TopBar>
      {!!message && !state.stop && <View style={[ui.row, { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5, marginTop: 8, backgroundColor: c.redBg }]}>
        <AlertCircle size={19} color={c.red} />
        <Text accessibilityRole="alert" style={[ui.label, ui.grow]}>{message}</Text>
        <IconButton label="Скрыть сообщение" icon={X} color={c.text} onPress={() => setMessage('')} />
      </View>}
      {(state.stop || (state.link && !state.armed && !editing)) && <View style={[ui.row, { borderRadius: 10, padding: 8, marginTop: 8,
        backgroundColor: state.stop ? c.redBg : c.tint }]}>
        {width >= 340 && <Lock size={19} color={state.stop ? c.red : c.accent} />}
        <Text accessibilityRole="alert" style={[ui.label, ui.grow]}>{state.fault || (state.stop
          ? 'Все процессы остановлены'
          : 'Получение данных · управление заблокировано')}</Text>
        {state.fault || !state.stop ? <Button title="Источник" tone="light" small onPress={openSource} />
          : <Button title="Разблокировать" icon={Unlock} tone="light" small onPress={controller.release} />}
      </View>}
    </>;
  }

  return <SafeAreaView style={{ flex: 1 }}>
    <View style={[ui.grow, { alignSelf: 'center', width, paddingVertical: top }]}>
      {connecting ? <DeviceList panel={panel} width={width} open={device => setPopup({ device })}
        renderNavigation={renderNavigation} session={robotLinksEnabled ? undefined : demoLink} /> : renderNavigation()}
      {!connecting && <ModuleGrid section={current.id} board={shown} gap={gap} editing={editing}
        arrangement={arrangement} onLayoutSize={setCanvas}
        onArrange={layout => { if (draft) update(setArrangement(draft, orientation, layout)); }}
        onConfigure={(m, buttonId) => setPopup({ settings: m, adding: false, buttonId })}
        onReorder={(from, to) => { if (draft) update(reorderCards(draft, from, to, orientation)); }}
        renderModule={cardContent}>
        <View style={[ui.center, ui.grow, { gap: 14, paddingHorizontal: 10 }]}>
          {screen.height >= 480 && <View style={[ui.center, { width: 60, height: 60, borderRadius: 18, backgroundColor: c.tint }]}>
            <LayoutDashboard color={c.accent} size={29} />
          </View>}
          <Text style={[ui.heading, { textAlign: 'center' }]}>В этом разделе пока нет модулей</Text>
          {screen.height >= 480 && <Text style={[ui.small, { textAlign: 'center' }]}>
            {editing ? 'Добавьте новый модуль или выберите готовый из другого раздела.' : 'Добавьте модули в редакторе и сохраните панель.'}
          </Text>}
          <Button title={editing ? 'Выбрать модули' : 'Открыть редактор'} icon={Plus}
            onPress={() => { if (!draft) start(); else setPopup('gallery'); }} />
        </View>
      </ModuleGrid>}
    </View>
    {robotLinksEnabled && popup === 'source' && <Connection controller={controller} board={saved.modules} state={state} close={close} />}
    {draft && typeof popup === 'object' && 'device' in popup && <DeviceDialog initial={popup.device} panel={draft}
      close={() => {
        if (!popup.fromGallery) return close();
        showDevices(false);
        setPopup('gallery');
      }}
      save={next => {
        update(next);
        if (!popup.fromGallery) return;
        const settings = outputForDevice(popup.fromGallery, next, popup.device.id);
        showDevices(false);
        setPopup(settings ? { settings, adding: true } : 'gallery');
      }} />}
    {!editing && popup === 'sections' && <SectionList panel={panel} select={id => { revealTab(); choose(id); }}
      close={close} stop={driving ? stopFromDialog : undefined} />}
    {popup === 'modules' && <ModulePicker board={shown} devices={panel.devices ?? []} close={close}
      action={editing ? 'Настроить' : 'Развернуть'} stop={driving ? stopFromDialog : undefined}
      choose={m => setPopup(editing ? { settings: m, adding: false } : { expanded: m.id })} />}
    {draft && typeof popup === 'object' && 'sectionId' in popup && <SectionEditor panel={draft}
      sectionId={popup.sectionId} creating={popup.creating} save={update} close={close} />}
    {draft && popup === 'layout' && <LayoutEditor key={orientation} board={shown} viewport={canvas} orientation={orientation}
      section={current.title} current={arrangement} close={close}
      save={layout => update(setArrangement(draft, orientation, layout))} />}
    {draft && popup === 'profile' && <Profiles panel={draft} close={close} load={update} />}
    {draft && popup === 'gallery' && <Gallery board={draft.modules} visible={shown} close={close} devices={draft.devices ?? []} openDevices={() => start(true)}
      connect={(fromGallery, kind) => {
        start(true);
        setPopup({ device: suggestDevice(draft.devices ?? [], kind), fromGallery });
      }}
      reuse={module => update(putModule(draft, module))} add={m => setPopup({ settings: m, adding: true })} />}
    {draft && typeof popup === 'object' && 'settings' in popup && <Settings panel={draft} initial={popup.settings} adding={popup.adding} buttonId={popup.buttonId} encoders={popup.encoders}
      close={close} remove={() => update(removeCard(draft, popup.settings.id))} save={(next, target) => update(putModule(draft, next, target, orientation))} />}
    {expanded && (expanded.kind === 'buttons' ? <Dialog compactBody width={buttonDialogWidth} title={expanded.title} onClose={close}
      footer={<>
        <Button title="СТОП" tone="danger" onPress={stopFromDialog} />
        <View style={ui.grow} />
        <Button title="Готово" onPress={close} />
      </>}>
      {cardContent(expanded, Math.min(buttonDialogWidth - 46, screen.width - (screen.width < 600 ? 42 : 86)),
        screen.height - 146, 1, undefined, true)}
    </Dialog> : expanded.kind === 'field' || expanded.kind === 'camera' ? <Dialog full title={expanded.title} onClose={close}>
      {cardContent(expanded, screen.width - 44, screen.height - 76, 1, undefined, true)}
      {driving && <Button title="СТОП" tone="danger" onPress={stopFromDialog} style={{ margin: 8 }} />}
    </Dialog> : <Dialog title={expanded.kind === 'cameraInfo' ? expanded.title : 'Управление'} onClose={close} width={710}
      scrollEnabled={!expandedGrid || screen.height < 470}
      footer={<>
        {(isMotors(expanded) || expanded.kind === 'servo' || driving) &&
          <View onTouchStart={stopFromDialog}><Button title="СТОП" tone="danger" onPress={stopFromDialog} /></View>}
        <View style={ui.grow} />
        <Button title="Готово" onPress={close} />
      </>}>
      {expandedGrid ? <View style={[ui.center, { height: expandedHeight }]}>
        <View style={[ui.block, { position: 'absolute', width: expandedWidth / expandedGrid.scale,
          height: expandedHeight / expandedGrid.scale, transform: [{ scale: expandedGrid.scale }] }]}>
          {cardContent(expanded, expandedWidth / expandedGrid.scale, expandedHeight / expandedGrid.scale, expandedGrid.scale, undefined, true)}
        </View>
      </View> : <View style={[ui.block, { height: cardSize(expanded).height }]}>
        {cardContent(expanded, expandedWidth, cardSize(expanded).height, 1, undefined, true)}
      </View>}
    </Dialog>)}
  </SafeAreaView>;
}
