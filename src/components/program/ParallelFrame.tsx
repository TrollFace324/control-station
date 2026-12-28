import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { ArrowDown, Merge, Plus } from 'lucide-react-native';
import type { Device } from '../../devices';
import type { Block } from '../../program/blocks';
import { programPorts } from '../../program/display';
import { Action, ui } from '../../ui';
import { blockColors, BranchBody, Shape } from './blockVisuals';
import { branchIndent, parallelRows } from './geometry';

type Parallel = Extract<Block, { op: 'parallel' }>;
type Props = {
  block: Parallel; depth: number; devices: ReadonlyMap<string, Device>;
  header: ReactNode; selected: boolean;
  renderBranch: (steps: Block[], i: number) => ReactNode;
  pickBranch: (i: number) => void; addBranch: () => void; after: () => void;
};

// Reserve enough room for deeply nested loops or conditions before deciding
// how many branches fit side by side. Narrow canvases keep the same numbering.
function deepestIndent(steps: Block[], depth: number): number {
  let indent = 0;
  for (const step of steps) {
    const children = step.op === 'parallel' ? step.branches : step.op === 'if' ? [step.body, step.otherwise]
      : step.op === 'repeat' ? [step.body] : [];
    for (const list of children) indent = Math.max(indent, branchIndent(depth) + deepestIndent(list, depth + 1));
  }
  return indent;
}

export function ParallelFrame({ block, depth, devices, header, selected, renderBranch, pickBranch, addBranch, after }: Props) {
  const [width, setWidth] = useState(0);
  const { id, branches } = block;
  const rows = useMemo(() => {
    const nested = branches.reduce((max, steps) => Math.max(max, deepestIndent(steps, depth + 1)), 0);
    return parallelRows(width, branches.length, depth, Math.max(0, nested - 36));
  }, [width, branches, depth]);
  const frame = { color: blockColors.parallel, depth, selected };
  const ports = useMemo(() => branches.map(list => programPorts(list, devices)), [branches, devices]);
  return <View testID={'parallel-' + id} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    {rows.map(({ columns, joints }, row) => <Fragment key={row}>
      <Shape {...frame} minHeight={39} inlet={rows[row - 1]?.joints} outlet={joints}>
        {row === 0 && header}
        <View style={{ flexDirection: 'row' }}>
          {columns.map(col => <Action key={col.index} label={'Выбрать ветку ' + (col.index + 1) + ' · ' + id}
            onPress={() => pickBranch(col.index)} style={[ui.row, width ? { width: col.width } : ui.grow,
              { minHeight: 39, gap: 6, paddingTop: row ? 6 : 0, paddingHorizontal: 12 }]}>
            <ArrowDown color="white" size={15} strokeWidth={2.5} />
            <Text style={[ui.label, { fontSize: 13, color: '#FFF' }]}>Ветка {col.index + 1}</Text>
            <Text style={[ui.micro, ui.grow, { color: '#E5FFF3', textAlign: 'right' }]} numberOfLines={1}>
              {ports[col.index]}
            </Text>
          </Action>)}
        </View>
      </Shape>
      <View style={{ flexDirection: 'row', zIndex: 1 }}>
        {columns.map(col => <View key={col.index} testID={'branch-' + id + '-' + col.index}
          style={width ? { width: col.width } : ui.grow}>
          <BranchBody {...frame} stretch>
            {renderBranch(branches[col.index]!, col.index)}
          </BranchBody>
        </View>)}
      </View>
    </Fragment>)}
    <Shape {...frame} inlet={rows.at(-1)?.joints} minHeight={44}>
      <View style={[ui.row, { paddingHorizontal: 10, paddingTop: 5 }]}>
        <Action label={'Продолжить после всех веток · ' + id} onPress={after} style={[ui.row, ui.grow, { minHeight: 39 }]}>
          <Merge size={16} color="white" style={{ transform: [{ rotate: '180deg' }] }} />
          <Text style={[ui.micro, { flexShrink: 1, color: '#FFF' }]}>После всех веток</Text>
        </Action>
        <Action label={'Добавить ветку · ' + id} onPress={addBranch}
          style={[ui.row, ui.center, { height: 33, paddingHorizontal: 10, gap: 4, borderWidth: 1, borderColor: '#FFFFFF99', borderRadius: 8 }]}>
          <Plus size={15} color="#FFF" />
          {width >= 280 && <Text style={[ui.micro, { color: 'white' }]}>Ветка</Text>}
        </Action>
      </View>
    </Shape>
  </View>;
}
