import { describe, expect, it } from 'vitest';
import { diffScene } from '../diff';
import { applyOperation } from '../operations';
import { queueSlotItems } from '../queue';
import { createEmptyScene } from '../scene';
import type { Operation, RecursionPlan, Scene } from '../types';

const PLAN: RecursionPlan = {
  fn: 'sum',
  vars: [{ name: 'n', kind: 'number', initial: '3', isParam: true }],
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', code: ['n = n - 1'] },
    { kind: 'call', id: 'c1', label: '递归调用1', args: ['n'] },
    { kind: 'block', id: 'b2', label: '代码块2', code: ['n = n + 1'] },
  ],
};

function mustApply(scene: Scene, op: Operation): Scene {
  const result = applyOperation(scene, op);
  if (!result.ok) throw new Error(result.error);
  return result.scene;
}

describe('场景 diff', () => {
  it('插入：新增 1 个元素并移动后续元素', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2, 3' });
    const after = mustApply(before, { type: 'array:insert', index: 1, value: '9' });
    const diff = diffScene(before, after);

    expect(diff.array.added).toEqual([after.array[1]?.id]);
    expect(diff.array.removed).toEqual([]);
    expect(diff.array.changed).toEqual([]);
    expect(diff.array.moved).toHaveLength(2);
    expect(diff.array.movedDetails).toEqual([
      { id: after.array[2]?.id, from: 1, to: 2 },
      { id: after.array[3]?.id, from: 2, to: 3 },
    ]);
    expect(diff.hasChanges).toBe(true);
    expect(diff.summary.join('；')).toContain('数组新增 1 个元素');
    expect(diff.summary.join('；')).toContain('数组移动 2 个元素');
  });

  it('末尾追加：只新增，不产生移动', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const after = mustApply(before, { type: 'array:append', value: '3' });
    const diff = diffScene(before, after);
    expect(diff.array.added).toEqual([after.array[2]?.id]);
    expect(diff.array.moved).toEqual([]);
  });

  it('调整容量：标记容量变化但没有元素变化', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const after = mustApply(before, { type: 'array:capacity', capacity: 12 });
    const diff = diffScene(before, after);
    expect(diff.arrayCapacityChanged).toBe(true);
    expect(diff.array.added).toEqual([]);
    expect(diff.hasChanges).toBe(true);
    expect(diff.summary.join('；')).toContain('数组容量调整为 12');
  });

  it('修改：报告 changed，而不是 added/removed', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const after = mustApply(before, { type: 'array:update', index: 1, value: '20' });
    const diff = diffScene(before, after);

    expect(diff.array.changed).toEqual([after.array[1]?.id]);
    expect(diff.array.added).toEqual([]);
    expect(diff.array.moved).toEqual([]);
    expect(diff.summary.join('；')).toContain('数组修改 1 个元素');
  });

  it('删除：报告 removed 元素 id', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2, 3' });
    const removedId = before.array[1]?.id;
    const after = mustApply(before, { type: 'array:delete', index: 1 });
    const diff = diffScene(before, after);

    expect(diff.array.removed).toEqual([removedId]);
    expect(diff.array.moved).toHaveLength(1);
    expect(diff.summary.join('；')).toContain('数组移除 1 个元素');
  });

  it('交换：两个元素被标记为移动', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: 'a, b, c' });
    const after = mustApply(before, { type: 'array:swap', i: 0, j: 2 });
    const diff = diffScene(before, after);

    expect(new Set(diff.array.moved)).toEqual(
      new Set([after.array[0]?.id, after.array[2]?.id]),
    );
    expect(diff.array.changed).toEqual([]);
    expect(diff.array.added).toEqual([]);
    expect(diff.array.removed).toEqual([]);
  });

  it('整体替换数组：旧元素全部移除、新元素全部新增', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const after = mustApply(before, { type: 'array:set', values: '7, 8, 9' });
    const diff = diffScene(before, after);

    expect(diff.array.removed).toHaveLength(2);
    expect(diff.array.added).toHaveLength(3);
    expect(diff.summary.join('；')).toContain('数组新增 3 个元素');
    expect(diff.summary.join('；')).toContain('数组移除 2 个元素');
  });

  it('栈 push / pop 产生对应差异摘要', () => {
    const empty = createEmptyScene();
    const pushed = mustApply(empty, { type: 'stack:push', value: 'A' });
    const pushDiff = diffScene(empty, pushed);
    expect(pushDiff.stack.added).toEqual([pushed.stack[0]?.id]);
    expect(pushDiff.summary.join('；')).toContain('栈新增 1 个元素');

    const popped = mustApply(pushed, { type: 'stack:pop' });
    const popDiff = diffScene(pushed, popped);
    expect(popDiff.stack.removed).toEqual([pushed.stack[0]?.id]);
    expect(popDiff.summary.join('；')).toContain('栈移除 1 个元素');
  });

  it('队列 enqueue / dequeue 产生对应差异', () => {
    const empty = createEmptyScene();
    const enqueued = mustApply(empty, { type: 'queue:enqueue', value: 'Q1' });
    const enqueueDiff = diffScene(empty, enqueued);
    expect(enqueueDiff.queue.added).toHaveLength(1);

    const dequeued = mustApply(enqueued, { type: 'queue:dequeue' });
    const dequeueDiff = diffScene(enqueued, dequeued);
    expect(dequeueDiff.queue.removed).toHaveLength(1);
    expect(dequeueDiff.summary.join('；')).toContain('队列移除 1 个元素');
  });

  it('循环队列：按物理槽位比较，出队不会让其他元素移动', () => {
    const ring = mustApply(createEmptyScene(), {
      type: 'queue:configure',
      kind: 'circular',
      capacity: 3,
    });
    const q1 = mustApply(ring, { type: 'queue:enqueue', value: 'a' });
    const q2 = mustApply(q1, { type: 'queue:enqueue', value: 'b' });
    const q3 = mustApply(q2, { type: 'queue:dequeue' });
    const diff = diffScene(q2, q3);

    expect(diff.queue.removed).toEqual([q2.queue[0]?.id]);
    expect(diff.queue.moved).toEqual([]);
    expect(queueSlotItems(q3).map((item) => item?.value)).toEqual([undefined, 'b', undefined]);
    expect(diff.queueConfigChanged).toBe(false);
  });

  it('切换队列类型会被标记', () => {
    const before = mustApply(createEmptyScene(), { type: 'queue:enqueue', value: 'a' });
    const after = mustApply(before, { type: 'queue:configure', kind: 'deque' });
    const diff = diffScene(before, after);
    expect(diff.queueConfigChanged).toBe(true);
    expect(diff.summary.join('；')).toContain('双向队列');
  });

  it('树：新增、修改、移除节点', () => {
    const before = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B, C' });
    const inserted = mustApply(before, { type: 'tree:insert', value: 'D' });
    const insertDiff = diffScene(before, inserted);
    expect(insertDiff.tree.added).toHaveLength(1);
    expect(insertDiff.summary.join('；')).toContain('树新增 1 个节点');

    const updated = mustApply(inserted, {
      type: 'tree:update',
      nodeId: inserted.tree[1]!.id,
      value: 'Z',
    });
    expect(diffScene(inserted, updated).tree.changed).toEqual([inserted.tree[1]?.id]);

    const removed = mustApply(updated, {
      type: 'tree:delete',
      nodeId: updated.tree[updated.tree.length - 1]!.id,
    });
    const removeDiff = diffScene(updated, removed);
    expect(removeDiff.tree.removed).toEqual([updated.tree[updated.tree.length - 1]?.id]);
  });

  it('图：顶点与边的增删', () => {
    const g1 = mustApply(createEmptyScene(), { type: 'graph:addNode', value: 'S' });
    const g2 = mustApply(g1, { type: 'graph:addNode', value: 'A' });
    const nodeDiff = diffScene(g1, g2);
    expect(nodeDiff.graph.nodesAdded).toEqual([g2.graphNodes[1]?.id]);

    const g3 = mustApply(g2, {
      type: 'graph:addEdge',
      from: g1.graphNodes[0]!.id,
      to: g2.graphNodes[1]!.id,
      directed: true,
    });
    const edgeDiff = diffScene(g2, g3);
    expect(edgeDiff.graph.edgesAdded).toHaveLength(1);
    expect(edgeDiff.summary.join('；')).toContain('图新增 1 条边');

    const g4 = mustApply(g3, { type: 'graph:removeNode', nodeId: g1.graphNodes[0]!.id });
    const removeDiff = diffScene(g3, g4);
    expect(removeDiff.graph.nodesRemoved).toHaveLength(1);
    expect(removeDiff.graph.edgesRemoved).toHaveLength(1);
  });

  it('调用栈 call / return 按帧 id 计算压栈与弹栈', () => {
    const empty = createEmptyScene();
    const first = mustApply(empty, { type: 'call:call', fn: 'factorial', args: ['3'] });
    const second = mustApply(first, { type: 'call:call', fn: 'factorial', args: ['2'] });

    const pushDiff = diffScene(first, second);
    expect(pushDiff.calls.pushed).toEqual([second.callStack[1]?.id]);
    expect(pushDiff.calls.popped).toEqual([]);
    expect(pushDiff.summary.join('；')).toContain('调用栈压入 factorial(2)');

    const third = mustApply(second, { type: 'call:return', value: '2' });
    const popDiff = diffScene(second, third);
    expect(popDiff.calls.pushed).toEqual([]);
    expect(popDiff.calls.popped).toEqual([second.callStack[1]?.id]);
    expect(popDiff.summary.join('；')).toContain('调用栈弹出 factorial(2)');
  });

  it('递归推进：父帧的步骤状态变化会被标记为 updated', () => {
    const defined = mustApply(createEmptyScene(), { type: 'recursion:define', plan: PLAN });
    const start = mustApply(defined, { type: 'recursion:start' });
    const block = mustApply(start, { type: 'recursion:step' });
    const blockDiff = diffScene(start, block);
    expect(blockDiff.calls.pushed).toEqual([]);
    expect(blockDiff.calls.updated).toEqual([start.callStack[0]?.id]);
    expect(blockDiff.summary.join('；')).toContain('执行步骤');

    const stepped = mustApply(block, { type: 'recursion:step' });
    const diff = diffScene(block, stepped);
    expect(diff.calls.pushed).toEqual([stepped.callStack[1]?.id]);
    expect(diff.calls.updated).toEqual([block.callStack[0]?.id]);
  });

  it('注释步骤没有数据变化', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1' });
    const after = mustApply(before, { type: 'note', text: '暂停一下' });
    const diff = diffScene(before, after);
    expect(diff.hasChanges).toBe(false);
    expect(diff.summary).toEqual(['本步骤未改变数据结构']);
    expect(diff.array.added).toEqual([]);
  });

  it('peek 不会产生结构变化', () => {
    const before = mustApply(createEmptyScene(), { type: 'stack:push', value: 'A' });
    const after = mustApply(before, { type: 'stack:peek' });
    const diff = diffScene(before, after);
    expect(diff.hasChanges).toBe(false);
    expect(diff.summary).toEqual(['本步骤未改变数据结构']);
  });
});
