import { describe, expect, it } from 'vitest';
import { createHistory, executeOperation, getCurrentFrame } from '../history';
import { canReturnTop, isRecursionActive, runRecursion } from '../recursion';
import type { History, RecursionPlan, Scene } from '../types';

const PLAN: RecursionPlan = {
  fn: 'sum',
  vars: [{ name: 'n', kind: 'number', initial: '3', isParam: true }],
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', code: ['n = n - 1'] },
    { kind: 'call', id: 'c1', label: '递归调用1', args: ['n'] },
    { kind: 'block', id: 'b2', label: '代码块2', code: ['n = n + 1'] },
  ],
};

const LOOP_PLAN: RecursionPlan = {
  fn: 'count',
  vars: [
    { name: 'n', kind: 'number', initial: '3', isParam: true },
    { name: 'sum', kind: 'number', initial: '0', isParam: false },
  ],
  items: [
    {
      kind: 'loop',
      id: 'l1',
      label: '循环1',
      varName: 'i',
      from: '0',
      to: 'n',
      body: [{ kind: 'block', id: 'b1', label: '代码块1', code: ['sum = sum + i'] }],
    },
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

function step(history: History, times = 1): History {
  let current = history;
  for (let i = 0; i < times; i += 1) {
    const result = executeOperation(current, { type: 'recursion:step' });
    if (!result.ok) throw new Error(result.error);
    current = result.history;
  }
  return current;
}

describe('递归是否进行中', () => {
  it('空调用栈与普通调用都不算递归', () => {
    expect(isRecursionActive(sceneOf(createHistory()))).toBe(false);

    const manual = executeOperation(createHistory(), {
      type: 'call:call',
      fn: 'main',
      args: [],
    });
    if (!manual.ok) throw new Error(manual.error);
    expect(isRecursionActive(sceneOf(manual.history))).toBe(false);
  });

  it('开始递归后为进行中，全部返回后结束', () => {
    const history = startRecursion();
    expect(isRecursionActive(sceneOf(history))).toBe(true);
    expect(canReturnTop(sceneOf(history))).toBe(false);

    const finished = runRecursion(history, { maxDepth: 2, value: '1' });
    expect(finished.complete).toBe(true);
    expect(finished.history.frames.at(-1)?.scene.callStack).toEqual([]);
  });
});

describe('逐行执行与入栈', () => {
  it('推进一步执行一行，变量按语句变化', () => {
    const history = step(startRecursion(), 1);
    const frame = sceneOf(history).callStack[0]!;
    expect(frame.vars).toEqual({ n: 2 });
    expect(frame.exec).toMatchObject({ index: 1, line: 0 });
    expect(sceneOf(history).description).toContain('n 从 3 变成 2');
  });

  it('代码块执行完后压入下一层，子层参数是实参算出来的值', () => {
    const history = step(startRecursion(), 2);
    const scene = sceneOf(history);
    expect(scene.callStack).toHaveLength(2);
    expect(scene.callStack[1]?.vars).toEqual({ n: 2 });
    expect(scene.callStack[1]?.depth).toBe(2);
    expect(scene.description).toContain('第 2 次调用入栈');
  });

  it('手动结束这一层：先记录返回值再弹栈', () => {
    let history = startRecursion();
    history = step(history, 2);
    const ended = executeOperation(history, { type: 'recursion:end', value: '7' });
    if (!ended.ok) throw new Error(ended.error);
    const scene = sceneOf(ended.history);
    expect(scene.callStack).toHaveLength(1);
    expect(scene.returnLog[0]).toMatchObject({ ordinal: 2, depth: 2, value: '7' });
    expect(scene.description).toContain('记录：第 2 次调用');
  });

  it('这一层还有步骤时不能「执行返回」', () => {
    const result = executeOperation(startRecursion(), { type: 'recursion:return', value: '1' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('还有步骤没执行');
  });
});

describe('循环与变量', () => {
  it('for 循环按轮次执行，循环变量逐轮变化', () => {
    let history = startRecursion(LOOP_PLAN);
    history = step(history, 1); // 进入循环，i = 0
    expect(sceneOf(history).callStack[0]?.vars).toMatchObject({ i: 0, sum: 0 });
    expect(sceneOf(history).description).toContain('共 3 轮');

    history = step(history, 1); // sum += 0
    expect(sceneOf(history).callStack[0]?.vars).toMatchObject({ sum: 0 });

    history = step(history, 1); // i = 1
    expect(sceneOf(history).callStack[0]?.vars).toMatchObject({ i: 1 });

    history = step(history, 2); // sum += 1 → i = 2
    expect(sceneOf(history).callStack[0]?.vars).toMatchObject({ i: 2, sum: 1 });

    history = step(history, 1); // sum += 2
    expect(sceneOf(history).callStack[0]?.vars).toMatchObject({ sum: 3 });

    history = step(history, 1); // 退出循环
    expect(canReturnTop(sceneOf(history))).toBe(true);
  });

  it('列表按引用传递：子层交换后父层看到同一份数组', () => {
    const plan: RecursionPlan = {
      fn: 'mut',
      vars: [{ name: 'a', kind: 'numbers', initial: '1 2 3', isParam: true }],
      items: [
        { kind: 'block', id: 'b1', label: '代码块1', code: ['swap(a, 0, 1)'] },
        { kind: 'call', id: 'c1', label: '递归调用1', args: ['a'] },
      ],
    };
    let history = startRecursion(plan);
    history = step(history, 1);
    let scene = sceneOf(history);
    const ref = (scene.callStack[0]?.vars?.a as { ref: string }).ref;
    expect(scene.heap[ref]).toEqual([2, 1, 3]);

    history = step(history, 1);
    scene = sceneOf(history);
    expect(scene.callStack).toHaveLength(2);
    expect(new Set(Object.keys(scene.heap)).size).toBe(1);
    expect(scene.callStack[1]?.vars?.a).toEqual({ ref });
  });

  it('实参类型不对时给出中文错误', () => {
    const plan: RecursionPlan = {
      ...PLAN,
      items: [{ kind: 'call', id: 'c1', label: '递归调用1', args: ["'x'"] }],
    };
    const history = startRecursion(plan);
    const result = executeOperation(history, { type: 'recursion:step' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('需要整数');
  });
});

describe('自动演示', () => {
  it('推进到指定深度后自动结束，再逐层返回', () => {
    const result = runRecursion(startRecursion(), { maxDepth: 3, value: '1' });
    expect(result.complete).toBe(true);
    expect(sceneOf(result.history).callStack).toEqual([]);
    expect(sceneOf(result.history).returnLog.length).toBe(3);
  });

  it('没有递归时不做任何事', () => {
    const history = createHistory();
    const result = runRecursion(history);
    expect(result.steps).toBe(0);
    expect(result.complete).toBe(true);
    expect(result.history).toBe(history);
  });
});
