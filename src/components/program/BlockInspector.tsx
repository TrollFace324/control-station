import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Check, ChevronDown, Plus, Trash2 } from 'lucide-react-native';
import { portLabel, type Device } from '../../devices';
import { format } from '../../model';
import { blockTitles, type Block, type Branch, type Comparison } from '../../program/blocks';
import { programPorts, unitFor } from '../../program/display';
import { optionsFor, rebind } from '../../program/editing';
import { parameterError, parameters, parseNumber, type Parameter } from '../../program/parameters';
import { Action, Button, c, Dot, IconButton, Input, Segments, Toggle, ui } from '../../ui';
import { blockColors } from './blockVisuals';

type Props = {
  block: Block;
  devices: Device[];
  change: (next: Block) => void;
  insertInto: (branch: Branch) => void;
  addBranch: (block: Extract<Block, { op: 'parallel' }>) => void;
  removeBranch: (index: number) => void;
};

// Keep long port names inside the inspector even when the list is open.
function DevicePicker({ options, selected, choose }: {
  options: Device[]; selected?: Device; choose: (device: Device) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const title = selected ? portLabel(selected) : 'Выберите устройство';
  const matches = options.filter(d => portLabel(d).toLowerCase().includes(query.trim().toLowerCase()));
  return <View style={{ gap: 5 }}>
    <Text style={ui.small}>Устройство</Text>
    {!options.length ? <Text style={ui.label}>Добавьте подходящее устройство на вкладке «Подключение».</Text> :
      <Action label={'Устройство · ' + title} tooltip={title} selected={open} onPress={() => { setOpen(!open); setQuery(''); }}
        style={[ui.input, ui.split, { height: 'auto', minHeight: 44, paddingVertical: 8 }, open && { borderColor: c.accent }]}>
        <Text style={[ui.label, ui.grow]} numberOfLines={2}>{title}</Text>
        <ChevronDown size={16} color={c.muted} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Action>}
    {open && <View style={[ui.inset, { padding: 6, gap: 4 }]}>
      {options.length > 6 && <Input label="Поиск по порту или названию" value={query} onChangeText={setQuery} />}
      {!matches.length && <Text style={ui.small}>Ничего не найдено</Text>}
      {matches.map(d => {
        const active = d.id === selected?.id;
        const shortPort = d.port.length <= 5;
        return <Action key={d.id} label={portLabel(d)} tooltip={portLabel(d)} selected={active}
          onPress={() => { if (!active) choose(d); setOpen(false); setQuery(''); }}
          style={[ui.row, { minHeight: 44, padding: 8, gap: 6, borderRadius: 8, backgroundColor: active ? c.tint : c.control }]}>
          {shortPort && <Text style={[ui.micro, { minWidth: 29, color: active ? c.accent : c.muted }]}>{d.port}</Text>}
          <View style={ui.grow}>
            {!shortPort && <Text style={ui.small}>{d.port}</Text>}
            <Text style={[ui.label, active && { color: c.accent }]} numberOfLines={2}>{d.name}</Text>
          </View>
          {active && <Check size={16} color={c.accent} />}
        </Action>;
      })}
    </View>}
  </View>;
}

const operators: Comparison[][] = [['>', '≥', '='], ['<', '≤', '≠']];

// Keep an unfinished decimal or minus sign while typing. A bad value must
// stay visible and prevent Apply instead of silently turning into a limit.
function Setting({ spec, set }: { spec: Parameter; set: (value: number) => void }) {
  const { label, value, min, integer } = spec;
  const display = Number.isFinite(value) ? String(value).replace('.', ',') : '';
  const [text, setText] = useState(display);
  const error = parameterError(spec);
  useEffect(() => {
    setText(current => Object.is(parseNumber(current), value) ? current : display);
  }, [value, display]);
  return <View style={{ gap: 4 }}>
    <Input label={label} value={text} keyboardType={min < 0 ? 'numbers-and-punctuation' : integer ? 'number-pad' : 'decimal-pad'}
      selectTextOnFocus maxLength={12} style={error && { borderColor: c.red }}
      onBlur={() => { if (!error) setText(display); }}
      onChangeText={s => {
        setText(s);
        const n = parseNumber(s);
        if (!Object.is(value, n)) set(n);
      }} />
    {error && <Text style={[ui.small, { color: c.red }]}>{error}</Text>}
  </View>;
}

export function BlockInspector({ block, devices, change, insertInto, addBranch, removeBranch }: Props) {
  const options = optionsFor(block.op, devices);
  const device = 'deviceId' in block ? options.find(d => d.id === block.deviceId) : undefined;
  const servo = device?.kind === 'servo' ? device : undefined;
  const specs = parameters(block, device);
  const field = (key: Parameter['key']) => <Setting spec={specs.find(item => item.key === key)!}
    set={n => change({ ...block, [key]: n })} />;
  const unit = unitFor(device);
  const sources = block.op === 'parallel' ? new Map(devices.map(d => [d.id, d])) : undefined;
  return <View style={ui.section}>
    <View style={ui.row}>
      <Dot color={blockColors[block.op]} size={12} />
      <Text style={[ui.label, ui.grow]}>{blockTitles[block.op]}</Text>
    </View>
    {'deviceId' in block && <DevicePicker options={options} selected={device} choose={d => change(rebind(block, d))} />}
    {block.op === 'servo' && <>
      <View style={{ gap: 6 }}>
        {field('angle')}
        {servo && <Segments wide value={block.angle} onChange={angle => change({ ...block, angle })}
          items={[...new Set([servo.min, servo.home, servo.max])].map(value => ({ value, title: value + '°' }))} />}
      </View>
      {field('speed')}
      <Toggle title="Ждать окончания поворота" value={block.wait} onChange={wait => change({ ...block, wait })} />
      {!block.wait && <Text style={ui.small}>Следующий блок запустится сразу, пока сервопривод поворачивается.</Text>}
    </>}
    {(block.op === 'dc' || block.op === 'bldc') && <>
      <View style={{ gap: 5 }}>
        {field('value')}
        {!parameterError(specs[0]!) && <Text style={ui.small}>От {format(specs[0]!.min)} до {format(specs[0]!.max)} {block.op === 'dc' ? '%' : 'об/мин'}</Text>}
      </View>
      <View style={{ gap: 5 }}>
        {field('ramp')}
        <Text style={ui.small}>{block.op === 'dc' ? 'Время до заданной мощности.' : 'Время до заданных оборотов.'}</Text>
      </View>
      <View style={{ gap: 5 }}>
        {field('seconds')}
        <Text style={ui.small}>Время работы после разгона. 0 – до новой команды мотору или до конца программы.</Text>
      </View>
    </>}
    {block.op === 'stop' && device?.kind === 'servo' && <Text style={ui.small}>Сервопривод удержит текущий угол.</Text>}
    {block.op === 'wait' && field('seconds')}
    {block.op === 'repeat' && <>
      {field('count')}
      <Button title="Добавить в цикл" icon={Plus} tone="light" onPress={() => insertInto('body')} />
    </>}
    {block.op === 'parallel' && sources && <>
      <Text style={ui.small}>Ветки стартуют вместе. Программа продолжится, когда завершатся все ветки.</Text>
      <Button title="Добавить ветку" icon={Plus} tone="light" onPress={() => addBranch(block)} />
      {block.branches.map((steps, index) => {
        const name = 'Ветка ' + (index + 1);
        const ports = programPorts(steps, sources);
        return <View style={[ui.row, { gap: 5 }]} key={index}>
          <Action label={'Добавить в ветку ' + (index + 1)} onPress={() => insertInto(index)}
            style={[ui.grow, ui.row, ui.inset, { paddingVertical: 9, paddingHorizontal: 12, gap: 5 }]}>
            <View style={ui.grow}>
              <Text style={ui.label}>{name}</Text>
              <Text style={ui.small} numberOfLines={1}>{ports || (steps.length ? 'Без устройств' : 'Пусто')}</Text>
            </View>
            <Plus color={c.accent} size={18} />
          </Action>
          {block.branches.length > 2 && <IconButton label={'Удалить ветку ' + (index + 1)}
            color={c.red} icon={Trash2} onPress={() => removeBranch(index)} size={18} />}
        </View>;
      })}
      <Text style={ui.small}>Каждым приводом управляет одна ветка. Читать один и тот же датчик можно в нескольких ветках.</Text>
    </>}
    {(block.op === 'if' || block.op === 'until') && <>
      <View style={{ gap: 5 }}>
        <Text style={ui.small}>Сравнение</Text>
        {operators.map(row => <View key={row.join('')} style={ui.row}>
          {row.map(operator => {
            const active = block.operator === operator;
            return <Action key={operator} label={'Сравнение · ' + operator} selected={active}
              onPress={() => change({ ...block, operator })}
              style={[ui.grow, ui.center, { minHeight: 44, borderRadius: 9, backgroundColor: active ? c.tint : c.control }]}>
              <Text style={[ui.num, active && { color: c.accent }]}>{operator}</Text>
            </Action>;
          })}
        </View>)}
      </View>
      <View style={[ui.row, { alignItems: 'flex-end' }]}>
        <View style={ui.grow}>
          {field('value')}
        </View>
        {!!unit && <Text numberOfLines={1} style={[ui.small, { maxWidth: '34%', marginBottom: 12 }]}>{unit}</Text>}
      </View>
      {block.op === 'if' ? <>
        <Button title="Добавить в «Если»" icon={Plus} tone="light" onPress={() => insertInto('body')} />
        <Button title="Добавить в «Иначе»" icon={Plus} tone="light" onPress={() => insertInto('otherwise')} />
      </> : <View style={{ gap: 5 }}>
        {field('timeout')}
        <Text style={ui.small}>Если условие не выполнится за это время, программа остановится.</Text>
      </View>}
    </>}
  </View>;
}
