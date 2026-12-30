import React, { useCallback, useEffect, useState, type ReactNode, type PropsWithChildren } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
  useWindowDimensions, type StyleProp, type ViewStyle, type TextInputProps } from 'react-native';
import { X, Check, ChevronDown, Trash2, type LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format } from './model';

export function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let current = true;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      current = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (current) setReduced(value);
    }).catch(() => {});
    return () => { current = false; sub?.remove(); };
  }, []);
  return reduced;
}

export const c = {
  ground: '#0E1014', panel: '#191C22', panel2: '#20242C', control: '#282D36', border: '#30343D',
  line: '#2D313A', muted: '#A5ADBC', faint: '#848C9D', text: '#F3F4F7',
  accent: '#FF8B46', onAccent: '#23170C', tint: '#3D2B21', red: '#FF616B',
  danger: '#FC535B', redBg: '#42242B', green: '#52D5A1', blue: '#5BA2FF', blueBg: '#1C3251',
  cyan: '#68CBDC', purple: '#BA9AF8',
};
export const fonts = { body: 'Manrope_500Medium', medium: 'Manrope_600SemiBold', bold: 'Manrope_700Bold', heavy: 'Manrope_800ExtraBold' };
export const ui = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  split: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  wrap: { flexWrap: 'wrap' },
  center: { alignItems: 'center', justifyContent: 'center' },
  heading: { fontFamily: fonts.heavy, fontSize: 20, color: c.text, letterSpacing: -0.5 },
  title: { fontFamily: fonts.bold, fontSize: 17, color: c.text, letterSpacing: -0.2 },
  label: { fontFamily: fonts.bold, fontSize: 14, color: c.text },
  body: { fontFamily: fonts.body, fontSize: 14, color: c.text, lineHeight: 21 },
  small: { fontFamily: fonts.medium, fontSize: 13, color: c.muted, lineHeight: 19 },
  micro: { fontFamily: fonts.bold, fontSize: 12, color: c.muted },
  muted: { color: c.muted },
  error: { fontFamily: fonts.medium, fontSize: 14, color: c.red, lineHeight: 21 },
  num: { fontFamily: fonts.bold, fontVariant: ['tabular-nums'], color: c.text, fontSize: 18 },
  separator: { height: 1, backgroundColor: c.line },
  block: { borderWidth: 1, borderColor: c.border, backgroundColor: c.panel, borderRadius: 16 },
  inset: { backgroundColor: '#13161B', borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14, gap: 12 },
  input: { fontSize: 15, fontFamily: fonts.medium, color: c.text, backgroundColor: c.ground, borderRadius: 10,
    borderWidth: 1, borderColor: '#393F4A', paddingHorizontal: 12, height: 44, minWidth: 0 },
  section: { gap: 12 },
});

// Web only implements end ellipsis. Keep the port suffix (usually its
// number) so similarly named devices remain distinguishable on small cards.
export function portTag(port: string, width: number) {
  const chars = Array.from(port.trim());
  const limit = Math.max(3, Math.floor(width / 9));
  if (chars.length <= limit) return chars.join('') || '?';
  const head = Math.floor((limit - 1) / 2);
  return chars.slice(0, head).join('') + '…' + chars.slice(head + 1 - limit).join('');
}

export function Action({ children, label, hint, tooltip, onPress, onLongPress, onPressOut, style, disabled, selected, expanded, testID, hitSlop }: PropsWithChildren<{
  onPress: () => void; onLongPress?: () => void; onPressOut?: () => void; label: string; style?: StyleProp<ViewStyle>; disabled?: boolean;
  selected?: boolean; expanded?: boolean; testID?: string; hitSlop?: number; hint?: string; tooltip?: string;
}>) {
  // React Native Web doesn't forward HTML title. Keep the same accessible name
  // on touch devices and add a native pointer hint for icon-only actions.
  const titleRef = useCallback((view: React.ComponentRef<typeof View> | null) => {
    if (Platform.OS === 'web' && view && tooltip) (view as unknown as HTMLElement).title = tooltip;
  }, [tooltip]);
  return <Pressable ref={Platform.OS === 'web' && tooltip ? titleRef : undefined} testID={testID} hitSlop={hitSlop} accessibilityLabel={label} accessibilityHint={hint} accessibilityRole="button"
    accessibilityState={{ disabled, selected, expanded }} aria-disabled={disabled} aria-selected={selected} aria-pressed={selected} disabled={disabled}
    onPress={onPress} onLongPress={onLongPress} onPressOut={onPressOut}
    style={state => [style, state.pressed && { opacity: 0.76, transform: [{ scale: 0.985 }] }, disabled && { opacity: 0.48 }]}>
    {children}
  </Pressable>;
}
type IconButtonProps = { icon: LucideIcon; label: string; onPress: () => void; style?: StyleProp<ViewStyle>;
  color?: string; disabled?: boolean; size?: number; filled?: boolean; selected?: boolean };
export function IconButton({ icon: Icon, label, onPress, style, color = c.muted, disabled, size = 19, filled, selected }: IconButtonProps) {
  return <Action label={label} tooltip={Icon === Trash2 ? undefined : label} onPress={onPress} style={[ss.icon, filled && { backgroundColor: c.control },
    selected && { backgroundColor: c.tint }, style]} disabled={disabled} selected={selected} hitSlop={4}>
    <Icon color={selected ? c.accent : color} size={size} strokeWidth={2} />
  </Action>;
}
export function Button({ title, label, icon: Icon, onPress, tone = 'accent', style, disabled, small = false }: {
  title: string; label?: string; icon?: LucideIcon; onPress: () => void; tone?: 'accent' | 'light' | 'danger' | 'plain';
  style?: StyleProp<ViewStyle>; disabled?: boolean; small?: boolean;
}) {
  const color = tone === 'accent' ? c.onAccent : tone === 'danger' ? c.red : tone === 'plain' ? c.muted : c.text;
  const backgroundColor = tone === 'accent' ? c.accent : tone === 'danger' ? c.redBg : tone === 'plain' ? 'transparent' : c.control;
  return <Action onPress={onPress} label={label ?? title} disabled={disabled}
    style={[ss.button, { backgroundColor }, small && { paddingHorizontal: 12, minHeight: 38 }, style]}>
    {Icon && <Icon size={small ? 16 : 18} color={color} strokeWidth={2.25} />}
    <Text numberOfLines={1} style={[ui.label, { color, fontSize: small ? 13 : 14, flexShrink: 1 }]}>{title}</Text>
  </Action>;
}

export type Choice<T> = { value: T; title: string; icon?: LucideIcon; color?: string; disabled?: boolean };
export function Segments<T extends string | number>({ items, value, onChange, wide, small, accent, primary, style }: {
  items: Choice<T>[]; value: T; onChange: (value: T) => void; wide?: boolean; small?: boolean;
  accent?: boolean; primary?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return <View style={[ss.segment, wide && { alignSelf: 'stretch' }, style]}>
    {items.map(item => {
      const active = item.value === value;
      const color = active ? item.color ?? (accent ? c.onAccent : primary ? c.accent : c.text) : c.muted;
      const Icon = item.icon;
      return <Action label={item.title} key={item.value} selected={active} disabled={item.disabled}
        onPress={() => onChange(item.value)} style={[ss.option, wide && { flex: 1, paddingHorizontal: 6 },
          small && { minHeight: primary ? 36 : 34, paddingHorizontal: wide ? 3 : 9, gap: 5 },
          active && { backgroundColor: accent ? c.accent : primary ? c.tint : '#303642' },
          active && primary && { boxShadow: 'inset 0 0 0 1px #704029' }]}>
        {Icon && <Icon size={small ? 15 : 17} color={color} strokeWidth={2.2} />}
        <Text numberOfLines={1} style={[ui.label, { color, fontSize: small ? 12 : 14, flexShrink: 1 }]}>{item.title}</Text>
      </Action>;
    })}
  </View>;
}

export function ChoiceList<T extends string | number>({ items, value, onChange, label }: {
  items: Choice<T>[]; value: T; onChange: (v: T) => void; label: string;
}) {
  const [open, setOpen] = useState(false);
  const title = items.find(item => item.value === value)?.title ?? String(value);
  return <View style={{ gap: 5, maxWidth: '100%' }}>
    <Text style={ui.small}>{label}</Text>
    <Action label={label + ' · ' + title} tooltip={title} selected={open} onPress={() => setOpen(!open)} style={[ui.input, ui.split, { borderColor: open ? c.accent : '#393F4A', height: 'auto', minHeight: 44, paddingVertical: 8 }]}>
      <Text style={[ui.label, ui.grow]} numberOfLines={2}>{title}</Text>
      <ChevronDown size={16} color={c.muted} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
    </Action>
    {open && <View style={[ui.inset, ui.row, ui.wrap, { padding: 8, gap: 6 }]}>
      {items.map(o => <Action key={o.value} label={o.title} tooltip={o.title} disabled={o.disabled} selected={o.value === value}
        onPress={() => { onChange(o.value); setOpen(false); }} style={[ss.chip, { backgroundColor: value === o.value ? c.tint : c.control }]}>
        {o.value === value && <Check size={14} color={c.accent} />}
        <Text numberOfLines={2} style={[ui.small, { flexShrink: 1, color: value === o.value ? c.accent : c.text }]}>{o.title}</Text>
      </Action>)}
    </View>}
  </View>;
}
export function Toggle({ title, hint, value, onChange }: { title: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return <View style={[ui.split, { minHeight: 44, gap: 0 }]}>
    <Pressable accessible={false} focusable={false} tabIndex={-1} onPress={() => onChange(!value)}
      style={[ui.grow, { gap: 3, minHeight: 44, justifyContent: 'center', paddingRight: 12 }]}>
      <Text style={ui.label}>{title}</Text>{hint && <Text style={ui.small}>{hint}</Text>}
    </Pressable>
    <Switch accessibilityLabel={title} accessibilityHint={hint} value={value} onValueChange={onChange} trackColor={{ false: '#414855', true: c.accent }}
      thumbColor="#FFFFFF" ios_backgroundColor="#414855" {...(Platform.OS === 'web' && { activeThumbColor: '#FFFFFF' })} />
  </View>;
}
export function Input({ label, ...props }: TextInputProps & { label: string }) {
  const [focused, setFocused] = useState(false);
  return <View style={{ gap: 5, minWidth: 0 }}>
    <Text style={[ui.small, focused && { color: c.accent }]}>{label}</Text>
    <TextInput autoCorrect={false} autoCapitalize="none" maxLength={60} placeholderTextColor={c.faint} accessibilityLabel={label}
      selectionColor={c.accent} keyboardAppearance="dark" {...props}
      onFocus={e => { setFocused(true); props.onFocus?.(e); }}
      onBlur={e => { setFocused(false); props.onBlur?.(e); }}
      style={[ui.input, focused && { borderColor: c.accent }, props.style]} />
  </View>;
}
export function NumberInput({ label, value, onChange, min = 0, max = 100000, int = false }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; int?: boolean;
}) {
  const formatted = String(value).replace('.', ',');
  const [text, setText] = useState(formatted);
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { if (!focused) setText(formatted); }, [formatted, focused]);
  useEffect(() => { setInvalid(false); }, [value]);
  const handle = (s: string) => {
    setText(s);
    const input = s.trim().replace(',', '.');
    const n = Number(input);
    const valid = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(input)
      && n >= min && n <= max && (!int || Number.isInteger(n));
    setInvalid(!valid);
    // A partial number should never send a clamped command to the simulator.
    if (valid) onChange(n);
  };
  return <View style={{ gap: 4 }}>
    <Input label={label} value={text} keyboardType={min < 0 ? 'numbers-and-punctuation' : int ? 'number-pad' : 'decimal-pad'}
      maxLength={12} onFocus={() => { setFocused(true); setInvalid(false); }} onBlur={() => setFocused(false)} onChangeText={handle}
      style={invalid && { borderColor: c.red }} />
    {invalid && <Text accessibilityLiveRegion="polite" style={[ui.small, { color: c.red }]}>
      {int ? 'Целое число' : 'Число'} от {format(min)} до {format(max)}. {focused ? 'Сейчас' : 'Оставлено'} {formatted}.
    </Text>}
  </View>;
}
export function Row({ children }: PropsWithChildren) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
    {React.Children.map(children, child => child && <View style={{ flex: 1, minWidth: 114 }}>{child}</View>)}
  </View>;
}
export function Dot({ color = c.green, size = 8 }: { color?: string; size?: number }) {
  return <View style={{ width: size, height: size, backgroundColor: color, borderRadius: size }} />;
}
export function Dialog({ children, title, onClose, footer, width = 620, full = false, header, scrollEnabled = true, compactBody, contentKey, scrollRef, onScroll, keyboardDismissMode = 'on-drag' }: PropsWithChildren<{
  title: string; onClose: () => void; footer?: ReactNode; width?: number; full?: boolean; header?: ReactNode;
  scrollEnabled?: boolean; compactBody?: boolean; contentKey?: string; scrollRef?: React.Ref<React.ComponentRef<typeof ScrollView>>;
  onScroll?: React.ComponentProps<typeof ScrollView>['onScroll'];
  keyboardDismissMode?: React.ComponentProps<typeof ScrollView>['keyboardDismissMode'];
}>) {
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const narrow = w < 600;
  const low = h < 500;
  const pad = narrow ? 12 : low ? 16 : 22;
  const short = low || (compactBody && h < 822);
  const padding = narrow || low ? 8 : 20;
  const verticalSpace = Math.max(narrow || low ? 24 : short ? 40 : 48, insets.top + insets.bottom + 12);
  // Modal already dispatches Escape to onRequestClose on web. A second
  // keydown listener would also dismiss the screen under a confirmation.
  return <Modal transparent animationType="none" visible onRequestClose={onClose} statusBarTranslucent>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[ui.grow, ui.center, { backgroundColor: 'rgba(3,5,9,0.73)', paddingHorizontal: padding,
        paddingTop: Math.max(padding, insets.top), paddingBottom: Math.max(padding, insets.bottom) }]}>
      <Pressable accessibilityLabel="Закрыть окно" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View style={[ui.block, { width: '100%', maxWidth: full ? undefined : width, maxHeight: Math.max(160, h - verticalSpace), flexShrink: 1,
        height: full ? '100%' : undefined, overflow: 'hidden', borderColor: '#414752', boxShadow: '0px 14px 45px rgba(0,0,0,0.36)' }]}>
        {!full && <View style={[ui.row, { paddingHorizontal: pad, paddingVertical: low ? 6 : 12, borderBottomWidth: 1, borderColor: c.border }]}>
          <Text style={[ui.heading, ui.grow, (narrow || low) && { fontSize: 17 }]} numberOfLines={low ? 1 : 2}>{title}</Text>
          {header}
          <IconButton icon={X} label="Закрыть" onPress={onClose} filled />
        </View>}
        {full ? <View style={ui.grow}>{children}</View> :
          <ScrollView ref={scrollRef} key={contentKey} keyboardShouldPersistTaps="handled" keyboardDismissMode={keyboardDismissMode} scrollEnabled={scrollEnabled}
            onScroll={onScroll} scrollEventThrottle={onScroll ? 16 : undefined}
            indicatorStyle="white" scrollIndicatorInsets={{ top: 5, right: 3, bottom: 5 }}
            contentContainerStyle={{ paddingHorizontal: pad, paddingVertical: short ? 11 : compactBody ? 16 : pad,
              gap: short ? 9 : compactBody ? 12 : 16 }}>
            {children}
          </ScrollView>}
        {footer && <View style={[ui.row, ui.wrap, { paddingVertical: low ? 7 : 12, paddingHorizontal: pad,
          borderTopWidth: 1, borderColor: c.border, justifyContent: 'flex-end' }]}>{footer}</View>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
const ss = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, maxWidth: '100%', borderRadius: 10, paddingHorizontal: 16 },
  icon: { width: 35, height: 35, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 4, backgroundColor: '#101217', gap: 3, alignSelf: 'center', borderWidth: 1, borderColor: c.border },
  option: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 8, paddingHorizontal: 15 },
  chip: { maxWidth: '100%', minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8 },
});
