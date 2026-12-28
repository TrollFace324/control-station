import type { Workspace } from './sections';

interface Change { before: Workspace; after: Workspace }
export interface EditorState { draft: Workspace | null; past: Change[]; future: Change[] }
export const closedEditor: EditorState = { draft: null, past: [], future: [] };
type Event =
  | { type: 'start' | 'select' | 'change'; panel: Workspace }
  | { type: 'close' | 'undo' | 'redo' };

// Keep immutable snapshots for this session only. A complete pointer gesture
// is one edit. Browsing between sections does not consume any history entries.
export function editorReducer(state: EditorState, event: Event): EditorState {
  const { draft, past, future } = state;
  if (event.type === 'close') return closedEditor;
  if (event.type === 'start') return { ...closedEditor, draft: event.panel };
  if (!draft) return state;
  if (event.type === 'select') return { ...state, draft: event.panel };
  if (event.type === 'change') {
    if (draft === event.panel) return state;
    return { draft: event.panel, past: [...past.slice(-49), { before: draft, after: event.panel }], future: [] };
  }
  if (event.type === 'undo' && past.length) {
    const last = past[past.length - 1]!;
    return { draft: last.before, past: past.slice(0, -1), future: [...future, last] };
  }
  if (event.type === 'redo' && future.length) {
    const next = future[future.length - 1]!;
    return { draft: next.after, past: [...past, next], future: future.slice(0, -1) };
  }
  return state;
}
