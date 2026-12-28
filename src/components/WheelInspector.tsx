import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MoveHorizontal, MoveVertical, Trash2 } from 'lucide-react-native';
import { mountedPorts, type Odometry, type Wheel, type WheelSlot } from '../model';
import { portLabel, type EncoderDevice } from '../devices';
import { axle } from '../chassis';
import { c, ChoiceList, IconButton, Input, Toggle, ui } from '../ui';
import { wheelNames } from '../wheels';

type NumericField = 'diameter' | 'ticks';
function Measurement({ field, value, onChange }: { field: NumericField; value: number; onChange: (value: number) => void }) {
  const diameter = field === 'diameter';
  const label = diameter ? 'Диаметр колеса, мм' : 'Импульсов на оборот';
  const formatted = Number.isFinite(value) ? String(value).replace('.', ',') : '';
  const [draft, setDraft] = useState(formatted);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setDraft(formatted); }, [focused, formatted]);
  const invalid = !(value >= 1 && value <= (diameter ? 2500 : 10000000));
  return <View style={[ui.grow, !diameter && { flex: 1.07 }]}>
    <Input label={label} value={draft} keyboardType="decimal-pad" maxLength={14} selectTextOnFocus
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onChangeText={text => {
        setDraft(text);
        const normalized = text.trim().replace(',', '.');
        onChange(/^\d+(?:\.\d*)?$/.test(normalized) ? Number(normalized) : NaN);
      }}
      style={[styles.value, invalid && styles.invalid]} />
  </View>;
}

export function WheelInspector({ od, selected, update, remove, encoders }: {
  encoders: EncoderDevice[];
  od: Odometry; selected: WheelSlot | undefined; update: (w: Wheel) => void; remove: () => void;
}) {
  const w = selected && od[selected];
  const cells = od.chassis.cells;
  const multi = cells.filter(p => axle(p) === 'left').length > 1 || cells.filter(p => axle(p) === 'right').length > 1;
  if (!w || !selected) return <View style={[styles.card, { justifyContent: 'center', gap: 16 }]}>
    <View style={styles.legend}>
      <MoveVertical size={21} color={c.muted} />
      <View style={[ui.grow, { gap: 2 }]}>
        <Text style={ui.label}>{multi ? 'Боковые колёса' : 'Левое и правое'}</Text>
        <Text style={ui.small}>{multi ? 'Для каждого борта берётся средний путь установленных колёс.'
          : 'Нужны для расчёта пути и поворота.'}</Text>
      </View>
    </View>
    <View style={ui.separator} />
    <View style={styles.legend}>
      <MoveHorizontal size={21} color={c.muted} />
      <View style={[ui.grow, { gap: 2 }]}>
        <Text style={ui.label}>Поперечное</Text>
        <Text style={ui.small}>{cells.some(p => axle(p) === 'side') ? 'Добавьте для измерения сдвига вбок.'
          : 'Для сдвига вбок добавьте ячейку в центре схемы.'}</Text>
      </View>
    </View>
  </View>;
  return <View key={selected} testID="wheel-inspector" style={styles.card}>
    <View style={ui.split}>
      <Text style={[ui.label, ui.grow, { fontSize: 15 }]}>{wheelNames[selected]}</Text>
      <IconButton icon={Trash2} label={'Снять ' + wheelNames[selected].toLowerCase()} color={c.red} size={17}
        style={{ marginRight: -6, marginVertical: -4, width: 40, height: 40 }} onPress={remove} />
    </View>
    <ChoiceList label="Энкодер" items={encoders.filter(d => d.id === w.deviceId || !mountedPorts(od).includes(d.port))
      .map(d => ({ value: d.id, title: portLabel(d) }))} value={w.deviceId ?? ''}
      onChange={deviceId => update({ ...w, deviceId, channel: encoders.find(d => d.id === deviceId)!.port })} />
    <View style={[ui.row, { alignItems: 'flex-end' }]}>
      <Measurement field="diameter" value={w.diameter} onChange={diameter => update({ ...w, diameter })} />
      <Measurement field="ticks" value={w.ticks} onChange={ticks => update({ ...w, ticks })} />
    </View>
    <Toggle title="Инвертировать счёт" value={w.inverted} onChange={inverted => update({ ...w, inverted })} />
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#14181E', borderWidth: 1, borderColor: c.border, borderRadius: 13,
    paddingHorizontal: 12, paddingVertical: 6, gap: 4, flexGrow: 1 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  value: { paddingHorizontal: 10, fontVariant: ['tabular-nums'] },
  invalid: { borderColor: c.red },
});
