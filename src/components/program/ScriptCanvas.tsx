import { useId, useMemo, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg';
import { AlertCircle, Flag, GripVertical, Plus, Redo2, Trash2, Undo2, WandSparkles } from 'lucide-react-native';
import type { Device } from '../../devices';
import { blockTitles, issueForBlock, operations, parallelIssue, type Block, type Op } from '../../program/blocks';
import { optionsFor, slotKey, type Slot } from '../../program/editing';
import { Action, Button, c, IconButton, ui } from '../../ui';
import { blockColors, blockIcons, BranchFrame, CommandText, JoinMarker, paletteTitles, Shape } from './blockVisuals';
import { ParallelFrame } from './ParallelFrame';
import { DragSource, useTouchList, type DragHandler, type useProgramDrag } from './drag';

export function DeleteTarget({ active }: { active: boolean }) {
  return <View pointerEvents="none" testID="palette-drop" style={[StyleSheet.absoluteFill, {
    backgroundColor: active ? '#301A21' : c.panel, padding: 9, zIndex: 5,
  }]}>
    <View style={[ui.center, ui.grow, { borderWidth: 2, borderRadius: 13, borderStyle: active ? 'solid' : 'dashed',
      borderColor: active ? c.red : '#B65660' }]}>
      <Trash2 size={active ? 42 : 34} color={active ? c.red : '#C76D78'} />
    </View>
  </View>;
}

export function Palette({ devices, onDrag, add, small, tapOnly, sample }: {
  devices: Device[]; onDrag: DragHandler; add: (op: Op) => void; small: boolean; tapOnly?: boolean; sample?: () => void;
}) {
  const groups = [{ title: 'Действия', items: operations.slice(0, 4) }, { title: 'Логика', items: operations.slice(4) }];
  const { height, width } = useWindowDimensions();
  const short = height < (tapOnly ? 800 : 880);
  const tight = short && height < (tapOnly ? 720 : 800);
  const narrowTile = tapOnly && width < 415;
  const compactLabel = small || narrowTile;
  const list = useTouchList();
  return <ScrollView ref={list.scroll} {...list.props} testID="program-palette" keyboardShouldPersistTaps="handled" style={ui.grow}
    contentContainerStyle={{ padding: 14, paddingTop: short ? 8 : 14, gap: tight ? 9 : short ? 13 : 21, paddingBottom: short ? 10 : 22 }} indicatorStyle="white">
    {tapOnly && sample && <Button title="Вставить пример" tone="light" icon={WandSparkles} onPress={sample} />}
    {groups.map(group => <View key={group.title} style={[{ gap: tight ? 7 : short ? 9 : 11 },
      tapOnly && { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 0 }]}>
      {!(tapOnly && tight) && <Text style={[ui.small, tapOnly && { width: '100%' }]}>{group.title}</Text>}
      {group.items.map(op => {
        const available = op === 'wait' || op === 'repeat' || op === 'parallel' || !!optionsFor(op, devices).length;
        const Icon = narrowTile && !available ? AlertCircle : blockIcons[op];
        const label = 'Добавить блок · ' + blockTitles[op];
        const shape = <Shape color={blockColors[op]} compact minHeight={tapOnly ? 44 : tight ? 38 : short ? 41 : 43}>
          <View style={[ui.row, { paddingHorizontal: tapOnly ? 8 : 10, paddingTop: 4, paddingVertical: 7, gap: compactLabel ? 6 : 8 }]}>
            <Icon size={17} color={narrowTile && !available ? '#FFE0BD' : 'white'} />
            <Text style={[ui.label, ui.grow, { fontSize: compactLabel ? 12 : 13, color: 'white' }]}>{paletteTitles[op]}</Text>
            {!narrowTile && (available ? <Plus size={15} strokeWidth={2.25} color="#FFFFFFBB" /> : <AlertCircle size={15} color="#FFE0BD" />)}
          </View>
        </Shape>;
        return tapOnly ? <Action key={op} label={label} style={{ width: '48.5%' }} testID={'palette-' + op} onPress={() => add(op)}>{shape}</Action> :
          <DragSource key={op} swipe={list.swipe} label={label} testID={'palette-' + op}
            onDrag={onDrag} source={op} onTap={() => add(op)}>{shape}</DragSource>;
      })}
    </View>)}
    {sample && <Text style={ui.small}>{tapOnly ? 'Нажмите на блок и задайте параметры. Вся цепочка видна на вкладке «Программа».'
      : 'Нажмите или перетащите блок в программу.'}</Text>}
  </ScrollView>;
}

type Drag = ReturnType<typeof useProgramDrag>;
interface CanvasProps {
  title: string; blocks: Block[]; count: number; devices: Device[]; selected?: string; target: Slot;
  choose: (step: Block) => void; pickSlot: (slot: Slot) => void;
  addBranch: (block: Extract<Block, { op: 'parallel' }>) => void;
  undo?: () => void; redo?: () => void; sample: () => void;
  drag: Drag; compact: boolean; picking: boolean; hasParallel: boolean;
}

export function ScriptCanvas({ title, blocks, count, devices, selected, target, choose, pickSlot, addBranch, undo, redo, sample, drag, compact, picking, hasParallel }: CanvasProps) {
  const grid = 'script' + useId().replace(/[^a-z0-9]/gi, '');
  const targetKey = slotKey(target);
  const byId = useMemo(() => new Map(devices.map(d => [d.id, d])), [devices]);
  const focus = drag.preview?.focus;
  // A drag can start on an unselected block. Keep selection intact on cancellation.
  const moving = drag.preview?.source;
  const highlighted = moving && typeof moving !== 'string' ? moving.id : selected;
  function connection(slot: Slot, empty: boolean, last: boolean): ReactNode {
    const key = slotKey(slot);
    const hover = focus === key;
    const here = !drag.preview && key === targetKey;
    const parallel = typeof slot.branch === 'number';
    const title = typeof slot.branch === 'number' ? 'Добавить блок в ветку ' + (slot.branch + 1)
      : slot.parent ? slot.branch === 'otherwise' ? 'Добавить в ветку «Иначе»' : 'Добавить внутрь' : 'Добавить блок';
    // The target stays measurable, but contributes zero height to the stack.
    if (!last) return <View key={key} collapsable={false} ref={ref => drag.register(slot, ref)} pointerEvents="none"
      style={{ height: 2, marginVertical: -1, zIndex: 2 }}>
      {(hover || here) && <JoinMarker hover={hover} />}
    </View>;
    const minHeight = empty ? 58 : 40;
    return <View key={key} collapsable={false} ref={ref => drag.register(slot, ref)} testID={'insert-' + key}
      style={parallel && { flexGrow: 1 }}>
      <Shape color={hover ? c.tint : here ? '#30251F' : parallel ? '#141920' : '#191E26'} minHeight={minHeight}
        stretch={parallel} selected={hover || here} dashed={empty || hover || here} outlet={slot.parent ? 0 : null}>
        <Action label={title} onPress={() => pickSlot(slot)} style={parallel && { flexGrow: 1 }}>
          {/* Keep the label directly below the last command, even when another
              branch extends several screens further down. The entire slot accepts a tap. */}
          <View style={[ui.center, ui.row, { minHeight, paddingTop: 4, paddingHorizontal: 10 }]}>
            <Plus size={15} color={hover || here ? c.accent : c.muted} />
            <Text style={[ui.micro, { flexShrink: 1 }, (hover || here) && { color: c.accent }]}>
              {here && picking ? 'Выберите команду слева' : empty ? parallel ? 'Добавить блок' : title : 'Вставить здесь'}
            </Text>
          </View>
        </Action>
      </Shape>
    </View>;
  }
  function list(steps: Block[], parent: string | null = null, branch: Slot['branch'] = 'body', depth = 0, inParallel = false): ReactNode {
    const pieces: ReactNode[] = [];
    steps.forEach((b, i) => {
      pieces.push(connection({ parent, branch, index: i }, false, false));
      const d = 'deviceId' in b && b.deviceId ? byId.get(b.deviceId) : undefined;
      const color = blockColors[b.op];
      const Icon = blockIcons[b.op];
      const problem = b.op === 'parallel' ? parallelIssue(b, byId) : issueForBlock(b, d);
      const isSelected = highlighted === b.id;
      // Only the handle and command text are draggable. The frame sits behind
      // them so hover never changes the colour of just the header.
      const header = <DragSource testID={'move-' + b.id} swipe={drag.swipe} label={'Блок · ' + blockTitles[b.op] + ' · ' + b.id}
        onTap={() => choose(b)} source={b} onDrag={drag.handle} selected={isSelected}>
        <View style={[ui.row, { minHeight: 50, paddingHorizontal: 9, paddingTop: 13, paddingBottom: 9, gap: 6 }]}>
          <GripVertical size={17} color="#FFFFFFAA" />
          {!compact && depth < 3 && !inParallel && <Icon size={18} color="white" />}
          <View style={[ui.row, ui.wrap, ui.grow, { gap: 6 }]}>
            <CommandText b={b} d={d} />
          </View>
          {problem && <AlertCircle size={17} color="#FFE08C" />}
        </View>
      </DragSource>;
      pieces.push(<View key={b.id} testID={'step-' + b.id}>
        {b.op === 'parallel' ? <ParallelFrame block={b} depth={depth} devices={byId} header={header} selected={isSelected}
          renderBranch={(items, n) => list(items, b.id, n, depth + 1, true)}
          pickBranch={n => pickSlot({ parent: b.id, branch: n, index: b.branches[n]!.length })}
          addBranch={() => addBranch(b)} after={() => pickSlot({ parent, branch, index: i + 1 })} />
        : 'body' in b ? <BranchFrame color={color} depth={depth} header={header} selected={isSelected}
          alternate={b.op === 'if' ? list(b.otherwise, b.id, 'otherwise', depth + 1, inParallel) : undefined}
          pickElse={b.op === 'if' ? () => pickSlot({ parent: b.id, branch: 'otherwise', index: b.otherwise.length }) : undefined}>
          {list(b.body, b.id, 'body', depth + 1, inParallel)}
        </BranchFrame> : <Shape color={color} selected={isSelected}>{header}</Shape>}
      </View>);
    });
    pieces.push(connection({ parent, branch, index: steps.length }, !steps.length, true));
    return pieces;
  }
  return <View style={[ui.grow, { backgroundColor: '#0E1117', overflow: 'hidden' }]} testID="program-canvas">
    <View style={[ui.row, { minHeight: 52, paddingHorizontal: 14, backgroundColor: '#171A20', borderBottomWidth: 1, borderColor: c.line }]}>
      <Text style={[ui.label, ui.grow]}>Программа</Text>
      <Text style={ui.small}>{count} бл.</Text>
      <IconButton label="Отменить правку" icon={Undo2} disabled={!undo} onPress={() => undo?.()} size={17} />
      <IconButton label="Вернуть правку" icon={Redo2} disabled={!redo} onPress={() => redo?.()} size={17} />
    </View>
    <View ref={drag.viewport} collapsable={false} style={[ui.grow, { overflow: 'hidden' }]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%">
          <Defs><Pattern id={grid} width={20} height={20} patternUnits="userSpaceOnUse"><Circle cx={10} cy={10} r={1.1} fill="#272D37" /></Pattern></Defs>
          <Rect width="100%" height="100%" fill={'url(#' + grid + ')'} />
        </Svg>
      </View>
      <ScrollView ref={drag.scroll} {...drag.props} style={ui.grow}
        contentContainerStyle={{ paddingHorizontal: compact ? 12 : 23, paddingTop: 19, paddingBottom: 64 }}
        keyboardShouldPersistTaps="handled" testID="program-scroll" indicatorStyle="white">
        <View style={{ maxWidth: hasParallel ? 940 : 630, width: '100%', alignSelf: 'center' }}>
          <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
            <Shape color="#E99A36" inlet={null} compact>
              <Action label="Вставить в начало" onPress={() => pickSlot({ parent: null, branch: 'body', index: 0 })}
                style={[ui.row, { paddingHorizontal: 14, paddingVertical: 10, minHeight: 43 }]}>
                <Flag size={17} color="#392005" fill="#392005" />
                <Text style={[ui.label, { color: '#34200A', flexShrink: 1, fontSize: 13 }]}>
                  {title ? 'При нажатии «' + title + '»' : 'При нажатии кнопки'}
                </Text>
              </Action>
            </Shape>
          </View>
          {list(blocks)}
          {!count && <View style={[ui.center, { paddingHorizontal: 14, paddingVertical: 30, gap: 16 }]}>
            <WandSparkles size={29} color={c.accent} />
            <Text style={ui.title}>С чего начать?</Text>
            <Text style={[ui.body, ui.muted, { maxWidth: 310, textAlign: 'center' }]}>Выберите команду в палитре или вставьте пример для подключённых устройств.</Text>
            <Button title="Вставить пример" tone="light" onPress={sample} />
          </View>}
        </View>
      </ScrollView>
    </View>
  </View>;
}
