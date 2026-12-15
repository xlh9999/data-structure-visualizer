import { describe, expect, it } from 'vitest';
import type { AnimPlan } from '../animation';
import { EMPTY_PLAN, planAnimation } from '../animation';
import { diffScene } from '../diff';
import { createEmptyScene } from '../scene';
import type { RecursionPlan, Scene } from '../types';
import { mustApply } from './helpers';

const PLAN: RecursionPlan = {
  fn: 'sum',
  vars: [{ name: 'n', kind: 'number', initial: '3', isParam: true }],
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', code: ['n = n - 1'] },
    { kind: 'call', id: 'c1', label: '递归调用1', args: ['n'] },
    { kind: 'block', id: 'b2', label: '代码块2', code: ['n = n + 1'] },
  ],
};

/** 按差异生成动画计划。 */
function planOf(previous: Scene, next: Scene): AnimPlan {
  return planAnimation(previous, next, diffScene(previous, next));
}

function keys(plan: AnimPlan): string[] {
  return plan.phases.map((phase) => phase.key);
}

function phase(plan: AnimPlan, key: string) {
  const found = plan.phases.find((item) => item.key === key);
  if (!found) throw new Error(`缺少阶段 ${key}：${keys(plan).join(' / ')}`);
  return found;
}

describe('数组动画阶段', () => {
  it('插入：先检查容量，再整体右移一格，最后放入新元素', () => {
    const previous = mustApply(createEmptyScene(), {
      type: 'array:set',
      values: '1, 2, 3, 4, 5, 6',
      capacity: 8,
    });
    const next = mustApply(previous, { type: 'array:insert', index: 1, value: '9' });
    const plan = planOf(previous, next);

    expect(plan.structure).toBe('array');
    expect(keys(plan)).toEqual(['check', 'shift', 'place']);

    const newId = next.arrays[0]!.items[1]!.id;
    const check = phase(plan, 'check');
    expect(check.label).toContain('检查容量');
    expect(check.hidden).toEqual([newId]);
    expect(check.slots?.get(previous.arrays[0]!.items[1]!.id)).toBe(1);

    // 一次移动所有被挤开的元素，避免分批时先前移动的元素在下一阶段被还原
    const shift = phase(plan, 'shift');
    expect(shift.label).toContain('整体右移一格');
    expect(shift.hidden).toEqual([newId]);
    expect(shift.slots?.get(previous.arrays[0]!.items[1]!.id)).toBe(2);
    expect(shift.slots?.get(previous.arrays[0]!.items[5]!.id)).toBe(6);
    expect(shift.focus).toHaveLength(5);

    const place = phase(plan, 'place');
    expect(place.slots?.get(newId)).toBe(1);
    expect(place.focus).toEqual([newId]);
    expect(place.hidden).toBeUndefined();
  });

  it('末尾追加：只有容量检查和放入两个阶段', () => {
    const previous = mustApply(createEmptyScene(), {
      type: 'array:set',
      values: '1, 2',
      capacity: 3,
    });
    const next = mustApply(previous, { type: 'array:append', value: '3' });
    const plan = planOf(previous, next);

    expect(keys(plan)).toEqual(['check', 'place']);
    expect(phase(plan, 'check').hidden).toEqual([next.arrays[0]!.items[2]!.id]);
    expect(phase(plan, 'check').label).toContain('未满');
    expect(phase(plan, 'place').slots?.get(next.arrays[0]!.items[2]!.id)).toBe(2);
  });

  it('删除：先取出元素，再把后面的元素依次左移', () => {
    const previous = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2, 3, 4' });
    const next = mustApply(previous, { type: 'array:delete', index: 1 });
    const plan = planOf(previous, next);

    expect(keys(plan)).toEqual(['take', 'shift', 'done']);
    const removedId = previous.arrays[0]!.items[1]!.id;
    const take = phase(plan, 'take');
    expect(take.lifted).toEqual([removedId]);
    expect(take.label).toContain('取出索引 1');
    expect(take.slots?.get(removedId)).toBe(1);

    const shift = phase(plan, 'shift');
    expect(shift.label).toContain('左移');
    expect(shift.slots?.get(previous.arrays[0]!.items[2]!.id)).toBe(1);
    expect(shift.slots?.get(previous.arrays[0]!.items[3]!.id)).toBe(2);

    expect(phase(plan, 'done').slots?.get(previous.arrays[0]!.items[3]!.id)).toBe(2);
  });

  it('交换：两个元素先抬出数组，再移动到对方位置，最后放回', () => {
    const previous = mustApply(createEmptyScene(), { type: 'array:set', values: 'a, b, c, d' });
    const next = mustApply(previous, { type: 'array:swap', i: 0, j: 3 });
    const plan = planOf(previous, next);

    expect(keys(plan)).toEqual(['lift', 'move', 'drop']);
    const leftId = previous.arrays[0]!.items[0]!.id;
    const rightId = previous.arrays[0]!.items[3]!.id;

    const lift = phase(plan, 'lift');
    expect(lift.lifted).toEqual([leftId, rightId]);
    expect(lift.slots?.get(leftId)).toBe(0);
    expect(lift.slots?.get(rightId)).toBe(3);

    const move = phase(plan, 'move');
    expect(move.lifted).toEqual([leftId, rightId]);
    expect(move.slots?.get(leftId)).toBe(3);
    expect(move.slots?.get(rightId)).toBe(0);

    const drop = phase(plan, 'drop');
    expect(drop.lifted).toBeUndefined();
    expect(drop.focus).toBeUndefined();
  });

  it('修改：先定位旧值，再写入新值', () => {
    const previous = mustApply(createEmptyScene(), { type: 'array:set', values: '5, 6' });
    const next = mustApply(previous, { type: 'array:update', index: 0, value: '7' });
    const plan = planOf(previous, next);

    expect(keys(plan)).toEqual(['locate', 'write']);
    const id = previous.arrays[0]!.items[0]!.id;
    expect(phase(plan, 'locate').texts?.get(id)).toBe('5');
    expect(phase(plan, 'locate').focus).toEqual([id]);
    expect(phase(plan, 'write').texts).toBeUndefined();
    expect(phase(plan, 'write').label).toContain('修改为');
  });

  it('整体替换与容量调整', () => {
    const previous = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const replaced = mustApply(previous, { type: 'array:set', values: '3, 4' });
    const replacePlan = planOf(previous, replaced);
    expect(keys(replacePlan)).toEqual(['clear', 'fill']);
    expect(phase(replacePlan, 'clear').hidden).toEqual(replaced.arrays[0]!.items.map((item) => item.id));

    const resized = mustApply(previous, { type: 'array:capacity', capacity: 12 });
    const capacityPlan = planOf(previous, resized);
    expect(capacityPlan.structure).toBe('array');
    expect(keys(capacityPlan)).toEqual(['capacity']);
    expect(phase(capacityPlan, 'capacity').label).toContain('12');
  });

  it('倒放插入时得到「取出 + 左移」阶段', () => {
    const previous = mustApply(createEmptyScene(), {
      type: 'array:set',
      values: '1, 2, 3, 4, 5, 6',
      capacity: 8,
    });
    const next = mustApply(previous, { type: 'array:insert', index: 1, value: '9' });
    const reverse = planOf(next, previous);

    expect(keys(reverse)).toEqual(['take', 'shift', 'done']);
    expect(phase(reverse, 'take').lifted).toEqual([next.arrays[0]!.items[1]!.id]);
  });
});

describe('栈与队列动画阶段', () => {
  it('入栈分「准备」和「压入」两步，出栈先抬起再落定', () => {
    const previous = mustApply(createEmptyScene(), { type: 'stack:push', value: 'A' });
    const pushed = mustApply(previous, { type: 'stack:push', value: 'B' });
    const pushPlan = planOf(previous, pushed);
    expect(pushPlan.structure).toBe('stack');
    expect(keys(pushPlan)).toEqual(['ready', 'push']);
    expect(phase(pushPlan, 'ready').hidden).toEqual([pushed.stacks[0]!.items[1]!.id]);
    expect(phase(pushPlan, 'push').focus).toEqual([pushed.stacks[0]!.items[1]!.id]);

    const popped = mustApply(pushed, { type: 'stack:pop' });
    const popPlan = planOf(pushed, popped);
    expect(keys(popPlan)).toEqual(['pop', 'settle']);
    expect(phase(popPlan, 'pop').lifted).toEqual([pushed.stacks[0]!.items[1]!.id]);
  });

  it('peek 只给一个聚焦阶段', () => {
    const previous = mustApply(createEmptyScene(), { type: 'stack:push', value: 'A' });
    const peeked = mustApply(previous, { type: 'stack:peek' });
    const plan = planOf(previous, peeked);
    expect(plan.structure).toBe('stack');
    expect(keys(plan)).toEqual(['peek']);
    expect(phase(plan, 'peek').focus).toEqual([previous.stacks[0]!.items[0]!.id]);
  });

  it('单向队列：入队一步完成，出队先取出再前移', () => {
    const empty = createEmptyScene();
    const one = mustApply(empty, { type: 'queue:enqueue', value: 'a' });
    const enqueuePlan = planOf(empty, one);
    expect(enqueuePlan.structure).toBe('queue');
    expect(keys(enqueuePlan)).toEqual(['in']);

    const two = mustApply(one, { type: 'queue:enqueue', value: 'b' });
    const dequeued = mustApply(two, { type: 'queue:dequeue' });
    const dequeuePlan = planOf(two, dequeued);
    expect(keys(dequeuePlan)).toEqual(['out', 'shift', 'done']);
    expect(phase(dequeuePlan, 'out').lifted).toEqual([two.queues[0]!.items[0]!.id]);
    expect(phase(dequeuePlan, 'shift').slots?.get(two.queues[0]!.items[1]!.id)).toBe(0);
  });

  it('循环队列：入队先检查容量，出队只移动队首指针', () => {
    const ring = mustApply(createEmptyScene(), {
      type: 'queue:configure',
      kind: 'circular',
      capacity: 3,
    });
    const one = mustApply(ring, { type: 'queue:enqueue', value: 'a' });
    const two = mustApply(one, { type: 'queue:enqueue', value: 'b' });
    const enqueuePlan = planOf(one, two);
    expect(keys(enqueuePlan)).toEqual(['check', 'in']);
    expect(phase(enqueuePlan, 'check').hidden).toEqual([two.queues[0]!.items[1]!.id]);
    expect(phase(enqueuePlan, 'in').label).toContain('槽位 1');

    const dequeued = mustApply(two, { type: 'queue:dequeue' });
    const dequeuePlan = planOf(two, dequeued);
    expect(keys(dequeuePlan)).toEqual(['out', 'done']);
    expect(phase(dequeuePlan, 'out').lifted).toEqual([two.queues[0]!.items[0]!.id]);
    expect(phase(dequeuePlan, 'done').label).toContain('队首移动到槽位 1');
  });

  it('切换队列类型只有一个阶段', () => {
    const previous = createEmptyScene();
    const next = mustApply(previous, { type: 'queue:configure', kind: 'deque' });
    const plan = planOf(previous, next);
    expect(keys(plan)).toEqual(['configure']);
    expect(phase(plan, 'configure').label).toContain('双向队列');
  });
});

describe('树、图与递归动画阶段', () => {
  it('插入树节点：先找到空位，再插入', () => {
    const previous = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B, C' });
    const next = mustApply(previous, { type: 'tree:insert', value: 'D' });
    const plan = planOf(previous, next);

    expect(plan.structure).toBe('tree');
    expect(keys(plan)).toEqual(['slot', 'insert']);
    const node = next.trees[0]!.nodes[next.trees[0]!.nodes.length - 1]!;
    expect(phase(plan, 'slot').hidden).toEqual([node.id]);
    expect(phase(plan, 'slot').focus).toEqual([previous.trees[0]!.nodes[1]!.id]);
    expect(phase(plan, 'insert').focus).toEqual([node.id]);
  });

  it('修改与删除树节点', () => {
    const previous = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B' });
    const updated = mustApply(previous, {
      type: 'tree:update',
      nodeId: previous.trees[0]!.nodes[1]!.id,
      value: 'Z',
    });
    const updatePlan = planOf(previous, updated);
    expect(keys(updatePlan)).toEqual(['locate', 'write']);
    expect(phase(updatePlan, 'locate').texts?.get(previous.trees[0]!.nodes[1]!.id)).toBe('B');

    const deleted = mustApply(previous, { type: 'tree:delete', nodeId: previous.trees[0]!.nodes[1]!.id });
    const deletePlan = planOf(previous, deleted);
    expect(keys(deletePlan)).toEqual(['remove']);
    expect(phase(deletePlan, 'remove').lifted).toEqual([previous.trees[0]!.nodes[1]!.id]);
  });

  it('重建树分「清空」与「写入」', () => {
    const previous = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B' });
    const next = mustApply(previous, { type: 'tree:set', values: 'X, Y, Z' });
    const plan = planOf(previous, next);
    expect(keys(plan)).toEqual(['clear', 'fill']);
    expect(phase(plan, 'clear').hidden).toEqual(next.trees[0]!.nodes.map((node) => node.id));
  });

  it('图：新增顶点、新增边、删除顶点连带删除边', () => {
    const previous = mustApply(createEmptyScene(), { type: 'graph:addNode', value: 'S' });
    const withNode = mustApply(previous, { type: 'graph:addNode', value: 'A' });
    const nodePlan = planOf(previous, withNode);
    expect(nodePlan.structure).toBe('graph');
    expect(keys(nodePlan)).toEqual(['node-in']);
    expect(phase(nodePlan, 'node-in').focus).toEqual([withNode.graphs[0]!.nodes[1]!.id]);

    const withEdge = mustApply(withNode, {
      type: 'graph:addEdge',
      from: withNode.graphs[0]!.nodes[0]!.id,
      to: withNode.graphs[0]!.nodes[1]!.id,
      directed: true,
    });
    const edgePlan = planOf(withNode, withEdge);
    expect(keys(edgePlan)).toEqual(['edge-in']);
    expect(phase(edgePlan, 'edge-in').focus).toEqual([withEdge.graphs[0]!.edges[0]!.id]);

    const removed = mustApply(withEdge, {
      type: 'graph:removeNode',
      nodeId: withEdge.graphs[0]!.nodes[0]!.id,
    });
    const removePlan = planOf(withEdge, removed);
    expect(keys(removePlan)).toEqual(['node-out', 'edge-out']);
    expect(phase(removePlan, 'node-out').lifted).toEqual([withEdge.graphs[0]!.nodes[0]!.id]);
    expect(phase(removePlan, 'edge-out').focus).toEqual([withEdge.graphs[0]!.edges[0]!.id]);
  });

  it('递归：入栈分「准备压入」和「入栈」，返回有单独的阶段', () => {
    const defined = mustApply(createEmptyScene(), { type: 'recursion:define', plan: PLAN });
    const start = mustApply(defined, { type: 'recursion:start' });
    const startPlan = planOf(defined, start);
    expect(startPlan.structure).toBe('recursion');
    expect(keys(startPlan)).toEqual(['push']);
    expect(phase(startPlan, 'push').label).toContain('第 1 次调用');

    const block = mustApply(start, { type: 'recursion:step' });
    const blockPlan = planOf(start, block);
    expect(keys(blockPlan)).toEqual(['update']);
    expect(phase(blockPlan, 'update').label).toContain('代码块1');

    const child = mustApply(block, { type: 'recursion:step' });
    const childPlan = planOf(block, child);
    expect(keys(childPlan)).toEqual(['push']);
    expect(phase(childPlan, 'push').label).toContain('第 2 次调用');

    const top = child.callStack[child.callStack.length - 1]!;
    const returned = mustApply(child, { type: 'recursion:end', value: '1' });
    const returnPlan = planOf(child, returned);
    expect(keys(returnPlan)).toEqual(['return']);
    expect(phase(returnPlan, 'return').label).toContain('被手动结束');
    expect(phase(returnPlan, 'return').label).toContain('返回值');
    expect(phase(returnPlan, 'return').focus).toEqual([top.id]);
  });

  it('只有步骤状态变化时给出更新阶段', () => {
    const defined = mustApply(createEmptyScene(), { type: 'recursion:define', plan: PLAN });
    const base = mustApply(defined, { type: 'recursion:start' });
    const frame = base.callStack[0]!;
    const next: Scene = {
      ...base,
      callStack: [
        {
          ...frame,
          exec: { ...frame.exec!, index: 1, line: 0 },
        },
      ],
    };

    const plan = planOf(base, next);
    expect(plan.structure).toBe('recursion');
    expect(keys(plan)).toEqual(['update']);
    expect(phase(plan, 'update').label).toContain('代码块1');
  });

  it('注释不产生动画', () => {
    const previous = mustApply(createEmptyScene(), { type: 'array:set', values: '1' });
    const next = mustApply(previous, { type: 'note', text: '说明' });
    expect(planOf(previous, next)).toBe(EMPTY_PLAN);
  });
});
