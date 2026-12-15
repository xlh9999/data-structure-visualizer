import { describe, expect, it } from 'vitest';
import { planAnimation } from '../animation';
import { diffScene } from '../diff';
import {
  createEmptyScene,
  DEFAULT_INSTANCE_IDS,
  INSTANCE_KINDS,
  MAX_INSTANCES_PER_KIND,
  nextInstanceName,
} from '../scene';
import type { Scene } from '../types';
import { expectFailure, mustApply } from './helpers';

const ARRAY = DEFAULT_INSTANCE_IDS.array;

function arrayById(scene: Scene, id: string) {
  const found = scene.arrays.find((item) => item.id === id);
  if (!found) throw new Error(`找不到数组实例 ${id}`);
  return found;
}

describe('初始场景', () => {
  it('每种结构各有一个空实例，id 与名字稳定', () => {
    const scene = createEmptyScene();
    expect(scene.arrays).toHaveLength(1);
    expect(scene.matrices).toHaveLength(1);
    expect(scene.stacks).toHaveLength(1);
    expect(scene.queues).toHaveLength(1);
    expect(scene.trees).toHaveLength(1);
    expect(scene.graphs).toHaveLength(1);
    expect(scene.arrays[0]?.id).toBe('n1');
    expect(scene.arrays[0]?.name).toBe('数组 1');
    expect(scene.graphs[0]?.id).toBe('n6');
    expect(scene.instanceSeq).toBe(INSTANCE_KINDS.length + 1);
  });
});

describe('新建实例', () => {
  it('自动命名按最大序号递增，并且是空实例', () => {
    const first = createEmptyScene();
    const second = mustApply(first, { type: 'instance:add', kind: 'array' });
    expect(second.arrays).toHaveLength(2);
    expect(second.arrays[1]?.name).toBe('数组 2');
    expect(second.arrays[1]?.items).toEqual([]);
    expect(second.arrays[1]?.id).not.toBe(ARRAY);
    expect(second.operation?.type).toBe('instance:add');
    expect(second.operation?.target).toBe(second.arrays[1]?.id);

    const third = mustApply(second, { type: 'instance:add', kind: 'array' });
    expect(third.arrays[2]?.name).toBe('数组 3');
  });

  it('可以指定名字；重名、超长名字都会被拒绝', () => {
    const named = mustApply(createEmptyScene(), { type: 'instance:add', kind: 'queue', name: '打印队列' });
    expect(named.queues[1]?.name).toBe('打印队列');
    expectFailure(
      named,
      { type: 'instance:add', kind: 'queue', name: '打印队列' },
      '已经有同名',
    );
    expectFailure(
      createEmptyScene(),
      { type: 'instance:add', kind: 'array', name: 'x'.repeat(40) },
      '实例名最多',
    );
  });

  it('每种结构最多创建固定数量的实例', () => {
    let scene = createEmptyScene();
    for (let index = 0; index < MAX_INSTANCES_PER_KIND - 1; index += 1) {
      scene = mustApply(scene, { type: 'instance:add', kind: 'stack' });
    }
    expect(scene.stacks).toHaveLength(MAX_INSTANCES_PER_KIND);
    expectFailure(scene, { type: 'instance:add', kind: 'stack' }, '最多创建');
  });

  it('不同结构互不影响', () => {
    const scene = mustApply(createEmptyScene(), { type: 'instance:add', kind: 'matrix' });
    expect(scene.matrices).toHaveLength(2);
    expect(scene.arrays).toHaveLength(1);
    expect(scene.stacks).toHaveLength(1);
  });
});

describe('删除与重命名实例', () => {
  it('删除只影响指定实例，至少保留一个', () => {
    const two = mustApply(createEmptyScene(), { type: 'instance:add', kind: 'array' });
    const secondId = two.arrays[1]!.id;
    expectFailure(createEmptyScene(), { type: 'instance:remove', kind: 'array', id: ARRAY }, '至少保留');
    expectFailure(two, { type: 'instance:remove', kind: 'array', id: 'n999' }, '找不到');

    const removed = mustApply(two, { type: 'instance:remove', kind: 'array', id: secondId });
    expect(removed.arrays).toHaveLength(1);
    expect(removed.arrays[0]?.id).toBe(ARRAY);
  });

  it('删除后新建实例按现有最大序号重新编号', () => {
    let scene = mustApply(createEmptyScene(), { type: 'instance:add', kind: 'array' });
    const removedId = scene.arrays[1]!.id;
    scene = mustApply(scene, { type: 'instance:remove', kind: 'array', id: removedId });
    // 只剩「数组 1」，新实例从「数组 2」重新编号；实例 id 不会复用
    expect(nextInstanceName(scene, 'array')).toBe('数组 2');
    const again = mustApply(scene, { type: 'instance:add', kind: 'array' });
    expect(again.arrays[1]?.name).toBe('数组 2');
    expect(again.arrays[1]?.id).not.toBe(removedId);
  });

  it('重命名：不能为空、不能重名、必须有变化', () => {
    const two = mustApply(createEmptyScene(), { type: 'instance:add', kind: 'array' });
    const secondId = two.arrays[1]!.id;

    const renamed = mustApply(two, {
      type: 'instance:rename',
      kind: 'array',
      id: secondId,
      name: '结果数组',
    });
    expect(renamed.arrays[1]?.name).toBe('结果数组');
    expect(renamed.arrays[0]?.name).toBe('数组 1');

    expectFailure(
      renamed,
      { type: 'instance:rename', kind: 'array', id: secondId, name: '  ' },
      '不能为空',
    );
    expectFailure(
      renamed,
      { type: 'instance:rename', kind: 'array', id: secondId, name: '数组 1' },
      '已经有同名',
    );
    expectFailure(
      renamed,
      { type: 'instance:rename', kind: 'array', id: secondId, name: '结果数组' },
      '没有变化',
    );
  });
});

describe('操作只作用于目标实例', () => {
  it('两个数组互不干扰', () => {
    const base = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const two = mustApply(base, { type: 'instance:add', kind: 'array' });
    const secondId = two.arrays[1]!.id;
    const filled = mustApply(two, {
      type: 'array:set',
      target: secondId,
      values: '9, 8, 7',
      capacity: 5,
    });

    expect(arrayById(filled, ARRAY).items.map((item) => item.value)).toEqual(['1', '2']);
    expect(arrayById(filled, secondId).items.map((item) => item.value)).toEqual(['9', '8', '7']);
    expect(arrayById(filled, secondId).capacity).toBe(5);
    expect(filled.highlight).toBeNull();
    expect(filled.description).toContain('数组 2');

    const appended = mustApply(filled, { type: 'array:append', target: secondId, value: '6' });
    expect(arrayById(appended, secondId).items).toHaveLength(4);
    expect(arrayById(appended, ARRAY).items).toHaveLength(2);
    expect(appended.highlight?.instanceId).toBe(secondId);
  });

  it('两个队列可以有不同的类型', () => {
    const two = mustApply(createEmptyScene(), { type: 'instance:add', kind: 'queue' });
    const secondId = two.queues[1]!.id;
    const ring = mustApply(two, {
      type: 'queue:configure',
      target: secondId,
      kind: 'circular',
      capacity: 3,
    });
    expect(ring.queues[0]?.kind).toBe('simple');
    expect(ring.queues[1]?.kind).toBe('circular');
    expect(ring.queues[1]?.capacity).toBe(3);
  });

  it('两个二维数组、两个栈、两个树、两个图都能分别操作', () => {
    let scene = createEmptyScene();
    scene = mustApply(scene, { type: 'instance:add', kind: 'matrix' });
    scene = mustApply(scene, { type: 'instance:add', kind: 'stack' });
    scene = mustApply(scene, { type: 'instance:add', kind: 'tree' });
    scene = mustApply(scene, { type: 'instance:add', kind: 'graph' });

    const matrixId = scene.matrices[1]!.id;
    const stackId = scene.stacks[1]!.id;
    const treeId = scene.trees[1]!.id;
    const graphId = scene.graphs[1]!.id;

    scene = mustApply(scene, {
      type: 'matrix:set',
      target: matrixId,
      rows: 2,
      cols: 2,
      values: '1 2 3 4',
    });
    scene = mustApply(scene, { type: 'stack:push', target: stackId, value: 'X' });
    scene = mustApply(scene, { type: 'tree:set', target: treeId, values: 'A, B' });
    scene = mustApply(scene, { type: 'graph:addNode', target: graphId, value: 'S' });

    expect(scene.matrices[0]?.cells).toEqual([]);
    expect(scene.matrices[1]?.cells).toHaveLength(4);
    expect(scene.stacks[0]?.items).toEqual([]);
    expect(scene.stacks[1]?.items.map((item) => item.value)).toEqual(['X']);
    expect(scene.trees[0]?.nodes).toEqual([]);
    expect(scene.trees[1]?.nodes).toHaveLength(2);
    expect(scene.graphs[0]?.nodes).toEqual([]);
    expect(scene.graphs[1]?.nodes.map((node) => node.value)).toEqual(['S']);
  });

  it('目标实例不存在时给出中文提示', () => {
    expectFailure(
      createEmptyScene(),
      { type: 'array:append', target: 'n999', value: '1' },
      '找不到指定的数组实例',
    );
    expectFailure(
      createEmptyScene(),
      { type: 'queue:dequeue', target: 'n999' },
      '找不到指定的队列实例',
    );
  });
});

describe('多实例下的差异与动画', () => {
  it('差异只落在被操作的实例上', () => {
    const base = mustApply(createEmptyScene(), { type: 'array:set', values: '1, 2' });
    const two = mustApply(base, { type: 'instance:add', kind: 'array' });
    const secondId = two.arrays[1]!.id;
    const filled = mustApply(two, { type: 'array:set', target: secondId, values: '9' });

    const diff = diffScene(two, filled);
    expect(diff.instances.get(secondId)?.list.added).toHaveLength(1);
    expect(diff.instances.get(ARRAY)?.hasChanges).toBe(false);
    expect(diff.hasChanges).toBe(true);
  });

  it('动画计划指向被操作的实例', () => {
    const two = mustApply(createEmptyScene(), { type: 'instance:add', kind: 'stack' });
    const secondId = two.stacks[1]!.id;
    const pushed = mustApply(two, { type: 'stack:push', target: secondId, value: 'A' });

    const plan = planAnimation(two, pushed, diffScene(two, pushed));
    expect(plan.structure).toBe('stack');
    expect(plan.instanceId).toBe(secondId);
    expect(plan.phases.map((phase) => phase.key)).toEqual(['ready', 'push']);

    // 新建 / 删除实例：没有元素动画，只给一句说明
    const created = planAnimation(createEmptyScene(), two, diffScene(createEmptyScene(), two));
    expect(created.instanceId).toBe(secondId);
    expect(created.phases.map((phase) => phase.key)).toEqual(['create']);
  });

  it('新建实例的差异标记为 created，删除标记为 deleted', () => {
    const two = mustApply(createEmptyScene(), { type: 'instance:add', kind: 'array' });
    const secondId = two.arrays[1]!.id;

    const createDiff = diffScene(createEmptyScene(), two);
    expect(createDiff.instances.get(secondId)?.created).toBe(true);
    expect(createDiff.summary.join('；')).toContain('新建实例');

    const removed = mustApply(two, { type: 'instance:remove', kind: 'array', id: secondId });
    const removeDiff = diffScene(two, removed);
    expect(removeDiff.instances.get(secondId)?.deleted).toBe(true);
    expect(removeDiff.summary.join('；')).toContain('删除实例');
  });
});
