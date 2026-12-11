import { describe, expect, it } from 'vitest';
import { applyOperation } from '../operations';
import { createEmptyScene } from '../scene';
import type { Operation, RecursionPlan, Scene } from '../types';

function mustApply(scene: Scene, op: Operation): Scene {
  const result = applyOperation(scene, op);
  if (!result.ok) throw new Error(result.error);
  return result.scene;
}

function expectFailure(scene: Scene, op: Operation, fragment: string): void {
  const result = applyOperation(scene, op);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain(fragment);
}

const PLAN: RecursionPlan = {
  fn: 'sum',
  vars: [{ name: 'n', kind: 'number', initial: '3', isParam: true }],
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', code: ['n = n - 1'] },
    { kind: 'call', id: 'c1', label: '递归调用1', args: ['n'] },
    { kind: 'block', id: 'b2', label: '代码块2', code: ['n = n + 1'] },
  ],
};

function defined(plan: RecursionPlan = PLAN): Scene {
  return mustApply(createEmptyScene(), { type: 'recursion:define', plan });
}

describe('调用栈操作', () => {
  it('call 逐层压栈并记录深度与参数', () => {
    const s1 = mustApply(createEmptyScene(), {
      type: 'call:call',
      fn: 'factorial',
      args: ['3'],
    });
    const s2 = mustApply(s1, { type: 'call:call', fn: 'factorial', args: ['2'] });

    expect(s2.callStack.map((frame) => frame.depth)).toEqual([1, 2]);
    expect(s2.callStack.map((frame) => frame.args)).toEqual([['3'], ['2']]);
    expect(s2.description).toContain('深度 2');
    expect(s2.highlight?.area).toBe('call');
  });

  it('return 弹出栈顶，记录返回值与父帧高亮', () => {
    const s1 = mustApply(createEmptyScene(), { type: 'call:call', fn: 'f', args: ['1'] });
    const s2 = mustApply(s1, { type: 'call:call', fn: 'g', args: [] });
    const s3 = mustApply(s2, { type: 'call:return', value: '42' });

    expect(s3.callStack.map((frame) => frame.fn)).toEqual(['f']);
    expect(s3.callReturn?.value).toBe('42');
    expect(s3.description).toContain('回到 f(1)');
  });

  it('空调用栈不能 return，空函数名不能 call', () => {
    expectFailure(createEmptyScene(), { type: 'call:return', value: '1' }, '为空');
    expectFailure(createEmptyScene(), { type: 'call:call', fn: '  ', args: [] }, '函数名');
  });
});

describe('递归可视化', () => {
  it('定义递归：保存函数名、变量表与执行顺序', () => {
    const scene = defined();
    expect(scene.recursionPlan?.fn).toBe('sum');
    expect(scene.recursionPlan?.vars).toHaveLength(1);
    expect(scene.recursionPlan?.items.map((item) => item.label)).toEqual([
      '代码块1',
      '递归调用1',
      '代码块2',
    ]);
    expect(scene.description).toContain('n: 整数');
  });

  it('定义非法时给出中文错误', () => {
    expectFailure(createEmptyScene(), { type: 'recursion:define', plan: { ...PLAN, fn: '  ' } }, '函数名');
    expectFailure(
      createEmptyScene(),
      { type: 'recursion:define', plan: { ...PLAN, items: [] } },
      '至少添加一个执行步骤',
    );
    expectFailure(
      createEmptyScene(),
      {
        type: 'recursion:define',
        plan: {
          ...PLAN,
          items: [{ kind: 'block', id: 'b1', label: '代码块1', code: ['x = 1'] }],
        },
      },
      '没有声明',
    );
    expectFailure(
      createEmptyScene(),
      {
        type: 'recursion:define',
        plan: {
          ...PLAN,
          items: [{ kind: 'call', id: 'c1', label: '递归调用1', args: [] }],
        },
      },
      '实参',
    );
  });

  it('开始递归：第 1 次调用入栈，变量按初值建好', () => {
    const scene = mustApply(defined(), { type: 'recursion:start' });
    const frame = scene.callStack[0]!;
    expect(frame.ordinal).toBe(1);
    expect(frame.depth).toBe(1);
    expect(frame.vars).toEqual({ n: 3 });
    expect(frame.exec).toMatchObject({ path: [], index: 0, line: 0 });
    expect(scene.description).toContain('n = 3');
  });

  it('推进一步执行一行代码，再推进一步压入子调用', () => {
    const start = mustApply(defined(), { type: 'recursion:start' });
    const line = mustApply(start, { type: 'recursion:step' });
    expect(line.callStack[0]?.vars).toEqual({ n: 2 });
    expect(line.description).toContain('n = n - 1');
    expect(line.description).toContain('n 从 3 变成 2');

    const pushed = mustApply(line, { type: 'recursion:step' });
    expect(pushed.callStack).toHaveLength(2);
    expect(pushed.callStack[1]?.vars).toEqual({ n: 2 });
    expect(pushed.description).toContain('第 2 次调用入栈');
  });

  it('手动结束这一层：记录返回值并回到上一层', () => {
    let scene = mustApply(defined(), { type: 'recursion:start' });
    scene = mustApply(scene, { type: 'recursion:step' });
    scene = mustApply(scene, { type: 'recursion:step' });
    expect(scene.callStack).toHaveLength(2);

    const ended = mustApply(scene, { type: 'recursion:end', value: '1' });
    expect(ended.callStack).toHaveLength(1);
    expect(ended.returnLog[0]).toMatchObject({ ordinal: 2, value: '1', reason: '手动结束' });
    expect(ended.description).toContain('记录：第 2 次调用');
  });

  it('实参类型不匹配时拒绝入栈', () => {
    const plan: RecursionPlan = {
      ...PLAN,
      items: [{ kind: 'call', id: 'c1', label: '递归调用1', args: ["'x'"] }],
    };
    const start = mustApply(defined(plan), { type: 'recursion:start' });
    expectFailure(start, { type: 'recursion:step' }, '参数「n」需要整数');
  });

  it('递归进行中不能手动 call / return，也不能改定义', () => {
    const start = mustApply(defined(), { type: 'recursion:start' });
    expectFailure(start, { type: 'call:call', fn: 'other', args: [] }, '推进一步');
    expectFailure(start, { type: 'call:return', value: '1' }, '推进一步');
    expectFailure(start, { type: 'recursion:define', plan: PLAN }, '调用栈不为空');
  });

  it('没有定义或调用栈不为空时不能开始递归', () => {
    expectFailure(createEmptyScene(), { type: 'recursion:start' }, '请先定义递归函数');
    const busy = mustApply(defined(), { type: 'call:call', fn: 'main', args: [] });
    expectFailure(busy, { type: 'recursion:start' }, '调用栈不为空');
  });

  it('没有进行中的递归时不能推进 / 返回 / 结束', () => {
    expectFailure(createEmptyScene(), { type: 'recursion:step' }, '没有进行中的递归');
    expectFailure(createEmptyScene(), { type: 'recursion:end', value: '1' }, '没有进行中的递归');
    expectFailure(createEmptyScene(), { type: 'recursion:return', value: '1' }, '没有进行中的递归');
  });
});

describe('注释步骤', () => {
  it('注释不改变任何数据结构', () => {
    const base = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const note = mustApply(base, { type: 'note', text: '准备开始处理' });
    expect(note.array).toBe(base.array);
    expect(note.stack).toBe(base.stack);
    expect(note.queue).toBe(base.queue);
    expect(note.callStack).toBe(base.callStack);
    expect(note.seq).toBe(base.seq);
    expect(note.operation?.type).toBe('note');
    expect(note.description).toContain('准备开始处理');
  });

  it('空注释返回错误', () => {
    expectFailure(createEmptyScene(), { type: 'note', text: '   ' }, '不能为空');
  });
});
