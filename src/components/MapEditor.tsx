import { useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Flag, Map, Settings2 } from 'lucide-react-native';
import { activeStart, format, patchStart, setStartCell, type Field, type Odometry } from '../model';
import { center } from '../odometry';
import { Action, c, Input, NumberInput, Segments, Toggle, ui } from '../ui';
import { StartMap } from './Arena';
import { WheelEditor } from './WheelEditor';
import { isEncoder, type Device } from '../devices';

export type MapTab = 'start' | 'od' | 'look';
const headings = [
  { heading: 0, icon: ArrowUp }, { heading: 90, icon: ArrowRight },
  { heading: 180, icon: ArrowDown }, { heading: 270, icon: ArrowLeft },
];

// Keep validation under the whole compass so a bad number cannot push
// the four direction buttons away from the angle being edited.
function Course({ value, wide, onChange }: { value: number; wide: boolean; onChange: (degrees: number) => void }) {
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const edit = (text: string) => {
    const raw = text.trim().replace(',', '.');
    const valid = /^\+?\d+(?:\.0*)?$/.test(raw) && Number(raw) < 360;
    setDraft(text);
    setInvalid(!valid);
    if (valid) onChange(Number(raw));
  };
  return <>
    <View style={[ui.row, { alignItems: 'flex-end', gap: 6 }]}>
      <View style={{ width: 76 }}>
        <Input label="Курс, °" value={draft ?? String(value)} keyboardType="number-pad" selectTextOnFocus
          onChangeText={edit} onFocus={() => setInvalid(false)} onBlur={() => setDraft(undefined)}
          style={invalid && { borderColor: c.red }} />
      </View>
      {headings.map(({ heading, icon: Icon }) => {
        const active = value === heading;
        return <Action key={heading} label={'Курс ' + heading + '°'} selected={active}
          onPress={() => { setInvalid(false); setDraft(undefined); onChange(heading); }}
          style={[ui.grow, ui.center, { height: 44, borderRadius: 10, backgroundColor: active ? c.tint : c.control }]}>
          <Icon color={active ? c.accent : c.text} size={19} />
          <Text style={[ui.micro, active && { color: c.accent }]}>{heading}°</Text>
        </Action>;
      })}
    </View>
    {invalid ? <Text accessibilityLiveRegion="polite" style={[ui.small, { color: c.red }]}>
      Введите целое число от 0 до 359°. Текущий курс · {value}°.
    </Text> : wide && <Text style={ui.small}>Курс отсчитывается по часовой стрелке. Введите угол от 0 до 359° или выберите направление.</Text>}
  </>;
}

export function MapEditor({ field, onChange, setDragging, tab, setTab, devices }: {
  devices: Device[];
  field: Field; onChange: (m: Field) => void; setDragging: (value: boolean) => void;
  tab: MapTab; setTab: (tab: MapTab) => void;
}) {
  const { width, height } = useWindowDimensions();
  const wide = width >= 680;
  // Keep all eight starts and the angle controls visible together.
  const mapSize = wide ? Math.min(400, width - 370, Math.max(280, height - 460))
    : Math.min(350, Math.max(250, height - 526));
  const od = field.odometry;
  const start = activeStart(field);
  const mid = center(start.cell, od.tile);
  const setOd = (config: Partial<Odometry>) => onChange({ ...field, odometry: { ...od, ...config } });
  const setHeading = (heading: number) => onChange(patchStart(field, { heading }));
  return <>
    <Segments wide value={tab} onChange={setTab}
      items={[{ value: 'start', title: 'Старт', icon: wide ? Flag : undefined },
        { value: 'od', title: 'Энкодеры', icon: wide ? Settings2 : undefined },
        { value: 'look', title: 'Вид карты', icon: wide ? Map : undefined }]} />
    {tab === 'start' && <>
      <View style={[ui.section, wide && { flexDirection: 'row', alignItems: 'center', gap: 22 }]}>
        <View style={{ width: '100%', maxWidth: mapSize, alignSelf: 'center' }}>
          <StartMap field={field} onCell={cell => onChange(setStartCell(field, cell))} />
        </View>
        <View style={[wide && ui.grow, { gap: wide ? 14 : 9 }]}>
          <Text style={ui.body}>Выберите старт на красной или синей клетке. Её цвет определяет союз.</Text>
          <View style={ui.row}>
            {([['X', mid.x], ['Y', mid.y]] as const).map(([axis, n]) =>
              <View key={axis} style={[ui.inset, ui.grow, ui.split, { paddingHorizontal: 10, paddingVertical: 9, gap: 4 }]}>
                <Text style={ui.small}>{axis}</Text>
                <Text style={[ui.num, { fontSize: width < 375 ? 14 : 16 }]}>{format(n)} <Text style={ui.small}>мм</Text></Text>
              </View>)}
          </View>
          <Course key={field.alliance} value={start.heading} wide={wide} onChange={setHeading} />
        </View>
      </View>
    </>}
    {tab === 'od' && <WheelEditor encoders={devices.filter(isEncoder)} od={od} update={setOd} setDragging={setDragging} />}
    {tab === 'look' && <View style={[ui.section, wide && { flexDirection: 'row', alignItems: 'center', gap: 24 }]}>
      {wide && <View style={{ width: Math.min(275, width - 455) }}><StartMap field={field} /></View>}
      <View style={[ui.section, wide && ui.grow]}>
        <Toggle title="Выбирать клетки при управлении" hint="Позволяет менять и подтверждать старт на карте."
          value={field.interactive} onChange={interactive => onChange({ ...field, interactive })} />
        <Toggle title="Центральная конструкция" value={field.showTower} onChange={showTower => onChange({ ...field, showTower })} />
        <Toggle title="Выводить X и Y робота" value={field.coordinates} onChange={coordinates => onChange({ ...field, coordinates })} />
        <View style={ui.separator} />
        <View style={[ui.row, { gap: 18 }]}>
          <View style={ui.grow}>
            <NumberInput label="Сторона клетки, мм" min={1} max={20000} value={od.tile} onChange={tile => setOd({ tile })} />
          </View>
          <View style={[ui.grow, { gap: 6 }]}>
            <Text style={ui.small}>Сторона поля</Text>
            <Text style={ui.num}>{format(od.tile * 6)} <Text style={ui.small}>мм</Text></Text>
          </View>
        </View>
      </View>
    </View>}
  </>;
}
