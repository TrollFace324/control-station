import { defaultBoard, move, type Board, type Module, type Size, type Span } from './model';
import type { Device } from './devices';
import { reconcileLayouts, relocate, validPlan, type Arrangement, type Layouts, type Orientation } from './tiling';

// Hardware and simulation state belong to the station. A tab only defines which
// modules are visible, their order and the space they take on that screen.
export interface Card { id: string; span: Span; size: Size }
export interface Section { id: string; title: string; cards: Card[]; layouts?: Layouts }
export interface Workspace {
  version: 2;
  devices?: Device[];
  modules: Board;
  sections: Section[];
  active: string;
}

export const cardFor = ({ id, span, size }: Module): Card => ({ id, span, size });
export function singleSection(modules: Board): Workspace {
  return { version: 2, modules, sections: [{ id: 'main', title: 'Пульт', cards: modules.map(cardFor) }], active: 'main' };
}
export function defaultWorkspace(): Workspace {
  const panel = singleSection(defaultBoard());
  const full = (id: string): Card => ({ id, span: 12, size: 'normal' });
  panel.sections.push(
    { id: 'map', title: 'Поле', cards: [full('field')] },
    { id: 'video', title: 'Камера', cards: [{ ...full('camera'), size: 'large' }, { ...full('cameraInfo'), size: 'compact' }] },
  );
  return panel;
}
export function currentSection(panel: Workspace): Section {
  return panel.sections.find(s => s.id === panel.active) ?? panel.sections[0]!;
}
export function screenBoard(panel: Workspace, section = currentSection(panel)): Board {
  const byId = new Map(panel.modules.map(m => [m.id, m]));
  return section.cards.map(card => ({ ...byId.get(card.id)!, ...card }));
}
export function selectSection(panel: Workspace, id: string): Workspace {
  return panel.sections.some(s => s.id === id) ? { ...panel, active: id } : panel;
}
export function reorderSections(panel: Workspace, from: number, to: number): Workspace {
  const sections = move(panel.sections, from, to);
  return sections === panel.sections ? panel : { ...panel, sections };
}
export function blankSection(panel: Workspace): Section {
  let index = 1;
  while (panel.sections.some(s => s.id === 'section-' + index)) index++;
  return { id: 'section-' + index, title: '', cards: [] };
}
export function titleIssue(panel: Workspace, { id, title }: Section): string | undefined {
  const normalized = title.trim().toLowerCase();
  if (!normalized) return 'Укажите название раздела.';
  if (panel.sections.some(s => s.id !== id && s.title.trim().toLowerCase() === normalized)) return 'Раздел с таким названием уже есть.';
}
function collect(panel: Workspace, sections: Section[], active: string): Workspace {
  const used = new Set(sections.flatMap(s => s.cards.map(card => card.id)));
  const modules = panel.modules.filter(m => used.has(m.id)).map(m => {
    // Keep an independent readout of the device if its video was removed.
    if (m.kind !== 'cameraInfo' || !m.cameraId || used.has(m.cameraId)) return m;
    return { ...m, cameraId: null };
  });
  return { ...panel, sections, active, modules };
}
function withLayouts(section: Section, layouts?: Layouts): Section {
  const next = { ...section };
  if (layouts && (layouts.portrait || layouts.landscape)) next.layouts = layouts;
  else delete next.layouts;
  return next;
}
export function setArrangement(panel: Workspace, orientation: Orientation, layout?: Arrangement): Workspace {
  const section = currentSection(panel);
  if (section.cards.length < 2 || section.layouts?.[orientation] === layout) return panel;
  const layouts = { ...section.layouts };
  if (layout) layouts[orientation] = layout;
  else delete layouts[orientation];
  const next = withLayouts(section, layouts);
  return { ...panel, sections: panel.sections.map(s => s.id === section.id ? next : s) };
}
function refit(previous: Section | undefined, section: Section): Section {
  if (!previous?.layouts) return section;
  return withLayouts(section, reconcileLayouts(previous.layouts, previous.cards.map(c => c.id), section.cards.map(c => c.id)));
}
// Removing a device may leave a shared output module empty on several screens.
export function removeEmptyCards(panel: Workspace): Workspace {
  const kept = new Set(panel.modules.map(m => m.id));
  const sections = panel.sections.map(s => {
    const cards = s.cards.filter(c => kept.has(c.id));
    return cards.length === s.cards.length ? s : refit(s, { ...s, cards });
  });
  return { ...panel, sections };
}
export function putSection(panel: Workspace, section: Section, position?: number): Workspace {
  const list = panel.sections.filter(s => s.id !== section.id);
  const old = panel.sections.findIndex(s => s.id === section.id);
  list.splice(position ?? (old < 0 ? list.length : old), 0, refit(panel.sections[old], { ...section, title: section.title.trim() }));
  return collect(panel, list, section.id);
}

// The highlighted row in the editor is independent of the screen being edited.
export function saveMenuSection(panel: Workspace, selectedId: string, section: Section): Workspace {
  const index = panel.sections.findIndex(s => s.id === selectedId);
  if (index < 0 || titleIssue(panel, section)) return panel;
  if (section.id !== selectedId) {
    if (panel.sections.some(s => s.id === section.id)) return panel;
    return putSection(panel, section, index + 1);
  }
  const original = panel.sections[index]!;
  if (original.cards === section.cards && original.title === section.title.trim()) return panel;
  return { ...putSection(panel, section), active: panel.active };
}
export function removeSection(panel: Workspace, id: string): Workspace {
  const index = panel.sections.findIndex(s => s.id === id);
  if (index < 0 || panel.sections.length === 1) return panel;
  const list = panel.sections.filter(s => s.id !== id);
  return collect(panel, list, panel.active === id ? list[Math.min(index, list.length - 1)]!.id : panel.active);
}
export function removeCard(panel: Workspace, id: string) {
  const current = currentSection(panel);
  return putSection(panel, { ...current, cards: current.cards.filter(c => c.id !== id) });
}
export function reorderCards(panel: Workspace, from: number, to: number, orientation?: Orientation) {
  const current = currentSection(panel);
  const cards = relocate(current.cards, from, to, orientation && current.layouts?.[orientation]);
  if (cards === current.cards) return panel;
  return putSection(panel, { ...current, cards });
}
// Move the card atomically so a sole copy never disappears while crossing sections.
export function putModule(panel: Workspace, module: Module, target = panel.active, orientation?: Orientation): Workspace {
  if (!panel.sections.some(s => s.id === target)) return panel;
  const existing = panel.modules.find(m => m.id === module.id);
  const ref = cardFor(module);
  const sections = panel.sections.map(s => {
    if (s.id === target) {
      const wasThere = s.cards.some(c => c.id === module.id);
      if (wasThere && panel.active !== target) return s;
      const cards = wasThere ? s.cards.map(c => c.id === module.id ? ref : c) : [...s.cards, ref];
      const updated = refit(s, { ...s, cards });
      const old = s.cards.find(c => c.id === module.id);
      if (orientation && old && (ref.span !== old.span || ref.size !== old.size)) {
        const layouts = { ...updated.layouts };
        delete layouts[orientation];
        return withLayouts(updated, layouts);
      }
      return updated;
    }
    return s.id === panel.active ? refit(s, { ...s, cards: s.cards.filter(c => c.id !== module.id) }) : s;
  });
  let modules = !existing ? [...panel.modules, module] : panel.modules.map(m => m.id === module.id ?
    { ...module, span: existing.span, size: existing.size } : m);
  if (module.kind === 'camera' && module.deviceId) {
    modules = modules.map(m => m.kind === 'cameraInfo' && m.cameraId === module.id ? { ...m, deviceId: module.deviceId } : m);
  }
  return { ...panel, active: target, sections, modules };
}
export function sectionIssue(panel: Workspace): string | undefined {
  const ids = new Set(panel.sections.map(s => s.id));
  if (!ids.has(panel.active) || ids.size !== panel.sections.length) return 'Проверьте список разделов и активный экран.';
  const modules = new Set(panel.modules.map(m => m.id));
  const used = new Set<string>();
  for (const section of panel.sections) {
    const error = titleIssue(panel, section);
    if (error) return error;
    if (new Set(section.cards.map(c => c.id)).size !== section.cards.length) return 'Повтор модуля в разделе «' + section.title + '».';
    for (const layout of Object.values(section.layouts ?? {})) {
      if (!layout) continue;
      if (section.cards.length < 2 || (layout.mode === 'manual' && !validPlan(layout.root, section.cards.length)) ||
        (layout.mode === 'focus' && !section.cards[layout.primary])) return 'Проверьте раскладку раздела «' + section.title + '».';
    }
    for (const card of section.cards) {
      if (!modules.has(card.id)) return 'Не найден модуль для раздела «' + section.title + '».';
      used.add(card.id);
    }
  }
  if (used.size !== modules.size) return 'Не все модули размещены в разделах.';
}
