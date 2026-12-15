import { create } from 'zustand';
import { buildDemoHistory } from '../engine/demo';
import type { StructureId } from '../engine/format';
import { structureOfOperation, structureOfType } from '../engine/format';
import {
  createHistory,
  executeOperation,
  getCurrentFrame,
  redo,
  seek,
  undo,
} from '../engine/history';
import { runRecursion as expandRecursion } from '../engine/recursion';
import type { RunRecursionOptions } from '../engine/recursion';
import { deserializeHistory, serializeHistory } from '../engine/serialize';
import type { History, Operation, Scene } from '../engine/types';

export const STORAGE_KEY = 'ds-visualizer.history.v1';
export const SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;
export const DEFAULT_STRUCTURE: StructureId = 'array';

export interface Notice {
  readonly id: number;
  readonly kind: 'info' | 'error';
  readonly text: string;
}

export interface AppState {
  readonly history: History;
  /** 当前展示的数据结构：舞台上只渲染这一种。 */
  readonly structure: StructureId;
  /** 是否跟随步骤自动切换结构。 */
  readonly follow: boolean;
  readonly isPlaying: boolean;
  readonly speed: number;
  /** 画布上连线时使用的边类型：有向 / 无向（与右侧表单共享）。 */
  readonly directed: boolean;
  readonly notice: Notice | null;
  execute: (op: Operation) => boolean;
  /** 自动展开当前帧中未完成的递归，返回新增的步数。 */
  runRecursion: (options?: RunRecursionOptions) => number;
  goTo: (index: number) => void;
  undo: () => void;
  redo: () => void;
  pause: () => void;
  togglePlay: () => void;
  advanceAuto: () => boolean;
  setSpeed: (speed: number) => void;
  setDirected: (directed: boolean) => void;
  setStructure: (structure: StructureId) => void;
  setFollow: (follow: boolean) => void;
  loadDemo: () => void;
  resetHistory: () => void;
  importHistory: (text: string) => boolean;
  exportHistory: () => string;
  showNotice: (kind: Notice['kind'], text: string) => void;
  dismissNotice: () => void;
}

let noticeSeq = 0;

function notice(kind: Notice['kind'], text: string): Notice {
  noticeSeq += 1;
  return { id: noticeSeq, kind, text };
}

function loadInitialHistory(): History {
  if (typeof window === 'undefined') return createHistory();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createHistory();
    return deserializeHistory(raw) ?? createHistory();
  } catch {
    return createHistory();
  }
}

/** 当前帧属于哪种结构；注释等不改变结构的步骤返回 null。 */
function structureOfFrame(history: History): StructureId | null {
  const operation = getCurrentFrame(history).scene.operation;
  return operation ? structureOfType(operation.type) : null;
}

function followStructure(
  history: History,
  follow: boolean,
  current: StructureId,
): StructureId {
  if (!follow) return current;
  return structureOfFrame(history) ?? current;
}

export const useAppStore = create<AppState>()((set, get) => ({
  history: loadInitialHistory(),
  structure: DEFAULT_STRUCTURE,
  follow: true,
  isPlaying: false,
  speed: 1,
  directed: true,
  notice: null,

  execute: (op) => {
    const { history, follow, structure } = get();
    const result = executeOperation(history, op);
    if (!result.ok) {
      set({ notice: notice('error', result.error) });
      return false;
    }
    const truncated = result.truncated;
    set({
      history: result.history,
      structure: follow ? (structureOfOperation(op) ?? structure) : structure,
      isPlaying: false,
      notice:
        truncated > 0
          ? notice('info', `已在历史帧上继续操作，后续 ${truncated} 个步骤已截断。`)
          : null,
    });
    return true;
  },

  runRecursion: (options) => {
    const { history, follow, structure } = get();
    const result = expandRecursion(history, options);
    if (result.steps === 0) {
      set({ notice: notice('error', '当前没有可展开的递归，请先点击「开始递归」。') });
      return 0;
    }
    set({
      history: result.history,
      structure: follow ? 'recursion' : structure,
      isPlaying: false,
      notice: notice(
        'info',
        result.complete
          ? `已自动执行 ${result.steps} 步，调用栈已清空。`
          : `已执行 ${result.steps} 步（达到步数上限，递归尚未结束）。`,
      ),
    });
    return result.steps;
  },

  goTo: (index) => {
    const { history, follow, structure } = get();
    const next = seek(history, index);
    set({
      history: next,
      structure: followStructure(next, follow, structure),
      isPlaying: false,
    });
  },

  undo: () => {
    const { history, follow, structure } = get();
    const next = undo(history);
    set({
      history: next,
      structure: followStructure(next, follow, structure),
      isPlaying: false,
    });
  },

  redo: () => {
    const { history, follow, structure } = get();
    const next = redo(history);
    set({
      history: next,
      structure: followStructure(next, follow, structure),
      isPlaying: false,
    });
  },

  pause: () => {
    if (get().isPlaying) set({ isPlaying: false });
  },

  togglePlay: () => {
    const { history, isPlaying, follow, structure } = get();
    if (isPlaying) {
      set({ isPlaying: false });
      return;
    }
    if (history.frames.length <= 1) {
      set({ notice: notice('info', '还没有可播放的步骤，先执行一个操作吧。') });
      return;
    }
    const start = history.pointer >= history.frames.length - 1 ? 0 : history.pointer;
    const next = seek(history, start);
    set({
      history: next,
      structure: followStructure(next, follow, structure),
      isPlaying: true,
    });
  },

  advanceAuto: () => {
    const { history, follow, structure } = get();
    if (history.pointer >= history.frames.length - 1) return false;
    const next = seek(history, history.pointer + 1);
    set({ history: next, structure: followStructure(next, follow, structure) });
    return true;
  },

  setSpeed: (speed) => {
    if (Number.isFinite(speed) && speed > 0) set({ speed });
  },

  setDirected: (directed) => {
    set({ directed });
  },

  setStructure: (structure) => {
    // 手动选择后不再自动跟随，避免下一步操作把视图切走
    set({ structure, follow: false });
  },

  setFollow: (follow) => {
    const { history, structure } = get();
    set({ follow, structure: followStructure(history, follow, structure) });
  },

  loadDemo: () => {
    const { follow, structure } = get();
    const history = buildDemoHistory();
    set({
      history,
      structure: followStructure(history, follow, structure),
      isPlaying: false,
      notice: notice('info', `示例已载入，共 ${history.frames.length} 步。点击播放开始回放。`),
    });
  },

  resetHistory: () => {
    set({
      history: createHistory(),
      structure: DEFAULT_STRUCTURE,
      follow: true,
      isPlaying: false,
      notice: notice('info', '已清空全部步骤与数据结构。'),
    });
  },

  importHistory: (text) => {
    const history = deserializeHistory(text);
    if (!history) {
      set({ notice: notice('error', '导入失败：文件不是有效的沙盒历史 JSON。') });
      return false;
    }
    const { follow, structure } = get();
    set({
      history,
      structure: followStructure(history, follow, structure),
      isPlaying: false,
      notice: notice('info', `已导入 ${history.frames.length} 个步骤。`),
    });
    return true;
  },

  exportHistory: () => serializeHistory(get().history),

  showNotice: (kind, text) => {
    set({ notice: notice(kind, text) });
  },

  dismissNotice: () => {
    set({ notice: null });
  },
}));

export function useCurrentScene(): Scene {
  return useAppStore((state) => getCurrentFrame(state.history).scene);
}

let saveTimer: number | null = null;

function persistHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, serializeHistory(useAppStore.getState().history));
  } catch {
    // localStorage 可能被禁用或容量不足；应用仍可正常使用。
  }
}

if (typeof window !== 'undefined') {
  useAppStore.subscribe((state, previous) => {
    if (state.history === previous.history) return;
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      persistHistory();
    }, 180);
  });
  window.addEventListener('pagehide', persistHistory);
}
