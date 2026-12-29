import type { Board, ButtonModule, CommandButton } from './model';
import type { Workspace } from './sections';

// Public command names, independent of the labels and positions shown on the tablet.
export function isButtonId(value: string): boolean {
  return /^BTN-[A-Z0-9]{10}$/.test(value);
}

function buttonIds(board: Board) {
  const ids = new Set<string>();
  for (const m of board) if (m.kind === 'buttons') for (const b of m.buttons) ids.add(b.id);
  return ids;
}

const space = 36 ** 10;
let cursor = Math.floor(Math.random() * space);

function allocate(ids: Set<string>, start?: number) {
  let n = start ?? cursor;
  let id: string;
  do {
    id = 'BTN-' + n.toString(36).toUpperCase().padStart(10, '0');
    n = (n + 1) % space;
  } while (ids.has(id));
  if (start === undefined) cursor = n;
  ids.add(id);
  return id;
}

export function newButton(board: Board, draft: CommandButton[]): CommandButton {
  const ids = buttonIds(board);
  const titles = new Set<string>();
  for (const b of draft) {
    ids.add(b.id);
    titles.add(b.title.trim());
  }
  let index = 1;
  while (titles.has('Кнопка ' + index)) index++;
  return { id: allocate(ids), title: 'Кнопка ' + index };
}

export function copyButtons(source: ButtonModule, board: Board, identity: { id: string; title: string }): ButtonModule {
  const ids = buttonIds([...board, source]);
  const { archivedPrograms, ...module } = source;
  return { ...module, ...identity, buttons: source.buttons.map(b => ({ ...b, id: allocate(ids) })) };
}

export function buttonIssue(buttons: CommandButton[]) {
  if (!buttons.length) return 'Добавьте хотя бы одну кнопку.';
  const ids = new Set<string>();
  for (const b of buttons) {
    if (!isButtonId(b.id)) return 'Неверный ID кнопки.';
    if (ids.has(b.id)) return 'Повторяется ID кнопки ' + b.id + '.';
    ids.add(b.id);
    if (!b.title.trim()) return 'Введите название кнопки.';
    if (b.title.trim().length > 40) return 'Сократите название кнопки до 40 символов.';
  }
  return undefined;
}

// Opening an old file twice must produce the same command IDs even before saving.
function legacySeed(moduleId: string, programId: string) {
  let seed = 0;
  for (const c of JSON.stringify([moduleId, programId])) seed = (seed * 31 + c.charCodeAt(0)) % (36 ** 8);
  return 36 ** 9 + seed;
}

export function upgradeButtons(panel: Workspace): Workspace {
  if (!panel.modules.some(m => m.kind === 'program')) return panel;
  const ids = buttonIds(panel.modules);
  const modules = panel.modules.map((m): Board[number] => {
    if (m.kind !== 'program') return m;
    const { programs, ...base } = m;
    const buttons = programs.map(p => ({ id: allocate(ids, legacySeed(m.id, p.id)), title: p.title }));
    return { ...base, kind: 'buttons', buttons, archivedPrograms: programs };
  });
  return { ...panel, modules };
}
