import { useEffect, useRef, useState, type PointerEvent as WebPointerEvent } from 'react';
import { Platform, View, type GestureResponderEvent } from 'react-native';
import { clamp } from '../model';
import { sliderValue, thumbInset } from '../motorLayout';
import { c } from '../ui';

type Props = {
  min: number; limit: number; value: number; step: number; scale: number;
  label: string; unit: string; disabled: boolean; set: (value: number) => void; vertical?: boolean; snapToZero: boolean;
};

const percent = (fraction: number) => (fraction * 100 + '%') as `${number}%`;

export function Slider({ min, limit, value, step, label, unit, disabled, set, scale, snapToZero, vertical = false }: Props) {
  const pointer = useRef<number | null>(null);
  const length = useRef(0);
  const [held, setHeld] = useState(false);
  useEffect(() => { pointer.current = null; setHeld(false); }, [disabled, vertical, label]);

  const change = (position: number, size: number) => {
    if (!disabled && size > 2 * thumbInset && Number.isFinite(position)) {
      set(sliderValue(position, size, min, limit, vertical, snapToZero));
    }
  };
  const adjust = (key: string) => {
    if (disabled) return;
    if (key === 'ArrowRight' || key === 'ArrowUp') set(value + step);
    if (key === 'ArrowLeft' || key === 'ArrowDown') set(value - step);
    if (key === 'Home') set(Math.max(min, 0));
    if (key === 'End') set(limit);
  };

  // Each slider follows its own touch. A shared pan responder would combine
  // two fingers into one movement when driving the left and right sides.
  const touch = ({ nativeEvent: e }: GestureResponderEvent) => {
    if (pointer.current === e.identifier) change(vertical ? e.locationY : e.locationX, length.current);
  };
  const endTouch = ({ nativeEvent: e }: GestureResponderEvent) => {
    if (pointer.current === e.identifier) { pointer.current = null; setHeld(false); }
  };
  const move = (e: WebPointerEvent<HTMLElement>) => {
    if (pointer.current !== e.pointerId || disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const local = vertical ? e.clientY - rect.top : e.clientX - rect.left;
    change(local / scale, (vertical ? rect.height : rect.width) / scale);
  };
  const release = (e: WebPointerEvent<HTMLElement>) => {
    if (pointer.current === e.pointerId) { pointer.current = null; setHeld(false); }
  };
  const handlers: object = Platform.OS === 'web' ? {
    'aria-orientation': vertical ? 'vertical' : 'horizontal',
    onPointerDown: (e: WebPointerEvent<HTMLElement>) => {
      if (disabled || e.button !== 0 || pointer.current !== null) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      pointer.current = e.pointerId;
      setHeld(true);
      move(e);
    },
    onPointerMove: move, onPointerUp: release, onPointerCancel: release,
    onKeyDown: (e: { key: string; preventDefault(): void }) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); adjust(e.key); }
    },
  } : {
    onTouchStart: (e: GestureResponderEvent) => {
      if (disabled || pointer.current !== null) return;
      pointer.current = e.nativeEvent.identifier;
      setHeld(true);
      touch(e);
    },
    onTouchMove: touch, onTouchEnd: endTouch, onTouchCancel: endTouch,
  };

  const fraction = clamp((value - min) / (limit - min), 0, 1);
  const start = clamp(-min / (limit - min), 0, 1);
  const from = percent(Math.min(fraction, start)), fill = percent(Math.abs(fraction - start));
  const accent = disabled ? '#6A7280' : c.accent;
  const ticks = vertical ? 8 : 4;
  const radius = held && !disabled ? 12 : 10.5;
  const valueText = value + ' ' + unit;
  return <View {...handlers} accessibilityLabel={label} accessibilityRole="adjustable" focusable={!disabled}
    aria-valuemin={min} aria-valuemax={limit} aria-valuenow={value} aria-disabled={disabled}
    aria-valuetext={valueText} accessibilityValue={{ min, max: limit, now: value, text: valueText }} accessibilityState={{ disabled }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={e => adjust(e.nativeEvent.actionName === 'increment' ? 'ArrowUp' : 'ArrowDown')}
    style={[vertical ? { flex: 1, alignSelf: 'stretch', alignItems: 'center' }
      : { flex: 1, height: 44, justifyContent: 'center' },
    Platform.OS === 'web' && !disabled && { cursor: 'pointer', ...{ touchAction: 'none', userSelect: 'none' } }]}
    onLayout={e => { length.current = vertical ? e.nativeEvent.layout.height : e.nativeEvent.layout.width; }}>
    <View pointerEvents="none" style={[{ borderRadius: 4, backgroundColor: '#454C59' },
      vertical ? { width: 6, flex: 1, marginVertical: thumbInset, alignItems: 'center' }
        : { height: 5, marginHorizontal: thumbInset, justifyContent: 'center' }]}>
      {Array.from({ length: ticks + 1 }, (_, i) => <View key={i} style={[{ position: 'absolute', borderRadius: 1, backgroundColor: '#767F8E' },
        vertical ? { bottom: percent(i / ticks), height: 1.5, width: i === 4 ? 23 : i % 2 ? 10 : 16 }
          : { left: percent(i / ticks), width: 1.5, height: i === 2 ? 11 : 8 }]} />)}
      <View style={[{ position: 'absolute', backgroundColor: accent, borderRadius: 3 },
        vertical ? { width: 6, bottom: from, height: fill } : { height: 5, left: from, width: fill }]} />
      <View style={[{ position: 'absolute', width: 2 * radius, height: 2 * radius, borderRadius: radius, borderWidth: 3,
        borderColor: accent, backgroundColor: held && !disabled ? accent : '#1C1F25',
        boxShadow: held && !disabled ? '0px 0px 0px 5px rgba(255,139,70,0.18)' : '0px 2px 5px rgba(0,0,0,0.34)' },
      vertical ? { bottom: percent(fraction), marginBottom: -radius } : { left: percent(fraction), marginLeft: -radius }]} />
    </View>
  </View>;
}
