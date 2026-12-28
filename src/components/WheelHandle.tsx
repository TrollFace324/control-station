import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AppState, PanResponder, Platform, View, useWindowDimensions, type GestureResponderEvent, type ViewProps } from 'react-native';
import type { WheelBox, WheelSource } from '../wheels';

export type WheelGesture<Source extends string = WheelSource> = (source: Source, phase: 'start' | 'move' | 'release' | 'cancel' | 'tap', x: number, y: number) => void;

type Props<Source extends string> = {
  source: Source; prefix?: string; box: WheelBox; label: string; hint?: string; selected?: boolean; children: ReactNode;
  onGesture: WheelGesture<Source>; dragging: boolean;
};

// Cancel a drag immediately on keydown. Also consume keyup, as the web
// modal would otherwise interpret it as a request to dismiss the editor.
export function useDragGuard<Source extends string>(setDragging: (moving: boolean) => void, cancelDrag: () => void) {
  const size = useWindowDimensions();
  const held = useRef<Source | null>(null);
  const cancelCurrent = useRef(cancelDrag);
  cancelCurrent.current = cancelDrag;
  useEffect(() => {
    const cancel = () => {
      held.current = null;
      setDragging(false);
      cancelCurrent.current();
    };
    const sub = AppState.addEventListener('change', state => { if (state !== 'active') cancel(); });
    let cancelling = false;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (!held.current && !cancelling)) return;
      event.stopPropagation();
      event.preventDefault();
      cancelling = event.type === 'keydown';
      cancel();
    };
    if (Platform.OS === 'web') {
      window.addEventListener('blur', cancel);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('keyup', onKey, true);
    }
    cancel();
    return () => {
      sub.remove();
      if (held.current) setDragging(false);
      if (Platform.OS === 'web') {
        window.removeEventListener('blur', cancel);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('keyup', onKey, true);
      }
    };
  }, [setDragging, size.width, size.height]);
  return held;
}

// Use the grab position inside the tile, not its centre. Relative motion keeps
// targeting correct even after the surrounding settings dialog has scrolled.
export function WheelHandle<Source extends string>(props: Props<Source>) {
  const { box, source, onGesture, label, hint, selected, children, dragging } = props;
  const current = useRef(props);
  current.current = props;
  const gesture = useMemo(() => {
    let origin: { x: number; y: number } | null = null;
    let moved = false;
    const emit = (phase: Parameters<WheelGesture>[1], dx = 0, dy = 0) => {
      if (!origin) return;
      const p = current.current;
      p.onGesture(p.source, phase, origin.x + dx, origin.y + dy);
    };
    const grant = (event: GestureResponderEvent) => {
      const area = current.current.box;
      let { locationX: x, locationY: y } = event.nativeEvent;
      if (Platform.OS === 'web') {
        const rect = (event.currentTarget as unknown as HTMLElement).getBoundingClientRect();
        x = event.nativeEvent.pageX - rect.left - window.scrollX;
        y = event.nativeEvent.pageY - rect.top - window.scrollY;
      }
      origin = { x: area.left + x, y: area.top + y };
      moved = false;
      emit('start');
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: grant,
      onPanResponderMove: (_, g) => {
        if (g.numberActiveTouches > 1) { emit('cancel'); origin = null; return; }
        // A little finger movement should still open the wheel inspector.
        if (!moved && Math.hypot(g.dx, g.dy) < 8) return;
        moved = true;
        emit('move', g.dx, g.dy);
      },
      onPanResponderRelease: (_, g) => {
        emit(moved ? 'release' : 'tap', g.dx, g.dy);
        origin = null;
      },
      onPanResponderTerminate: () => { emit('cancel'); origin = null; },
    });
  }, []);
  const tap = () => onGesture(source, 'tap', 0, 0);
  const onKeyDown: ViewProps['onKeyDown'] = e => {
    if (e.nativeEvent.key === 'Enter' || e.nativeEvent.key === ' ') { e.preventDefault(); tap(); }
  };
  return <View {...gesture.panHandlers} testID={(props.prefix ?? 'wheel-') + source} pointerEvents="box-only"
    hitSlop={3} accessible accessibilityLabel={label} accessibilityHint={hint} accessibilityRole="button" accessibilityState={{ selected }}
    ref={Platform.OS === 'web' ? view => {
      if (view) (view as unknown as HTMLElement).title = hint ? label + ' · ' + hint : label;
    } : undefined}
    onAccessibilityTap={tap}
    {...(Platform.OS === 'web' ? { tabIndex: 0 as const, onKeyDown, 'aria-selected': selected } : {})}
    style={[{ position: 'absolute', borderRadius: 12, ...box },
      Platform.OS === 'web' && { ...{ cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none', userSelect: 'none' } }]}>
    <View pointerEvents="none" style={{ flex: 1 }}>{children}</View>
  </View>;
}
