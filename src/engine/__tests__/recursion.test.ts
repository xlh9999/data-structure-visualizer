import { describe, expect, it } from 'vitest';
import { createHistory, executeOperation, getCurrentFrame } from '../history';
import { canReturnTop, isRecursionActive, MAX_RECURSION_STEPS, runRecursion } from '../recursion';
import type { History, RecursionPlan, Scene } from '../types';

const PLAN: RecursionPlan = {
  fn: 'sum',
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', note: '进入函数后先做的事' },
    { kind: 'call', id: 'c1', label: '递归调用1' },
    { kind: 'block', id: 'b2', label: '代码块2' },
  ],
};

function definePlan(plan: RecursionPlan): History {
  const history = createHistory();
  const result = executeOperation(history, { type: 'recursion:define', plan });
  if (!result.ok) throw new Error(result.error);
  return result.history;
}

function startRecursion(plan: RecursionPlan = PLAN): History {
  const history = definePlan(plan);
  const start = executeOperation(history, { type: 'recursion:start' });
  if (!start.ok) throw new Error(start.error);
  return start.history;
}

function sceneOf(history: History): Scene {
  return getCurrentFrame(history).scene;
}

function ordinals(history: History): Array<number | undefined> {
  return sceneOf(history).callStack.map((frame) => frame.ordinal);
}

describe('递归是否进行中', () => {
  it('空调用栈与普通调用都不算递归', () => {
    const empty = createHistory();
    expect(isRecursionActive(sceneOf(empty))).toBe(false);

    const manual = executeOperation(empty, { type: 'call:call', fn: 'main', args: [] });
    if (!manual.ok) throw new Error(manual.error);
    expect(isRecursionActive(sceneOf(manual.history))).toBe(false);
  });

  it('开始递归后为进行中，全部返回后结束', () => {
    const history = startRecursion();
    expect(isRecursionActive(sceneOf(history))).toBe(true);
    expect(canReturnTop(sceneOf(history))).toBe(false);

    const finished = runRecursion(history, { maxDepth: 3 });
    expect(isRecursionActive(sceneOf(finished.history))).toBe(false);
    expect(finished.complete).toBe(true);
    expect(sceneOf(finished.history).returnLog).toHaveLength(3);
  });
});

describe('手动推进递归', () => {
  it('代码块不占调用栈，递归调用才压入新的一层', () => {
    let history = startRecursion();

    const afterBlock = executeOperation(history, { type: 'recursion:step' });
    if (!afterBlock.ok) throw new Error(afterBlock.error);
    history = afterBlock.history;
    expect(ordinals(history)).toEqual([1]);
    expect(sceneOf(history).callStack[0]?.steps?.[0]?.status).toBe('done');

    const afterCall = executeOperation(history, { type: 'recursion:step' });
    if (!afterCall.ok) throw new Error(afterCall.error);
    expect(ordinals(afterCall.history)).toEqual([1, 2]);
    expect(sceneOf(afterCall.history).description).toContain('第 2 次调用入栈');
  });

  it('手动结束这一层：先记录返回值，再弹栈', () => {
    let history = startRecursion();
    for (let i = 0; i < 3; i += 1) {
      const next = executeOperation(history, { type: 'recursion:step' });
      if (!next.ok) throw new Error(next.error);
      history = next.history;
    }
    expect(ordinals(history)).toEqual([1, 2]);

    const ended = executeOperation(history, { type: 'recursion:end', value: '1' });
    if (!ended.ok) throw new Error(ended.error);
    const scene = sceneOf(ended.history);

    expect(scene.callStack).toHaveLength(1);
    expect(scene.returnLog).toHaveLength(1);
    expect(scene.returnLog[0]).toMatchObject({ ordinal: 2, depth: 2, value: '1' });
    expect(scene.description).toContain('第 2 次调用');
    expect(scene.description).toContain('记录');
    expect(scene.callStack[0]?.steps?.[1]).toMatchObject({ status: 'done', returnValue: '1' });
  });

  it('返回后继续执行这一层剩下的代码块，最后原样把值交上去', () => {
    let history = startRecursion();
    const run = (op: Parameters<typeof executeOperation>[1]) => {
      const next = executeOperation(history, op);
      if (!next.ok) throw new Error(next.error);
      history = next.history;
      return sceneOf(history);
    };

    run({ type: 'recursion:step' }); // 第 1 层：代码块1
    run({ type: 'recursion:step' }); // 第 2 次调用入栈
    run({ type: 'recursion:step' }); // 第 2 层：代码块1
    run({ type: 'recursion:end', value: '9' }); // 第 2 层手动结束
    run({ type: 'recursion:step' }); // 第 1 层：代码块2
    const last = run({ type: 'recursion:return', value: '9' }); // 第 1 层返回

    expect(last.callStack).toEqual([]);
    expect(last.returnLog.map((record) => record.value)).toEqual(['9', '9']);
    expect(last.returnLog.map((record) => record.reason)).toEqual(['手动结束', '步骤执行完']);
    expect(last.description).toContain('递归结束');
  });

  it('还有步骤时不能「执行返回」', () => {
    const history = startRecursion();
    const result = executeOperation(history, { type: 'recursion:return', value: '1' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('还有步骤没执行');
  });
});

describe('自动演示', () => {
  it('推进到指定深度后自动结束，再逐层返回', () => {
    const history = startRecursion();
    const result = runRecursion(history, { maxDepth: 3, value: '1' });

    expect(result.complete).toBe(true);
    expect(sceneOf(result.history).callStack).toEqual([]);
    expect(sceneOf(result.history).returnLog).toHaveLength(3);
    expect(result.steps).toBeLessThan(MAX_RECURSION_STEPS);
  });

  it('没有递归时不做任何事', () => {
    const history = createHistory();
    const result = runRecursion(history);
    expect(result.steps).toBe(0);
    expect(result.complete).toBe(true);
    expect(result.history).toBe(history);
  });

  it('深度上限越高，展开的层数越多', () => {
    const shallow = runRecursion(startRecursion(), { maxDepth: 2 });
    const deep = runRecursion(startRecursion(), { maxDepth: 5 });

    expect(sceneOf(shallow.history).returnLog).toHaveLength(2);
    expect(sceneOf(deep.history).returnLog).toHaveLength(5);
  });
});
