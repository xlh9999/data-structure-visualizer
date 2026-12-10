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
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', note: '进入函数后先做的事' },
    { kind: 'call', id: 'c1', label: '递归调用1' },
    { kind: 'block', id: 'b2', label: '代码块2' },
  ],
};

function defined(plan: RecursionPlan = PLAN): Scene {
  return mustApply(createEmptyScene(), { type: 'recursion:define', plan });
}

/** 开始递归后连续推进 n 步。 */
function advance(scene: Scene, times: number): Scene {
  let current = scene;
  for (let i = 0; i < times; i += 1) {
    current = mustApply(current, { type: 'recursion:step' });
  }
  return current;
}

describe('调用栈操作', () => {
  it('call 逐层压栈并记录深度与参数', () => {
    const s1 = mustApply(createEmptyScene(), {
      type: 'call:call',
      fn: 'factorial',
      args: ['3'],
    });
    const s2 = mustApply(s1, { type: 'call:call', fn: 'factorial', args: ['2'] });
    const s3 = mustApply(s2, { type: 'call:call', fn: 'factorial', args: ['1'] });

    expect(s3.callStack.map((frame) => frame.depth)).toEqual([1, 2, 3]);
    expect(s3.callStack.map((frame) => frame.fn)).toEqual([
      'factorial',
      'factorial',
      'factorial',
    ]);
    expect(s3.callStack.map((frame) => frame.args)).toEqual([['3'], ['2'], ['1']]);
    expect(s3.description).toContain('深度 3');
    expect(s3.highlight?.area).toBe('call');
    expect(s3.highlight?.ids).toEqual([s3.callStack[2]?.id]);
    const ids = s3.callStack.map((frame) => frame.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('return 弹出栈顶，记录返回值与父帧高亮', () => {
    const s1 = mustApply(createEmptyScene(), { type: 'call:call', fn: 'f', args: ['1'] });
    const s2 = mustApply(s1, { type: 'call:call', fn: 'g', args: [] });
    const s3 = mustApply(s2, { type: 'call:return', value: '42' });

    expect(s3.callStack.map((frame) => frame.fn)).toEqual(['f']);
    expect(s3.callReturn?.fn).toBe('g');
    expect(s3.callReturn?.value).toBe('42');
    expect(s3.callReturn?.frameId).toBe(s2.callStack[1]?.id);
    expect(s3.highlight?.ids).toEqual([s1.callStack[0]?.id]);
    expect(s3.description).toContain('返回');
    expect(s3.description).toContain('回到 f(1)');
  });

  it('return 允许无返回值，并最终清空调用栈', () => {
    const s1 = mustApply(createEmptyScene(), { type: 'call:call', fn: 'main', args: [] });
    const s2 = mustApply(s1, { type: 'call:return', value: '  ' });
    expect(s2.callStack).toEqual([]);
    expect(s2.callReturn?.value).toBeNull();
    expect(s2.highlight).toBeNull();
    expect(s2.description).toContain('主程序');
  });

  it('空调用栈不能 return，空函数名不能 call', () => {
    expectFailure(createEmptyScene(), { type: 'call:return', value: '1' }, '为空');
    expectFailure(createEmptyScene(), { type: 'call:call', fn: '  ', args: [] }, '函数名');
  });

  it('参数会被去空白并过滤空项', () => {
    const scene = mustApply(createEmptyScene(), {
      type: 'call:call',
      fn: 'sum',
      args: [' 1', '', '2 '],
    });
    expect(scene.callStack[0]?.args).toEqual(['1', '2']);
    expect(scene.description).toContain('sum(1, 2)');
  });
});

describe('递归可视化', () => {
  it('定义递归：只保存函数名与执行顺序', () => {
    const scene = defined();
    expect(scene.recursionPlan?.fn).toBe('sum');
    expect(scene.recursionPlan?.items.map((item) => item.label)).toEqual([
      '代码块1',
      '递归调用1',
      '代码块2',
    ]);
    expect(scene.description).toContain('代码块1 → 递归调用1 → 代码块2');
    expect(scene.description).toContain('由你');
    expect(scene.callStack).toEqual([]);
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
        plan: { ...PLAN, items: [{ kind: 'block', id: 'b1', label: '代码块1' }] },
      },
      '至少要有一次递归调用',
    );
    expectFailure(
      createEmptyScene(),
      {
        type: 'recursion:define',
        plan: { ...PLAN, items: [{ kind: 'block', id: 'b1', label: '  ' }] },
      },
      '名称不能为空',
    );
  });

  it('开始递归：第 1 次调用入栈，步骤全部待执行', () => {
    const scene = mustApply(defined(), { type: 'recursion:start' });
    expect(scene.callStack).toHaveLength(1);
    const frame = scene.callStack[0]!;
    expect(frame.fn).toBe('sum');
    expect(frame.ordinal).toBe(1);
    expect(frame.depth).toBe(1);
    expect(frame.cursor).toBe(-1);
    expect(frame.steps?.map((step) => step.status)).toEqual(['pending', 'pending', 'pending']);
    expect(scene.callCount).toBe(1);
    expect(scene.description).toContain('第 1 次调用');
  });

  it('推进一步：先执行代码块（不入栈），再让递归调用入栈', () => {
    const start = mustApply(defined(), { type: 'recursion:start' });
    const block = mustApply(start, { type: 'recursion:step' });

    expect(block.callStack).toHaveLength(1);
    expect(block.callStack[0]?.cursor).toBe(0);
    expect(block.callStack[0]?.steps?.map((step) => step.status)).toEqual([
      'done',
      'pending',
      'pending',
    ]);
    expect(block.description).toContain('执行 代码块1');
    expect(block.description).toContain('不占调用栈');

    const pushed = mustApply(block, { type: 'recursion:step' });
    expect(pushed.callStack).toHaveLength(2);
    expect(pushed.callStack[1]?.ordinal).toBe(2);
    expect(pushed.callStack[1]?.depth).toBe(2);
    expect(pushed.callStack[0]?.steps?.[1]?.status).toBe('active');
    expect(pushed.description).toContain('第 2 次调用入栈');
    expect(pushed.callCount).toBe(2);
  });

  it('手动结束这一层：记录返回值并弹栈，父帧继续执行后面的代码块', () => {
    // 代码块1 → 第2次调用入栈 → 代码块1 → 结束这一层
    let scene = advance(mustApply(defined(), { type: 'recursion:start' }), 3);
    expect(scene.callStack).toHaveLength(2);
    expect(scene.callStack[1]?.ordinal).toBe(2);

    const ended = mustApply(scene, { type: 'recursion:end', value: '1' });
    expect(ended.callStack).toHaveLength(1);
    expect(ended.returnLog).toEqual([
      {
        frameId: scene.callStack[1]!.id,
        ordinal: 2,
        depth: 2,
        fn: 'sum',
        value: '1',
        reason: '手动结束',
      },
    ]);
    expect(ended.callStack[0]?.steps?.[1]).toMatchObject({ status: 'done', returnValue: '1' });
    expect(ended.description).toContain('记录：第 2 次调用');
    expect(ended.description).toContain('返回值');
    expect(ended.callReturn?.value).toBe('1');

    // 回到第 1 次调用，继续执行 代码块2
    const block2 = mustApply(ended, { type: 'recursion:step' });
    expect(block2.callStack[0]?.steps?.[2]?.status).toBe('done');
    expect(block2.callStack).toHaveLength(1);
  });

  it('步骤没做完不能直接「执行返回」，但可以手动结束', () => {
    const start = mustApply(defined(), { type: 'recursion:start' });
    expectFailure(start, { type: 'recursion:return', value: '1' }, '还有步骤没执行');
    const ended = mustApply(start, { type: 'recursion:end', value: '7' });
    expect(ended.callStack).toEqual([]);
    expect(ended.description).toContain('递归结束');
  });

  it('步骤做完后「执行返回」，返回值默认原样上传', () => {
    // 第1层：代码块1 → 调用 → 第2层：代码块1 → 调用 → 第3层
    let scene = advance(mustApply(defined(), { type: 'recursion:start' }), 4);
    expect(scene.callStack).toHaveLength(3);

    // 第 3 层手动结束，返回 5
    scene = mustApply(scene, { type: 'recursion:end', value: '5' });
    expect(scene.callStack).toHaveLength(2);

    // 第 2 层执行 代码块2，然后返回（原样返回 5）
    scene = mustApply(scene, { type: 'recursion:step' });
    scene = mustApply(scene, { type: 'recursion:return', value: '5' });
    expect(scene.callStack).toHaveLength(1);

    // 第 1 层执行 代码块2，然后返回
    scene = mustApply(scene, { type: 'recursion:step' });
    scene = mustApply(scene, { type: 'recursion:return', value: '5' });

    expect(scene.callStack).toEqual([]);
    expect(scene.returnLog.map((record) => record.value)).toEqual(['5', '5', '5']);
    expect(scene.returnLog.map((record) => record.ordinal)).toEqual([3, 2, 1]);
    expect(scene.description).toContain('递归结束');
  });

  it('手动结束会跳过这一层剩下的步骤', () => {
    // 只推进 1 步：第 1 层刚执行完 代码块1
    const scene = advance(mustApply(defined(), { type: 'recursion:start' }), 1);
    const ended = mustApply(scene, { type: 'recursion:end', value: '0' });
    expect(ended.callStack).toEqual([]);
    expect(ended.returnLog).toHaveLength(1);
    expect(ended.returnLog[0]?.ordinal).toBe(1);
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
    const plain = mustApply(createEmptyScene(), { type: 'call:call', fn: 'f', args: [] });
    expectFailure(plain, { type: 'recursion:step' }, '没有进行中的递归');
  });

  it('超过最大深度时停下并提示先结束这一层', () => {
    const scene = mustApply(
      defined({
        ...PLAN,
        items: [{ kind: 'call', id: 'c1', label: '递归调用1' }],
      }),
      { type: 'recursion:start' },
    );
    let current = scene;
    let error = '';
    for (let step = 0; step < 400; step += 1) {
      const result = applyOperation(current, { type: 'recursion:step' });
      if (!result.ok) {
        error = result.error;
        break;
      }
      current = result.scene;
    }
    expect(error).toContain('最大深度');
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
