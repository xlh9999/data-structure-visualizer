import { applyOperation } from './operations';
import { createEmptyScene } from './scene';
import type { Frame, History, Operation } from './types';

export const INITIAL_FRAME_ID = 1;

export function createHistory(scene = createEmptyScene()): History {
  return {
    frames: [{ id: INITIAL_FRAME_ID, scene }],
    pointer: 0,
    nextFrameId: INITIAL_FRAME_ID + 1,
  };
}

export function getCurrentFrame(history: History): Frame {
  const frame = history.frames[history.pointer];
  if (!frame) throw new Error('历史帧指针越界');
  return frame;
}

export interface ExecuteSuccess {
  readonly ok: true;
  readonly history: History;
  readonly frame: Frame;
  /** 若从历史帧继续操作，被截断的后续帧数量。 */
  readonly truncated: number;
}

export interface ExecuteFailure {
  readonly ok: false;
  readonly error: string;
}

export type ExecuteResult = ExecuteSuccess | ExecuteFailure;

/**
 * 在指针所在帧上执行操作：截断后续帧，追加一个新帧，并把指针移到末尾。
 * 操作失败时不产生帧。
 */
export function executeOperation(history: History, op: Operation): ExecuteResult {
  const current = getCurrentFrame(history);
  const result = applyOperation(current.scene, op);
  if (!result.ok) return result;

  const truncated = history.frames.length - history.pointer - 1;
  const frame: Frame = { id: history.nextFrameId, scene: result.scene };
  const frames = [...history.frames.slice(0, history.pointer + 1), frame];
  return {
    ok: true,
    history: {
      frames,
      pointer: frames.length - 1,
      nextFrameId: history.nextFrameId + 1,
    },
    frame,
    truncated,
  };
}

export function seek(history: History, index: number): History {
  if (!Number.isFinite(index)) return history;
  const clamped = Math.min(Math.max(Math.trunc(index), 0), history.frames.length - 1);
  if (clamped === history.pointer) return history;
  return { ...history, pointer: clamped };
}

export function goToFirst(history: History): History {
  return seek(history, 0);
}

export function goToLast(history: History): History {
  return seek(history, history.frames.length - 1);
}

export function canUndo(history: History): boolean {
  return history.pointer > 0;
}

export function canRedo(history: History): boolean {
  return history.pointer < history.frames.length - 1;
}

export function undo(history: History): History {
  return canUndo(history) ? seek(history, history.pointer - 1) : history;
}

export function redo(history: History): History {
  return canRedo(history) ? seek(history, history.pointer + 1) : history;
}
