import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Platform, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { AlertCircle, ArrowDown, ArrowUp, Blocks, Check, ChevronDown, ChevronRight, Copy, Layers, SlidersHorizontal, Trash2, X } from 'lucide-react-native';
import { programNameIssue, type Program } from '../../model';
import { programIssue, walk, type Block, type Branch } from '../../program/blocks';
import { cloneBlock, devicesForSlot, dropBlock, example, idSource, listAt, locate, newBlock, updateBlock, type Slot } from '../../program/editing';
import { asScript, historyStep, newScript, record, removeBlock, startDraft, withSelection, type Frame, type ScriptDraft } from '../../program/scripts';
import type { Workspace } from '../../sections';
import { Action, Button, c, Dialog, IconButton, Segments, ui } from '../../ui';
import { BlockInspector } from './BlockInspector';
import { FloatingBlock, useProgramDrag, type Source } from './drag';
import { ProgramList, ProgramTabs } from './ProgramTabs';
import { DeleteTarget, Palette, ScriptCanvas } from './ScriptCanvas';

type Pane = 'palette' | 'canvas' | 'params';
type DialogMode = 'section' | 'discard' | 'programs';
type Props = {
  panel: Workspace; initial: Program; adding?: boolean; programId?: string; save: (m: Program, section: string) => void; close: () => void; remove: () => void;
};

export function ProgramEditor({ panel, initial, adding, programId, save, close, remove }: Props) {
  const { width } = useWindowDimensions();
  const narrow = width < 680;
  const wide = width >= 1000;
  const devices = panel.devices ?? [];
  const [dialog, setDialog] = useState<DialogMode>();
  const [section, setSection] = useState(panel.active);
  const [name, setName] = useState(initial.title);
  const moduleName = useRef<ComponentRef<typeof TextInput>>(null);
  const programName = useRef<ComponentRef<typeof TextInput>>(null);
  const [drafts, setDrafts] = useState(() => initial.programs.map(startDraft));
  const [index, setIndex] = useState(() => Math.max(0, drafts.findIndex(d => d.id === programId)));
  const current = drafts[index]!;
  const { now, past, future } = current;
  const [pane, setPane] = useState<Pane>(!now.blocks.length ? 'palette' : narrow ? 'canvas' : 'params');
  const [notice, setNotice] = useState('');
  const [picking, setPicking] = useState(false);
  const { blocks, target } = now;
  const all = useMemo(() => [...walk(blocks)], [blocks]);
  const selected = all.find(b => b.id === now.selected);
  const at = selected && locate(blocks, selected.id);
  const programs = useMemo(() => drafts.map(asScript), [drafts]);
  const issues = useMemo(() => programs.map(script => {
    const message = programNameIssue(programs, script);
    return message ? { id: '', message, invalidName: true } : programIssue(script.blocks, devices);
  }), [programs, devices]);
  const issue = issues[index];
  const problem = issue ? index : issues.findIndex(Boolean);
  // A new, empty canvas already explains how to add its first command.
  // Name errors still need to be visible before a block is added.
  const tabErrors = issues.map((error, i) => !!error && (i !== index || !!blocks.length || 'invalidName' in error));
  const sectionName = panel.sections.find(s => s.id === section)?.title;
  const shared = panel.sections.filter(s => s.id !== panel.active && s.cards.some(card => card.id === initial.id));
  const changed = name !== initial.title || section !== panel.active || drafts.length !== initial.programs.length ||
    drafts.some((s, i) => s.id !== initial.programs[i]?.id || s.title !== initial.programs[i]?.title || s.now.blocks !== initial.programs[i]?.blocks);

  function changeCurrent(update: (draft: ScriptDraft) => ScriptDraft) {
    setDrafts(items => items.map(item => item.id === current.id ? update(item) : item));
  }
  function selectProgram(i: number, items = drafts) {
    const next = items[i]!;
    drag.cancel();
    setNotice('');
    setPicking(false);
    setIndex(i);
    setPane(!next.now.blocks.length ? 'palette' : narrow ? 'canvas' : next.now.selected ? 'params' : 'palette');
    const position = next.now.selected && locate(next.now.blocks, next.now.selected);
    if (position) drag.reveal(position);
  }
  function addProgram(copy: boolean) {
    const created = newScript(programs, copy ? programs[index] : undefined);
    const list = [...drafts, startDraft(created)];
    setDrafts(list);
    selectProgram(list.length - 1, list);
  }
  function deleteProgram() {
    if (drafts.length === 1) return;
    const list = drafts.filter(d => d.id !== current.id);
    setDrafts(list);
    selectProgram(Math.min(index, list.length - 1), list);
  }
  function moveProgram(delta: number) {
    const to = index + delta;
    if (!drafts[to]) return;
    const list = [...drafts];
    list.splice(index, 1);
    list.splice(to, 0, current);
    setDrafts(list);
    setIndex(to);
  }

  function commit(next: Frame) {
    setPicking(false);
    setNotice('');
    changeCurrent(draft => record(draft, next));
  }
  function restore(direction: 'undo' | 'redo') {
    const next = historyStep(current, direction);
    setPicking(false);
    changeCurrent(() => next);
    setNotice('');
    if (pane === 'params' && !next.now.selected) setPane('palette');
    const position = next.now.selected && locate(next.now.blocks, next.now.selected);
    if (position) drag.reveal(position);
  }
  const undo = past.length ? () => restore('undo') : undefined;
  const redo = future.length ? () => restore('redo') : undefined;
  const choose = (b: Block) => {
    setPicking(false);
    setNotice('');
    setPane('params');
    changeCurrent(d => ({ ...d, now: withSelection(d.now.blocks, b) }));
  };
  const pickSlot = (slot: Slot) => {
    setPicking(true);
    setPane('palette');
    setNotice('');
    changeCurrent(d => ({ ...d, now: {
      ...d.now, target: slot, selected: typeof slot.branch === 'number' && slot.parent ? slot.parent : d.now.selected,
    } }));
  };
  function insert(source: Source, to: Slot) {
    const outputs = source === 'dc' || source === 'bldc' || source === 'servo' || source === 'stop';
    const available = outputs ? devicesForSlot(blocks, to, devices) : devices;
    const b = typeof source === 'string' ? newBlock(source, available, idSource(blocks)()) : source;
    const updated = dropBlock(blocks, b, to);
    if (updated === blocks) {
      if (!locate(blocks, b.id)) setNotice('Достигнут предел вложенности. Выберите место выше в программе.');
      return;
    }
    commit(withSelection(updated, b));
    setPane('params');
    const position = locate(updated, b.id);
    if (position) drag.reveal(position);
  }
  const drag = useProgramDrag(insert, deleteBlock);
  const moving = drag.preview?.source;
  const sample = () => {
    const result = example(devices);
    const first = result[0];
    commit(withSelection(result, first && 'body' in first ? first.body[0] : first));
    setPane('params');
  };
  function insertInto(branch: Branch) {
    if (!selected || (!('body' in selected) && selected.op !== 'parallel')) return;
    const slot = { parent: selected.id, branch, index: 0 };
    slot.index = listAt(blocks, slot).length;
    pickSlot(slot);
    drag.reveal(slot);
  }
  function addBranch(block: Extract<Block, { op: 'parallel' }>) {
    const next = { ...block, branches: [...block.branches, []] };
    const slot = { parent: block.id, branch: block.branches.length, index: 0 };
    commit({ blocks: updateBlock(blocks, block.id, next), selected: block.id, target: slot });
    setPicking(true);
    setPane('palette');
    drag.reveal(slot);
  }
  function removeBranch(i: number) {
    if (selected?.op !== 'parallel' || selected.branches.length <= 2 || !selected.branches[i]) return;
    const next = { ...selected, branches: selected.branches.filter((_, n) => n !== i) };
    commit(withSelection(updateBlock(blocks, next.id, next), next));
    if (at) drag.reveal(at);
  }
  function deleteBlock(id: string) {
    const next = removeBlock(now, id);
    if (next === now) return;
    commit(next);
    if (!next.selected || narrow) setPane(narrow ? 'canvas' : 'palette');
    drag.reveal(next.target);
  }
  function dismiss() {
    if (drag.preview) drag.cancel();
    else if (changed) setDialog('discard');
    else close();
  }
  useEffect(() => {
    if (Platform.OS !== 'web' || dialog || drag.preview) return;
    const shortcut = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.target as HTMLElement)?.matches?.('input, textarea, [contenteditable=true]')) return;
      const key = e.code;
      if (key !== 'KeyZ' && key !== 'KeyY') return;
      e.preventDefault();
      if (e.shiftKey || key === 'KeyY') redo?.();
      else undo?.();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [undo, redo, dialog, drag.preview]);

  const parent = all.find(b => b.id === target.parent);
  const where = typeof target.branch === 'number' ? 'Ветка ' + (target.branch + 1)
    : parent?.op === 'repeat' ? 'Цикл' : parent?.op === 'if' ? target.branch === 'body' ? 'Если' : 'Иначе' : 'Программа';
  const hint = <Text style={[ui.micro, { color: c.accent }]}>{where} · позиция {target.index + 1}</Text>;
  const palette = <>
    {!wide && (picking || !!parent || narrow) && <View style={[ui.row, ui.wrap, { paddingHorizontal: 15, paddingVertical: 6 }]}>
      <Text style={ui.micro}>Вставка</Text>{hint}
    </View>}
    <Palette devices={devices} add={op => insert(op, target)} onDrag={drag.handle} small={wide && width < 1120}
      tapOnly={narrow} sample={blocks.length ? undefined : sample} />
  </>;
  const heading = { minHeight: 52, paddingHorizontal: 15, justifyContent: 'center' as const, borderBottomWidth: 1, borderColor: c.line };
  const params = <View testID="program-parameters" style={ui.grow}>
    {selected && at ? <>
      <View style={[ui.split, { padding: 11, gap: 5 }]}>
        <IconButton filled icon={ArrowUp} label="Переместить выше" disabled={at.index === 0}
          onPress={() => insert(selected, { ...at, index: at.index - 1 })} />
        <IconButton filled icon={ArrowDown} label="Переместить ниже" disabled={at.index + 1 >= listAt(blocks, at).length}
          onPress={() => insert(selected, { ...at, index: at.index + 2 })} />
        <View style={ui.grow} />
        <IconButton filled icon={Copy} label="Дублировать блок" onPress={() => insert(cloneBlock(selected, idSource(blocks)), { ...at, index: at.index + 1 })} />
        <IconButton filled icon={Trash2} label="Удалить блок" color={c.red} onPress={() => deleteBlock(selected.id)} />
      </View>
      <ScrollView key={current.id + ':' + selected.id} style={ui.grow} keyboardShouldPersistTaps="handled" indicatorStyle="white"
        contentContainerStyle={{ padding: 15, paddingTop: 6, paddingBottom: 26 }}>
        <BlockInspector block={selected} devices={devices} insertInto={insertInto}
          addBranch={addBranch} removeBranch={removeBranch}
          change={b => commit({ ...now, blocks: updateBlock(blocks, b.id, b) })} />
      </ScrollView>
    </> : <View style={{ padding: 18, gap: 13 }}>
      <SlidersHorizontal color={c.muted} size={22} />
      <Text style={ui.label}>Выберите блок</Text>
      <Text style={ui.small}>Здесь можно изменить устройство, значение и время выполнения команды.</Text>
    </View>}
  </View>;
  const canvas = <ScriptCanvas key={current.id} title={current.title.trim()} blocks={blocks} count={all.length} devices={devices} selected={now.selected}
    target={target} choose={choose} pickSlot={pickSlot} addBranch={addBranch} undo={undo} redo={redo} sample={sample} drag={drag} compact={width < 1110}
    picking={picking && !narrow && (wide || pane !== 'params')} hasParallel={all.some(b => b.op === 'parallel')} />;
  function showPane(next: Pane) {
    setPane(next);
    // On phones the canvas unmounts while adjusting a command. Return to
    // that command (or the chosen insertion point), even in a long script.
    if (narrow && next === 'canvas' && pane !== 'canvas') drag.reveal(picking || !at ? target : at);
  }
  const tabs = <Segments<Pane> wide small value={!narrow && pane === 'canvas' ? 'palette' : pane} onChange={showPane}
    items={narrow ? [{ value: 'palette', title: 'Блоки' }, { value: 'canvas', title: 'Программа' }, { value: 'params', title: 'Параметры' }]
      : [{ value: 'palette', title: 'Блоки' }, { value: 'params', title: 'Параметры' }]} />;
  const message = notice || (!name.trim() ? 'Укажите название модуля.'
    : issue ? (tabErrors[index] ? issue.message : '')
    : problem >= 0 ? '«' + (programs[problem]!.title || 'Без названия') + '» · ' + issues[problem]!.message : '');
  const sectionLabel = adding ? 'Раздел' : 'Переместить в раздел';
  const actions = <>
    {!adding && <IconButton label="Удалить модуль" icon={Trash2} color={c.red} onPress={remove} />}
    {narrow && <View style={ui.grow} />}
    <Button title="Отмена" tone="plain" small={!wide} onPress={dismiss} />
    <Button title={adding ? 'Добавить' : 'Применить'} icon={Check} small={!wide} disabled={!name.trim() || problem >= 0}
      onPress={() => save({ ...initial, title: name.trim(), programs }, section)} />
  </>;
  return <Dialog full title="Функциональный модуль" onClose={dismiss}>
    <View ref={drag.root} collapsable={false} style={ui.grow} testID="program-editor">
      <View style={[ui.row, { padding: narrow ? 9 : 13, borderBottomWidth: 1, borderColor: c.line }]}>
        <View style={[ui.center, { height: 41, width: 41, backgroundColor: c.tint, borderRadius: 11 }]}>
          <Blocks size={22} color={c.accent} />
        </View>
        <TextInput ref={moduleName} value={name} onChangeText={setName} placeholder="Название модуля" placeholderTextColor={c.muted}
          accessibilityLabel="Название модуля" selectTextOnFocus autoCorrect={false} maxLength={40}
          selectionColor={c.accent} keyboardAppearance="dark" style={[ui.input, ui.grow, wide && ui.title, { maxWidth: 440 }]} />
        {panel.sections.length > 1 && <Action label={sectionLabel + ' · ' + sectionName} tooltip={sectionLabel + ' · ' + sectionName} onPress={() => setDialog('section')}
          style={[ui.row, { paddingHorizontal: 12, height: 43, borderRadius: 10, backgroundColor: c.control, maxWidth: wide ? 212 : 140 }]}>
          <Layers size={17} color={c.muted} />
          {width >= 810 && <Text style={[ui.label, { flexShrink: 1 }]} numberOfLines={1}>{sectionName}</Text>}
          <ChevronDown size={16} color={c.muted} />
        </Action>}
        {!narrow && <><View style={{ flexGrow: 1 }} />{actions}</>}
      </View>
      <ProgramTabs width={width} programs={programs} index={index} title={current.title} titleRef={programName}
        showList={() => setDialog('programs')}
        errors={tabErrors}
        select={i => { if (i !== index) selectProgram(i); }} rename={title => changeCurrent(d => ({ ...d, title }))}
        add={() => addProgram(false)} copy={() => addProgram(true)} remove={deleteProgram} move={moveProgram} />
      {(!!message || !!shared.length) && <Action label={message || 'Разделы с этим модулем'} onPress={() => {
        if (!message) return setDialog('section');
        if (notice) return setNotice('');
        if (!name.trim()) return moduleName.current?.focus();
        if (problem >= 0 && problem !== index) return selectProgram(problem);
        if (!issue?.id) return programName.current?.focus();
        const b = all.find(step => step.id === issue?.id);
        if (b?.op === 'parallel' && b.branches.some(list => !list.length)) {
          const slot = { parent: b.id, branch: b.branches.findIndex(list => !list.length), index: 0 };
          pickSlot(slot);
          drag.reveal(slot);
        } else if (b) { choose(b); drag.reveal(locate(blocks, b.id)!); }
        else setNotice('');
      }} style={[ui.row, { backgroundColor: message ? c.tint : c.control, paddingHorizontal: 16, paddingVertical: 8 }]}>
        {message ? <AlertCircle size={16} color={c.accent} /> : <Layers size={16} color={c.muted} />}
        <Text style={[ui.small, ui.grow, message ? { color: c.accent } : null]} numberOfLines={message ? undefined : 2}>
          {message || (shared.some(s => s.id === section) ? 'На этом экране модуль уже есть.'
            : 'Изменения затронут и другие разделы – ' + shared.map(s => s.title).join(', ') + '.')}
        </Text>
        {notice ? <X size={16} color={c.accent} /> : <ChevronRight size={16} color={message ? c.accent : c.muted} />}
      </Action>}
      {narrow ? <>
        <View style={{ padding: 8 }}>{tabs}</View>
        {pane === 'palette' ? palette : pane === 'canvas' ? canvas : params}
        <View style={[ui.row, { padding: 9, borderTopWidth: 1, borderColor: c.line }]}>{actions}</View>
      </> : <View style={[ui.grow, { flexDirection: 'row' }]}>
        <View ref={drag.bin} collapsable={false} testID="palette-zone"
          style={{ width: wide ? (width < 1120 ? 202 : 225) : 254, borderRightWidth: 1, borderColor: c.line }}>
          {wide ? <View style={heading}><Text style={ui.label}>Блоки</Text>{(picking || !!parent) && hint}</View>
            : <View style={{ padding: 10 }}>{tabs}</View>}
          {!wide && pane === 'params' ? params : palette}
          {moving && typeof moving !== 'string' && <DeleteTarget active={!!drag.preview?.overBin} />}
        </View>
        {canvas}
        {wide && <View style={{ width: width >= 1200 ? 300 : 268, borderLeftWidth: 1, borderColor: c.line }}>
          <View style={heading}><Text style={ui.label}>Параметры</Text></View>
          {params}
        </View>}
      </View>}
      {drag.preview && !drag.preview.overBin && <FloatingBlock preview={drag.preview} />}
    </View>
    {dialog === 'programs' && <ProgramList programs={programs} index={index} errors={tabErrors} close={() => setDialog(undefined)}
      select={i => { setDialog(undefined); selectProgram(i); }} />}
    {dialog === 'section' && <Dialog title={sectionLabel} width={425} onClose={() => setDialog(undefined)}>
      {panel.sections.map(s => <Action key={s.id} label={s.title} selected={section === s.id} style={[ui.row, ui.inset, section === s.id && { borderColor: c.accent }]}
        onPress={() => { setSection(s.id); setDialog(undefined); }}>
        <Text style={[ui.label, ui.grow]}>{s.title}</Text>
        {section === s.id && <Check size={17} color={c.accent} />}
      </Action>)}
    </Dialog>}
    {dialog === 'discard' && <Dialog title="Отменить изменения?" width={450} onClose={() => setDialog(undefined)}
      footer={<><Button title="Нет" tone="plain" onPress={() => setDialog(undefined)} />
        <Button tone="danger" title="Выйти без сохранения" onPress={close} /></>}>
      <Text style={ui.body}>Все правки в этом окне будут потеряны.</Text>
    </Dialog>}
  </Dialog>;
}
