import type { ProgramScript } from '../model';
import type { Block } from './blocks';
import { cloneBlock, idSource, listAt, locate, rootSlot, updateBlock, type Slot } from './editing';

export type Frame = { blocks: Block[]; selected?: string; target: Slot };
export type ScriptDraft = { id: string; title: string; now: Frame; past: Frame[]; future: Frame[] };

export function withSelection(blocks: Block[], b?: Block): Frame {
  const pos = b && locate(blocks, b.id);
  if (!pos) return { blocks, selected: undefined, target: rootSlot(blocks.length) };
  const selected = listAt(blocks, pos)[pos.index]!;
  let target: Slot = { ...pos, index: pos.index + 1 };
  if (selected.op === 'parallel') {
    const empty = selected.branches.findIndex(branch => !branch.length);
    if (empty >= 0) target = { parent: selected.id, branch: empty, index: 0 };
  } else if ('body' in selected && !selected.body.length) {
    target = { parent: selected.id, branch: 'body', index: 0 };
  }
  return { blocks, selected: selected.id, target };
}

// Dragging can remove a different block than the one in the inspector.
// Keep the insertion point in the exact gap left by the removed subtree.
export function removeBlock(frame: Frame, id: string): Frame {
  const target = locate(frame.blocks, id);
  if (!target) return frame;
  const blocks = updateBlock(frame.blocks, id);
  const siblings = listAt(blocks, target);
  const selected = siblings[target.index]?.id ?? siblings[target.index - 1]?.id ?? target.parent ?? undefined;
  return { blocks, selected, target };
}

export function startDraft({ id, title, blocks }: ProgramScript): ScriptDraft {
  return { id, title, now: withSelection(blocks, blocks[0]), past: [], future: [] };
}

export function asScript({ id, title, now }: ScriptDraft): ProgramScript {
  return { id, title: title.trim(), blocks: now.blocks };
}

// IDs are scoped to a module. A duplicate starts with a separate block tree
// and no undo history, even when the original has unsaved changes.
export function newScript(scripts: ProgramScript[], original?: ProgramScript): ProgramScript {
  const ids = new Set(scripts.map(s => s.id));
  const names = new Set(scripts.map(s => s.title.trim().toLowerCase()));
  let n = 1;
  while (ids.has('p' + n)) n++;
  const id = 'p' + n;
  const base = original?.title.trim();
  let title = 'Программа ' + n;
  if (base) {
    let count = 2;
    do {
      const suffix = ' (' + count++ + ')';
      title = base.slice(0, 40 - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + suffix;
    } while (names.has(title.toLowerCase()));
  } else {
    while (names.has(title.toLowerCase())) title = 'Программа ' + ++n;
  }
  const next = idSource([]);
  return { id, title, blocks: original?.blocks.map(b => cloneBlock(b, next)) ?? [] };
}

export function record(draft: ScriptDraft, next: Frame): ScriptDraft {
  return { ...draft, now: next, past: [...draft.past.slice(-79), draft.now], future: [] };
}
export function historyStep(draft: ScriptDraft, direction: 'undo' | 'redo'): ScriptDraft {
  const { now, past, future } = draft;
  if (direction === 'undo') {
    return past.length ? { ...draft, now: past[past.length - 1]!, past: past.slice(0, -1), future: [...future, now] } : draft;
  }
  return future.length ? { ...draft, now: future[future.length - 1]!, past: [...past, now], future: future.slice(0, -1) } : draft;
}
