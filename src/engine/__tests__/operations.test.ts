import { describe, expect, it } from 'vitest';
import { parseListInput } from '../operations';
import { createEmptyScene } from '../scene';
import type { Scene } from '../types';
import { expectFailure, mustApply } from './helpers';

describe('数组操作', () => {
  it('设置数组：生成唯一稳定 id、保留值顺序并写入说明', () => {
    const scene = mustApply(createEmptyScene(), {
      type: 'array:set',
      values: '3, 1, 4',
    });
    expect(scene.arrays[0]!.items.map((item) => item.value)).toEqual(['3', '1', '4']);
    const ids = scene.arrays[0]!.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(3);
    expect(scene.description).toContain('设置数组');
    expect(scene.operation?.type).toBe('array:set');
    expect(scene.highlight).toBeNull();
    expect(scene.arrays[0]!.capacity).toBe(8);
  });

  it('设置数组时可以指定容量，容量不能小于元素个数', () => {
    const scene = mustApply(createEmptyScene(), {
      type: 'array:set',
      values: '1, 2, 3',
      capacity: 5,
    });
    expect(scene.arrays[0]!.capacity).toBe(5);
    expectFailure(
      createEmptyScene(),
      { type: 'array:set', values: '1, 2, 3', capacity: 2 },
      '容量不能小于元素个数',
    );
  });

  it('末尾追加：新元素加在最后，直到数组满', () => {
    const first = mustApply(createEmptyScene(), {
      type: 'array:set',
      values: '1, 2',
      capacity: 3,
    });
    const second = mustApply(first, { type: 'array:append', value: '3' });
    expect(second.arrays[0]!.items.map((item) => item.value)).toEqual(['1', '2', '3']);
    expect(second.highlight?.ids).toEqual([second.arrays[0]!.items[2]?.id]);
    expect(second.description).toContain('末尾');
    expectFailure(second, { type: 'array:append', value: '4' }, '数组已满');
  });

  it('指定位置插入：新 id 加入，原元素 id 保持不变并右移', () => {
    const first = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2, 3' });
    const oldIds = first.arrays[0]!.items.map((item) => item.id);
    const second = mustApply(first, { type: 'array:insert', index: 1, value: '9' });

    expect(second.arrays[0]!.items.map((item) => item.value)).toEqual(['1', '9', '2', '3']);
    expect(second.arrays[0]!.items[0]?.id).toBe(oldIds[0]);
    expect(second.arrays[0]!.items[2]?.id).toBe(oldIds[1]);
    expect(second.arrays[0]!.items[3]?.id).toBe(oldIds[2]);
    expect(second.arrays[0]!.items[1]?.id).not.toBe(oldIds[0]);
    expect(second.highlight?.ids).toEqual([second.arrays[0]!.items[1]?.id]);
    expect(second.description).toContain('索引 1');
    expect(second.description).toContain('右移');
  });

  it('数组已满时不能插入', () => {
    const full = mustApply(createEmptyScene(), {
      type: 'array:set',
      values: '1, 2',
      capacity: 2,
    });
    expectFailure(full, { type: 'array:insert', index: 0, value: '3' }, '数组已满');
  });

  it('调整容量：不能小于当前元素个数，也不能与原容量相同', () => {
    const scene = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2, 3' });
    const bigger = mustApply(scene, { type: 'array:capacity', capacity: 12 });
    expect(bigger.arrays[0]!.capacity).toBe(12);
    expect(bigger.arrays[0]!.items).toBe(scene.arrays[0]!.items);
    expectFailure(bigger, { type: 'array:capacity', capacity: 2 }, '容量不能小于当前元素个数');
    expectFailure(bigger, { type: 'array:capacity', capacity: 12 }, '容量没有变化');
  });

  it('删除元素：按索引移除并保持后续元素顺序', () => {
    const first = mustApply(createEmptyScene(), { type: 'array:set', values: 'a b c' });
    const second = mustApply(first, { type: 'array:delete', index: 1 });
    expect(second.arrays[0]!.items.map((item) => item.value)).toEqual(['a', 'c']);
    expect(second.arrays[0]!.items.length).toBe(2);
    expect(first.arrays[0]!.items.length).toBe(3);
    expect(second.description).toContain('删除');
  });

  it('修改元素：id 不变、值更新，并产生 changed diff 依据', () => {
    const first = mustApply(createEmptyScene(), { type: 'array:set', values: '5, 6' });
    const target = first.arrays[0]!.items[0];
    const second = mustApply(first, { type: 'array:update', index: 0, value: '7' });
    expect(second.arrays[0]!.items[0]?.id).toBe(target?.id);
    expect(second.arrays[0]!.items[0]?.value).toBe('7');
    expect(second.highlight?.ids).toContain(target?.id);
    expect(second.seq).toBe(first.seq);
  });

  it('交换元素：两个 id 随值一起交换位置', () => {
    const first = mustApply(createEmptyScene(), { type: 'array:set', values: 'x, y, z' });
    const ids = first.arrays[0]!.items.map((item) => item.id);
    const second = mustApply(first, { type: 'array:swap', i: 0, j: 2 });
    expect(second.arrays[0]!.items.map((item) => item.value)).toEqual(['z', 'y', 'x']);
    expect(second.arrays[0]!.items[0]?.id).toBe(ids[2]);
    expect(second.arrays[0]!.items[2]?.id).toBe(ids[0]);
    expect(second.highlight?.ids).toEqual(expect.arrayContaining([ids[0], ids[2]]));
  });

  it('拒绝非法索引与空值', () => {
    const scene = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    expectFailure(scene, { type: 'array:insert', index: 5, value: '3' }, '插入位置');
    expectFailure(scene, { type: 'array:delete', index: -1 }, '不能为负数');
    expectFailure(scene, { type: 'array:update', index: 9, value: '3' }, '超出范围');
    expectFailure(scene, { type: 'array:insert', index: 0, value: '   ' }, '不能为空');
    expectFailure(scene, { type: 'array:swap', i: 0, j: 0 }, '相同');
    expectFailure(scene, { type: 'array:set', values: ' , ' }, '至少一个元素');
    expectFailure(createEmptyScene(), { type: 'array:delete', index: 0 }, '为空');
  });

  it('解析多种分隔符', () => {
    expect(parseListInput('1, 2，3 4、5')).toEqual(['1', '2', '3', '4', '5']);
    expect(parseListInput('  ')).toEqual([]);
  });

  it('操作不会修改原场景（不可变）', () => {
    const first = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2, 3' });
    const snapshot = JSON.parse(JSON.stringify(first)) as Scene;
    mustApply(first, { type: 'array:insert', index: 0, value: '0' });
    mustApply(first, { type: 'array:delete', index: 2 });
    mustApply(first, { type: 'array:append', value: '9' });
    expect(first).toEqual(snapshot);
  });
});

describe('栈操作', () => {
  it('push / pop 遵循后进先出', () => {
    const s1 = mustApply(createEmptyScene(), { type: 'stack:push', value: 'A' });
    const s2 = mustApply(s1, { type: 'stack:push', value: 'B' });
    expect(s2.stacks[0]!.items.map((item) => item.value)).toEqual(['A', 'B']);
    expect(s2.stacks[0]!.items[1]?.id).toBeTruthy();
    expect(s2.description).toContain('栈深度变为 2');

    const s3 = mustApply(s2, { type: 'stack:pop' });
    expect(s3.stacks[0]!.items.map((item) => item.value)).toEqual(['A']);
    expect(s3.description).toContain('弹出栈顶元素');
  });

  it('peek 不改变栈内容，但高亮栈顶', () => {
    const s1 = mustApply(createEmptyScene(), { type: 'stack:push', value: 'A' });
    const s2 = mustApply(s1, { type: 'stack:push', value: 'B' });
    const peeked = mustApply(s2, { type: 'stack:peek' });
    expect(peeked.stacks[0]!.items.map((item) => item.value)).toEqual(['A', 'B']);
    expect(peeked.highlight?.ids).toEqual([peeked.stacks[0]!.items[1]?.id]);
    expect(peeked.seq).toBe(s2.seq);
  });

  it('空栈操作返回错误', () => {
    expectFailure(createEmptyScene(), { type: 'stack:pop' }, '为空');
    expectFailure(createEmptyScene(), { type: 'stack:peek' }, '为空');
    expectFailure(createEmptyScene(), { type: 'stack:push', value: '' }, '不能为空');
  });
});

describe('队列操作', () => {
  it('单向队列：enqueue / dequeue 遵循先进先出', () => {
    const q1 = mustApply(createEmptyScene(), { type: 'queue:enqueue', value: '任务一' });
    const q2 = mustApply(q1, { type: 'queue:enqueue', value: '任务二' });
    expect(q2.queues[0]!.items.map((item) => item.value)).toEqual(['任务一', '任务二']);

    const q3 = mustApply(q2, { type: 'queue:dequeue' });
    expect(q3.queues[0]!.items.map((item) => item.value)).toEqual(['任务二']);
    expect(q3.description).toContain('队首');
  });

  it('双向队列：可以在队首入队、队尾出队', () => {
    const base = mustApply(createEmptyScene(), {
      type: 'queue:configure',
      kind: 'deque',
    });
    expect(base.queues[0]!.kind).toBe('deque');
    const q1 = mustApply(base, { type: 'queue:enqueue', value: 'b' });
    const q2 = mustApply(q1, { type: 'queue:pushFront', value: 'a' });
    expect(q2.queues[0]!.items.map((item) => item.value)).toEqual(['a', 'b']);
    const q3 = mustApply(q2, { type: 'queue:popBack' });
    expect(q3.queues[0]!.items.map((item) => item.value)).toEqual(['a']);
  });

  it('单向队列不支持队首入队与队尾出队', () => {
    expectFailure(createEmptyScene(), { type: 'queue:pushFront', value: 'x' }, '双向队列');
    expectFailure(createEmptyScene(), { type: 'queue:popBack' }, '双向队列');
  });

  it('循环队列：队首指针前进，队尾绕回开头', () => {
    const ring = mustApply(createEmptyScene(), {
      type: 'queue:configure',
      kind: 'circular',
      capacity: 3,
    });
    const q1 = mustApply(ring, { type: 'queue:enqueue', value: 'a' });
    const q2 = mustApply(q1, { type: 'queue:enqueue', value: 'b' });
    const q3 = mustApply(q2, { type: 'queue:dequeue' });
    expect(q3.queues[0]!.head).toBe(1);
    expect(q3.queues[0]!.items.map((item) => item.value)).toEqual(['b']);

    const q4 = mustApply(q3, { type: 'queue:enqueue', value: 'c' });
    const q5 = mustApply(q4, { type: 'queue:enqueue', value: 'd' });
    expect(q5.queues[0]!.items.map((item) => item.value)).toEqual(['b', 'c', 'd']);
    expect(q5.description).toContain('槽位 0');
    expectFailure(q5, { type: 'queue:enqueue', value: 'e' }, '已满');

    const emptied = mustApply(q5, { type: 'queue:dequeue' });
    const cleared = mustApply(emptied, { type: 'queue:dequeue' });
    const empty = mustApply(cleared, { type: 'queue:dequeue' });
    expect(empty.queues[0]!.items).toEqual([]);
    expect(empty.queues[0]!.head).toBe(0);
  });

  it('切换队列类型：相同配置被拒绝，容量需容纳现有元素', () => {
    const scene = mustApply(createEmptyScene(), { type: 'queue:enqueue', value: 'a' });
    expectFailure(scene, { type: 'queue:configure', kind: 'simple' }, '没有变化');
    expectFailure(scene, { type: 'queue:configure', kind: 'circular', capacity: 1 }, '容量需在');
    const circular = mustApply(scene, { type: 'queue:configure', kind: 'circular' });
    expect(circular.queues[0]!.kind).toBe('circular');
    expect(circular.queues[0]!.head).toBe(0);
  });

  it('空队列 dequeue 返回错误', () => {
    expectFailure(createEmptyScene(), { type: 'queue:dequeue' }, '为空');
  });
});

describe('树操作', () => {
  it('按层序建树并保持父子关系', () => {
    const scene = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B, C, null, E' });
    expect(scene.trees[0]!.nodes.map((node) => node.value)).toEqual(['A', 'B', 'C', 'E']);
    const root = scene.trees[0]!.nodes[0];
    expect(root?.parentId).toBeNull();
    expect(root?.leftId).toBe(scene.trees[0]!.nodes[1]?.id);
    expect(root?.rightId).toBe(scene.trees[0]!.nodes[2]?.id);
    expect(scene.trees[0]!.nodes[1]?.leftId).toBeNull();
    expect(scene.trees[0]!.nodes[1]?.rightId).toBe(scene.trees[0]!.nodes[3]?.id);
    expect(scene.trees[0]!.nodes[3]?.parentId).toBe(scene.trees[0]!.nodes[1]?.id);
  });

  it('默认插入到层序中的第一个空位', () => {
    const base = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B, C, D' });
    const scene = mustApply(base, { type: 'tree:insert', value: 'E' });
    const node = scene.trees[0]!.nodes[scene.trees[0]!.nodes.length - 1];
    const parent = scene.trees[0]!.nodes.find((item) => item.id === node?.parentId);
    expect(parent?.value).toBe('B');
    expect(parent?.rightId).toBe(node?.id);
    expect(scene.description).toContain('第一个空位');
  });

  it('指定父节点与位置插入，位置被占用时拒绝', () => {
    const base = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B' });
    const root = base.trees[0]!.nodes[0]!;
    const scene = mustApply(base, {
      type: 'tree:insert',
      value: 'C',
      parentId: root.id,
      side: 'right',
    });
    expect(scene.trees[0]!.nodes.find((node) => node.id === root.id)?.rightId).toBe(
      scene.trees[0]!.nodes[scene.trees[0]!.nodes.length - 1]?.id,
    );
    expectFailure(
      scene,
      { type: 'tree:insert', value: 'D', parentId: root.id, side: 'right' },
      '已有节点',
    );
    expectFailure(
      base,
      { type: 'tree:insert', value: 'D', parentId: 'nope', side: 'left' },
      '找不到',
    );
    expectFailure(base, { type: 'tree:insert', value: 'D', parentId: root.id }, '请同时选择');
  });

  it('空树插入会创建根节点', () => {
    const scene = mustApply(createEmptyScene(), { type: 'tree:insert', value: 'R' });
    expect(scene.trees[0]!.nodes).toHaveLength(1);
    expect(scene.trees[0]!.nodes[0]?.parentId).toBeNull();
  });

  it('只能删除叶子节点，并断开父子链接', () => {
    const base = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B, C' });
    const root = base.trees[0]!.nodes[0]!;
    expectFailure(base, { type: 'tree:delete', nodeId: root.id }, '只能先删除叶子节点');
    const leaf = base.trees[0]!.nodes[1]!;
    const scene = mustApply(base, { type: 'tree:delete', nodeId: leaf.id });
    expect(scene.trees[0]!.nodes).toHaveLength(2);
    expect(scene.trees[0]!.nodes.find((node) => node.id === root.id)?.leftId).toBeNull();
  });

  it('修改节点值', () => {
    const base = mustApply(createEmptyScene(), { type: 'tree:set', values: 'A, B' });
    const target = base.trees[0]!.nodes[1]!;
    const scene = mustApply(base, { type: 'tree:update', nodeId: target.id, value: 'Z' });
    expect(scene.trees[0]!.nodes.find((node) => node.id === target.id)?.value).toBe('Z');
  });

  it('层序输入非法时返回错误', () => {
    expectFailure(createEmptyScene(), { type: 'tree:set', values: '  ' }, '至少一个节点');
    // 第 4 个位置的父节点（第 2 个位置）是空的
    expectFailure(createEmptyScene(), { type: 'tree:set', values: 'A, null, null, D' }, '没有父节点');
  });
});

describe('图操作', () => {
  it('一次添加多个顶点：按顺序编号，逗号与空格都能分隔', () => {
    const scene = mustApply(createEmptyScene(), {
      type: 'graph:addNodes',
      values: 'A, B、C D',
    });
    expect(scene.graphs[0]!.nodes.map((node) => node.value)).toEqual(['A', 'B', 'C', 'D']);
    expect(new Set(scene.graphs[0]!.nodes.map((node) => node.id)).size).toBe(4);
    expect(scene.description).toContain('一次性添加 4 个顶点');
    expect(scene.highlight?.ids).toHaveLength(4);

    const one = mustApply(createEmptyScene(), { type: 'graph:addNodes', values: 'S' });
    expect(one.graphs[0]!.nodes).toHaveLength(1);
    expect(one.description).toContain('添加顶点');
  });

  it('批量添加超过上限或没有有效值时报错', () => {
    expectFailure(createEmptyScene(), { type: 'graph:addNodes', values: '  ' }, '至少一个顶点');

    let scene = createEmptyScene();
    for (let index = 0; index < 12; index += 1) {
      scene = mustApply(scene, { type: 'graph:addNode', value: `v${index}` });
    }
    expectFailure(scene, { type: 'graph:addNodes', values: 'x' }, '最多支持');
  });

  it('添加顶点与边', () => {
    const g1 = mustApply(createEmptyScene(), { type: 'graph:addNode', value: 'S' });
    const g2 = mustApply(g1, { type: 'graph:addNode', value: 'A' });
    const from = g1.graphs[0]!.nodes[0]!;
    const to = g2.graphs[0]!.nodes[1]!;
    const g3 = mustApply(g2, { type: 'graph:addEdge', from: from.id, to: to.id, directed: true });
    expect(g3.graphs[0]!.edges).toHaveLength(1);
    expect(g3.graphs[0]!.edges[0]?.directed).toBe(true);
    expect(g3.description).toContain('有向边');
  });

  it('拒绝自环、重复边与不存在的顶点', () => {
    const g1 = mustApply(createEmptyScene(), { type: 'graph:addNode', value: 'S' });
    const g2 = mustApply(g1, { type: 'graph:addNode', value: 'A' });
    const from = g1.graphs[0]!.nodes[0]!;
    const to = g2.graphs[0]!.nodes[1]!;
    const g3 = mustApply(g2, { type: 'graph:addEdge', from: from.id, to: to.id, directed: true });
    expectFailure(g3, { type: 'graph:addEdge', from: from.id, to: from.id, directed: true }, '同一个顶点');
    expectFailure(g3, { type: 'graph:addEdge', from: from.id, to: to.id, directed: true }, '已存在');
    expectFailure(g3, { type: 'graph:addEdge', from: from.id, to: 'g999', directed: true }, '请选择');
    // 无向边不区分方向
    const g4 = mustApply(g2, { type: 'graph:addEdge', from: from.id, to: to.id, directed: false });
    expectFailure(g4, { type: 'graph:addEdge', from: to.id, to: from.id, directed: false }, '已存在');
  });

  it('删除顶点会同时移除关联的边', () => {
    const g1 = mustApply(createEmptyScene(), { type: 'graph:addNode', value: 'S' });
    const g2 = mustApply(g1, { type: 'graph:addNode', value: 'A' });
    const g3 = mustApply(g2, {
      type: 'graph:addEdge',
      from: g1.graphs[0]!.nodes[0]!.id,
      to: g2.graphs[0]!.nodes[1]!.id,
      directed: false,
    });
    const g4 = mustApply(g3, { type: 'graph:removeNode', nodeId: g1.graphs[0]!.nodes[0]!.id });
    expect(g4.graphs[0]!.nodes).toHaveLength(1);
    expect(g4.graphs[0]!.edges).toHaveLength(0);
    expect(g4.description).toContain('关联的边');
  });

  it('删除边', () => {
    const g1 = mustApply(createEmptyScene(), { type: 'graph:addNode', value: 'S' });
    const g2 = mustApply(g1, { type: 'graph:addNode', value: 'A' });
    const g3 = mustApply(g2, {
      type: 'graph:addEdge',
      from: g1.graphs[0]!.nodes[0]!.id,
      to: g2.graphs[0]!.nodes[1]!.id,
      directed: true,
    });
    const g4 = mustApply(g3, { type: 'graph:removeEdge', edgeId: g3.graphs[0]!.edges[0]!.id });
    expect(g4.graphs[0]!.edges).toHaveLength(0);
    expectFailure(g4, { type: 'graph:removeEdge', edgeId: 'e999' }, '找不到');
  });
});

describe('操作元素 id 的稳定性', () => {
  it('同一帧内多次插入不会复用 id', () => {
    let scene = mustApply(createEmptyScene(), { type: 'array:set', values: '1' });
    scene = mustApply(scene, { type: 'array:insert', index: 1, value: '2' });
    scene = mustApply(scene, { type: 'array:insert', index: 2, value: '3' });
    const ids = scene.arrays[0]!.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('不同结构之间的 id 互不冲突', () => {
    let scene = mustApply(createEmptyScene(), { type: 'array:set', values: '1' });
    scene = mustApply(scene, { type: 'stack:push', value: '1' });
    scene = mustApply(scene, { type: 'queue:enqueue', value: '1' });
    scene = mustApply(scene, { type: 'tree:set', values: '1' });
    scene = mustApply(scene, { type: 'graph:addNode', value: '1' });
    scene = mustApply(scene, { type: 'call:call', fn: 'f', args: [] });
    const ids = [
      ...scene.arrays[0]!.items.map((item) => item.id),
      ...scene.stacks[0]!.items.map((item) => item.id),
      ...scene.queues[0]!.items.map((item) => item.id),
      ...scene.trees[0]!.nodes.map((node) => node.id),
      ...scene.graphs[0]!.nodes.map((node) => node.id),
      ...scene.callStack.map((frame) => frame.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});
