import { describe, expect, it } from 'vitest';
import { diffScene } from '../diff';
import type { SceneDiff } from '../diff';
import { queueSlotItems } from '../queue';
import { createEmptyScene, DEFAULT_INSTANCE_IDS } from '../scene';
import type { RecursionPlan, Scene } from '../types';
import { mustApply, queueOf } from './helpers';

const PLAN: RecursionPlan = {
  fn: 'sum',
  vars: [{ name: 'n', kind: 'number', initial: '3', isParam: true }],
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', code: ['n = n - 1'] },
    { kind: 'call', id: 'c1', label: '递归调用1', args: ['n'] },
    { kind: 'block', id: 'b2', label: '代码块2', code: ['n = n + 1'] },
  ],
};

const ARRAY = DEFAULT_INSTANCE_IDS.array;
const STACK = DEFAULT_INSTANCE_IDS.stack;
const QUEUE = DEFAULT_INSTANCE_IDS.queue;
const TREE = DEFAULT_INSTANCE_IDS.tree;
const GRAPH = DEFAULT_INSTANCE_IDS.graph;

/** 取出某个实例在本步的差异。 */
function instanceDiff(diff: SceneDiff, id: string) {
  const found = diff.instances.get(id);
  if (!found) throw new Error(`缺少实例 ${id} 的差异`);
  return found;
}

function arrayItems(scene: Scene) {
  return scene.arrays[0]!.items;
}

describe('场景 diff', () => {
  it('插入：新增 1 个元素并移动后续元素', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2, 3' });
    const after = mustApply(before, { type: 'array:insert', index: 1, value: '9' });
    const diff = diffScene(before, after);
    const list = instanceDiff(diff, ARRAY).list;

    expect(list.added).toEqual([arrayItems(after)[1]?.id]);
    expect(list.removed).toEqual([]);
    expect(list.changed).toEqual([]);
    expect(list.moved).toHaveLength(2);
    expect(list.movedDetails).toEqual([
      { id: arrayItems(after)[2]?.id, from: 1, to: 2 },
      { id: arrayItems(after)[3]?.id, from: 2, to: 3 },
    ]);
    expect(diff.hasChanges).toBe(true);
    expect(diff.summary.join('；')).toContain('新增 1 个元素');
    expect(diff.summary.join('；')).toContain('移动 2 个元素');
    expect(diff.summary.join('；')).toContain('数组 1');
  });

  it('末尾追加：只新增，不产生移动', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const after = mustApply(before, { type: 'array:append', value: '3' });
    const list = instanceDiff(diffScene(before, after), ARRAY).list;
    expect(list.added).toEqual([arrayItems(after)[2]?.id]);
    expect(list.moved).toEqual([]);
  });

  it('调整容量：标记配置变化但没有元素变化', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const after = mustApply(before, { type: 'array:capacity', capacity: 12 });
    const diff = diffScene(before, after);
    const instance = instanceDiff(diff, ARRAY);
    expect(instance.configChanged).toBe(true);
    expect(instance.list.added).toEqual([]);
    expect(diff.hasChanges).toBe(true);
    expect(diff.summary.join('；')).toContain('配置发生变化');
  });

  it('修改：报告 changed，而不是 added/removed', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const after = mustApply(before, { type: 'array:update', index: 1, value: '20' });
    const diff = diffScene(before, after);
    const list = instanceDiff(diff, ARRAY).list;

    expect(list.changed).toEqual([arrayItems(after)[1]?.id]);
    expect(list.added).toEqual([]);
    expect(list.moved).toEqual([]);
    expect(diff.summary.join('；')).toContain('修改 1 个元素');
  });

  it('删除：报告 removed 元素 id', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2, 3' });
    const removedId = arrayItems(before)[1]?.id;
    const after = mustApply(before, { type: 'array:delete', index: 1 });
    const diff = diffScene(before, after);
    const list = instanceDiff(diff, ARRAY).list;

    expect(list.removed).toEqual([removedId]);
    expect(list.moved).toHaveLength(1);
    expect(diff.summary.join('；')).toContain('移除 1 个元素');
  });

  it('交换：两个元素被标记为移动', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: 'a, b, c' });
    const after = mustApply(before, { type: 'array:swap', i: 0, j: 2 });
    const list = instanceDiff(diffScene(before, after), ARRAY).list;

    expect(new Set(list.moved)).toEqual(
      new Set([arrayItems(after)[0]?.id, arrayItems(after)[2]?.id]),
    );
    expect(list.changed).toEqual([]);
    expect(list.added).toEqual([]);
    expect(list.removed).toEqual([]);
  });

  it('整体替换数组：旧元素全部移除、新元素全部新增', () => {
    const before = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const after = mustApply(before, { type: 'array:set', values: '7, 8, 9' });
    const diff = diffScene(before, after);
    const list = instanceDiff(diff, ARRAY).list;

    expect(list.removed).toHaveLength(2);
    expect(list.added).toHaveLength(3);
    expect(diff.summary.join('；')).toContain('新增 3 个元素');
    expect(diff.summary.join('；')).toContain('移除 2 个元素');
  });

  it('栈 push / pop 产生对应差异摘要', () => {
    const empty = createEmptyScene();
    const pushed = mustApply(empty, { type: 'stack:push', value: 'A' });
    const pushDiff = diffScene(empty, pushed);
    expect(instanceDiff(pushDiff, STACK).list.added).toEqual([pushed.stacks[0]!.items[0]?.id]);
    expect(pushDiff.summary.join('；')).toContain('新增 1 个元素');

    const popped = mustApply(pushed, { type: 'stack:pop' });
    const popDiff = diffScene(pushed, popped);
    expect(instanceDiff(popDiff, STACK).list.removed).toEqual([pushed.stacks[0]!.items[0]?.id]);
    expect(popDiff.summary.join('；')).toContain('移除 1 个元素');
  });

  it('队列 enqueue / dequeue 产生对应差异', () => {
    const empty = createEmptyScene();
    const enqueued = mustApply(empty, { type: 'queue:enqueue', value: 'Q1' });
    const enqueueDiff = diffScene(empty, enqueued);
    expect(instanceDiff(enqueueDiff, QUEUE).list.added).toHaveLength(1);

    const dequeued = mustApply(enqueued, { type: 'queue:dequeue' });
    const dequeueDiff = diffScene(enqueued, dequeued);
    expect(instanceDiff(dequeueDiff, QUEUE).list.removed).toHaveLength(1);
    expect(dequeueDiff.summary.join('；')).toContain('移除 1 个元素');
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
    const instance = instanceDiff(diffScene(q2, q3), QUEUE);

    expect(instance.list.removed).toEqual([queueOf(q2).items[0]?.id]);
    expect(instance.list.moved).toEqual([]);
    expect(queueSlotItems(queueOf(q3)).map((item) => item?.value)).toEqual([
      undefined,
      'b',
      undefined,
    ]);
    expect(instance.configChanged).toBe(false);
  });

  it('切换队列类型会被标记', () => {
    const before = mustApply(createEmptyScene(), { type: 'queue:enqueue', value: 'a' });
    const after = mustApply(before, { type: 'queue:configure', kind: 'deque' });
    const instance = instanceDiff(diffScene(before, after), QUEUE);
    expect(instance.configChanged).toBe(true);
    expect(instance.list.added).toEqual([]);
  });

  it('树：新增、修改、移除节点', () => {
    const before = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B, C' });
    const inserted = mustApply(before, { type: 'tree:insert', value: 'D' });
    const insertDiff = instanceDiff(diffScene(before, inserted), TREE);
    expect(insertDiff.tree.added).toHaveLength(1);
    expect(diffScene(before, inserted).summary.join('；')).toContain('树新增 1 个节点');

    const updated = mustApply(inserted, {
      type: 'tree:update',
      nodeId: inserted.trees[0]!.nodes[1]!.id,
      value: 'Z',
    });
    expect(instanceDiff(diffScene(inserted, updated), TREE).tree.changed).toEqual([
      inserted.trees[0]!.nodes[1]?.id,
    ]);

    const last = updated.trees[0]!.nodes[updated.trees[0]!.nodes.length - 1]!;
    const removed = mustApply(updated, { type: 'tree:delete', nodeId: last.id });
    const removeDiff = instanceDiff(diffScene(updated, removed), TREE);
    expect(removeDiff.tree.removed).toEqual([last.id]);
  });

  it('图：顶点与边的增删', () => {
    const g1 = mustApply(createEmptyScene(), { type: 'graph:addNode', value: 'S' });
    const g2 = mustApply(g1, { type: 'graph:addNode', value: 'A' });
    const nodeDiff = instanceDiff(diffScene(g1, g2), GRAPH);
    expect(nodeDiff.graph.nodesAdded).toEqual([g2.graphs[0]!.nodes[1]?.id]);

    const g3 = mustApply(g2, {
      type: 'graph:addEdge',
      from: g1.graphs[0]!.nodes[0]!.id,
      to: g2.graphs[0]!.nodes[1]!.id,
      directed: true,
    });
    const edgeDiff = diffScene(g2, g3);
    expect(instanceDiff(edgeDiff, GRAPH).graph.edgesAdded).toHaveLength(1);
    expect(edgeDiff.summary.join('；')).toContain('图新增 1 条边');

    const g4 = mustApply(g3, { type: 'graph:removeNode', nodeId: g1.graphs[0]!.nodes[0]!.id });
    const removeDiff = instanceDiff(diffScene(g3, g4), GRAPH);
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
    expect(instanceDiff(diff, ARRAY).list.added).toEqual([]);
  });

  it('peek 不会产生结构变化', () => {
    const before = mustApply(createEmptyScene(), { type: 'stack:push', value: 'A' });
    const after = mustApply(before, { type: 'stack:peek' });
    const diff = diffScene(before, after);
    expect(diff.hasChanges).toBe(false);
    expect(diff.summary).toEqual(['本步骤未改变数据结构']);
  });

  it('多实例：只有被操作的实例有差异', () => {
    const base = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const created = mustApply(base, { type: 'instance:add', kind: 'array' });
    const secondId = created.arrays[1]!.id;
    const filled = mustApply(created, {
      type: 'array:set',
      target: secondId,
      values: '9, 9',
    });

    const diff = diffScene(created, filled);
    expect(instanceDiff(diff, secondId).list.added).toHaveLength(2);
    expect(instanceDiff(diff, ARRAY).hasChanges).toBe(false);
    expect(diff.summary.join('；')).toContain('数组 2');

    const createDiff = diffScene(base, created);
    expect(instanceDiff(createDiff, secondId).created).toBe(true);
    expect(createDiff.summary.join('；')).toContain('新建实例');
  });
});
