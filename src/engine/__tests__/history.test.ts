import { describe, expect, it } from 'vitest';
import {
  canRedo,
  canUndo,
  createHistory,
  executeOperation,
  getCurrentFrame,
  goToFirst,
  goToLast,
  redo,
  seek,
  undo,
} from '../history';
import type { History, Operation } from '../types';

function mustExecute(history: History, op: Operation): History {
  const result = executeOperation(history, op);
  if (!result.ok) throw new Error(result.error);
  return result.history;
}

describe('帧历史与指针', () => {
  it('初始只有一帧，指针为 0', () => {
    const history = createHistory();
    expect(history.frames).toHaveLength(1);
    expect(history.pointer).toBe(0);
    expect(history.nextFrameId).toBe(2);
    expect(getCurrentFrame(history).scene.array).toEqual([]);
  });

  it('每次操作追加一帧，指针移到末尾，帧 id 递增', () => {
    let history = createHistory();
    history = mustExecute(history, { type: 'array:set', values: '1, 2' });
    history = mustExecute(history, { type: 'stack:push', value: 'A' });
    history = mustExecute(history, { type: 'queue:enqueue', value: 'Q' });

    expect(history.frames).toHaveLength(4);
    expect(history.frames.map((frame) => frame.id)).toEqual([1, 2, 3, 4]);
    expect(history.pointer).toBe(3);
    expect(history.nextFrameId).toBe(5);
    expect(getCurrentFrame(history).scene.stack.map((item) => item.value)).toEqual(['A']);
  });

  it('undo / redo 只移动指针，不改变帧序列', () => {
    let history = createHistory();
    history = mustExecute(history, { type: 'array:set', values: '1' });
    history = mustExecute(history, { type: 'array:set', values: '2' });
    const frames = history.frames;

    expect(canUndo(history)).toBe(true);
    const undone = undo(history);
    expect(undone.pointer).toBe(1);
    expect(undone.frames).toBe(frames);
    expect(getCurrentFrame(undone).scene.array[0]?.value).toBe('1');

    const redone = redo(undone);
    expect(redone.pointer).toBe(2);
    expect(getCurrentFrame(redone).scene.array[0]?.value).toBe('2');
    expect(canRedo(redone)).toBe(false);
    expect(redo(redone)).toBe(redone);
  });

  it('seek 会夹取到合法范围', () => {
    let history = createHistory();
    history = mustExecute(history, { type: 'note', text: 'a' });
    history = mustExecute(history, { type: 'note', text: 'b' });
    expect(seek(history, 99).pointer).toBe(2);
    expect(seek(history, -5).pointer).toBe(0);
    expect(seek(history, Number.NaN)).toBe(history);
    expect(goToFirst(history).pointer).toBe(0);
    expect(goToLast(history).pointer).toBe(2);
  });

  it('在历史帧上继续操作会截断后续帧', () => {
    let history = createHistory();
    history = mustExecute(history, { type: 'array:set', values: '1, 2, 3' });
    history = mustExecute(history, { type: 'array:delete', index: 0 });
    history = mustExecute(history, { type: 'array:delete', index: 0 });
    history = mustExecute(history, { type: 'stack:push', value: 'old' });
    expect(history.frames).toHaveLength(5);

    const branched = seek(history, 1);
    const result = executeOperation(branched, { type: 'array:update', index: 0, value: '9' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.truncated).toBe(3);
    expect(result.history.frames).toHaveLength(3);
    expect(result.history.pointer).toBe(2);
    expect(result.history.frames.map((frame) => frame.id)).toEqual([1, 2, 6]);
    expect(result.history.nextFrameId).toBe(7);

    const current = getCurrentFrame(result.history);
    // 基于“设置数组”这一帧（尚未执行两次删除）继续操作
    expect(current.scene.array.map((item) => item.value)).toEqual(['9', '2', '3']);
    expect(current.scene.stack).toEqual([]);
    // 被截断的帧已无法访问
    expect(result.history.frames.some((frame) => frame.scene.stack.length > 0)).toBe(false);
  });

  it('操作失败不产生帧，历史对象保持不变', () => {
    let history = createHistory();
    history = mustExecute(history, { type: 'array:set', values: '1' });
    const result = executeOperation(history, { type: 'array:delete', index: 99 });
    expect(result.ok).toBe(false);
    expect(history.frames).toHaveLength(2);
    expect(history.pointer).toBe(1);
    expect(history.nextFrameId).toBe(3);
  });

  it('帧不可变：后续操作不修改已有快照', () => {
    let history = createHistory();
    history = mustExecute(history, { type: 'array:set', values: '1, 2' });
    const firstSnapshot = JSON.stringify(history.frames[1]?.scene);
    history = mustExecute(history, { type: 'array:update', index: 0, value: '99' });
    expect(JSON.stringify(history.frames[1]?.scene)).toBe(firstSnapshot);
    expect(JSON.stringify(history.frames[2]?.scene)).not.toBe(firstSnapshot);
  });
});
