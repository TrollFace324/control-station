import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { PanResponder, Platform, Text, View, type ViewProps } from 'react-native';
import { Aperture, Blocks, Cctv, Cpu, Fan, GripVertical, Map, MousePointerClick, RadioTower, Rotate3D, Settings2, Video, type LucideIcon } from 'lucide-react-native';
import { c, IconButton, ui } from '../ui';
import type { Kind, Module } from '../model';

export const icons: Record<Kind, LucideIcon> = {
  field: Map, camera: Video, cameraInfo: Cctv, dc: Cpu, bldc: Fan, sensors: RadioTower,
  servo: Rotate3D, buttons: MousePointerClick, program: Blocks,
};
export const moduleColors: Record<Kind, string> = {
  field: c.accent, camera: c.blue, cameraInfo: c.blue, dc: c.green, bldc: c.green, sensors: c.purple,
  servo: c.cyan, buttons: c.accent, program: c.accent,
};

export function ModuleIcon({ kind, size = 34, icon }: { kind: Kind; size?: number; icon?: LucideIcon }) {
  const Icon = icon ?? icons[kind];
  const color = moduleColors[kind];
  return <View style={[ui.center, { width: size, height: size, borderRadius: Math.round(size * .29), backgroundColor: color + '1B' }]}>
    <Icon color={color} size={Math.round(size * .58)} strokeWidth={2} />
  </View>;
}

export type DragPhase = 'start' | 'move' | 'finish' | 'cancel';
export interface EditActions {
  configure: () => void;
  configureButton?: (buttonId: string) => void;
  drag: (phase: DragPhase, pageX: number, pageY: number) => 'tap' | undefined;
  held?: boolean;
}
export interface PanelProps<T extends Module> { module: T; width: number; edit?: EditActions }

function DragTitle({ edit, small, children }: { edit: EditActions; small: boolean; children: ReactNode }) {
  const ref = useRef(edit);
  ref.current = edit;
  const pendingClick = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelClick = useCallback(() => {
    clearTimeout(pendingClick.current);
    pendingClick.current = undefined;
  }, []);
  useEffect(() => cancelClick, [cancelClick]);
  const onClick = useCallback(() => {
    if (pendingClick.current === undefined) return;
    cancelClick();
    ref.current.configure();
  }, [cancelClick]);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_, g) => {
      cancelClick();
      ref.current.drag('start', g.x0, g.y0);
    },
    onPanResponderStart: (_, g) => {
      if (g.numberActiveTouches > 1) ref.current.drag('cancel', 0, 0);
    },
    onPanResponderMove: (_, g) => ref.current.drag('move', g.x0 + g.dx, g.y0 + g.dy),
    onPanResponderRelease: ({ nativeEvent }, g) => {
      const end = nativeEvent.changedTouches[0];
      const result = ref.current.drag('finish', end?.pageX ?? g.x0 + g.dx, end?.pageY ?? g.y0 + g.dy);
      if (result !== 'tap') return;
      // On the web, opening a dialog on touchend would send the following
      // synthetic click to the backdrop or a control inside the dialog.
      // Some touch browsers suppress that click after a drag. In that case
      // complete the recognised tap once the click would normally have fired.
      if (Platform.OS === 'web') pendingClick.current = setTimeout(onClick, 150);
      else ref.current.configure();
    },
    onPanResponderTerminate: () => ref.current.drag('cancel', 0, 0),
  }), [cancelClick, onClick]);
  const onKeyDown: ViewProps['onKeyDown'] = e => {
    if (e.nativeEvent.key === 'Enter' || e.nativeEvent.key === ' ') {
      e.preventDefault();
      edit.configure();
    }
  };
  // The drag target includes all padding up to the separate settings button.
  return <View {...responder.panHandlers} accessible accessibilityRole="button" onAccessibilityTap={edit.configure}
    {...(Platform.OS === 'web' && { tabIndex: 0, onKeyDown, onClick })}
    style={[ui.grow, ui.row, { alignSelf: 'stretch', paddingLeft: small ? 13 : 17, paddingRight: small ? 7 : 10, gap: small ? 7 : 10 },
      Platform.OS === 'web' && { ...{ cursor: edit.held ? 'grabbing' : 'grab', touchAction: 'none', userSelect: 'none' } }]}>
    <View accessibilityLabel="Перетащить модуль" style={[ui.center, { width: 40, height: 44, marginLeft: -11, marginRight: -7 }]}>
      <GripVertical size={21} color={edit.held ? c.accent : c.muted} />
    </View>
    {children}
  </View>;
}

export function Header({ module: m, edit, width, children, icon }: PanelProps<Module> & { children?: ReactNode; icon?: LucideIcon }) {
  const Icon = icon ?? icons[m.kind] ?? Aperture;
  const small = width < 370;
  const showIcon = !children || width >= (m.kind === 'camera' || m.kind === 'field' ? 350 : 305);
  const title = <Text numberOfLines={2} style={[ui.title, ui.grow, { fontSize: small ? 15 : 17 }]}>{m.title}</Text>;
  if (edit) return <View style={[ui.row, { height: m.kind === 'cameraInfo' ? 46 : 55, gap: 0, paddingRight: small ? 9 : 12 }]}>
    <DragTitle edit={edit} small={small}>{title}</DragTitle>
    <IconButton label={'Настроить · ' + m.title} icon={Settings2} onPress={edit.configure} color={c.accent} filled />
  </View>;
  return <View style={[ui.row, { height: 55, paddingLeft: small ? 13 : 17, paddingRight: small ? 9 : 12, gap: small ? 7 : 10 }]}>
    {showIcon && <ModuleIcon kind={m.kind} icon={Icon} size={small ? 27 : 31} />}
    {title}
    {children}
  </View>;
}
