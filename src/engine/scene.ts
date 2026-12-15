import type {
  ArrayInstance,
  GraphInstance,
  InstanceKind,
  MatrixInstance,
  QueueInstance,
  Scene,
  StackInstance,
  TreeInstance,
} from './types';

export const INITIAL_DESCRIPTION =
  '初始状态：每种结构各有一个空实例。在上方选择要操作的数据结构，然后在操作面板下达第一条指令。';

export const DEFAULT_ARRAY_CAPACITY = 8;
export const DEFAULT_QUEUE_CAPACITY = 6;

/** 每种结构最多可以创建多少个实例。 */
export const MAX_INSTANCES_PER_KIND = 8;
export const MAX_INSTANCE_NAME_LENGTH = 24;

export const INSTANCE_KIND_LABELS: Record<InstanceKind, string> = {
  array: '数组',
  matrix: '二维数组',
  stack: '栈',
  queue: '队列',
  tree: '树',
  graph: '图',
};

export const INSTANCE_KINDS: readonly InstanceKind[] = [
  'array',
  'matrix',
  'stack',
  'queue',
  'tree',
  'graph',
];

/** 初始场景里每种结构默认实例的 id（示例与测试依赖它们保持稳定）。 */
export const DEFAULT_INSTANCE_IDS: Record<InstanceKind, string> = {
  array: 'n1',
  matrix: 'n2',
  stack: 'n3',
  queue: 'n4',
  tree: 'n5',
  graph: 'n6',
};

export function createArrayInstance(id: string, name: string): ArrayInstance {
  return { id, name, items: [], capacity: DEFAULT_ARRAY_CAPACITY };
}

export function createMatrixInstance(id: string, name: string): MatrixInstance {
  return { id, name, rows: 0, cols: 0, cells: [] };
}

export function createStackInstance(id: string, name: string): StackInstance {
  return { id, name, items: [] };
}

export function createQueueInstance(id: string, name: string): QueueInstance {
  return { id, name, items: [], kind: 'simple', capacity: DEFAULT_QUEUE_CAPACITY, head: 0 };
}

export function createTreeInstance(id: string, name: string): TreeInstance {
  return { id, name, nodes: [] };
}

export function createGraphInstance(id: string, name: string): GraphInstance {
  return { id, name, nodes: [], edges: [] };
}

/** 新建一个指定类型的空实例。 */
export function createInstance(kind: InstanceKind, id: string, name: string) {
  switch (kind) {
    case 'array':
      return createArrayInstance(id, name);
    case 'matrix':
      return createMatrixInstance(id, name);
    case 'stack':
      return createStackInstance(id, name);
    case 'queue':
      return createQueueInstance(id, name);
    case 'tree':
      return createTreeInstance(id, name);
    case 'graph':
      return createGraphInstance(id, name);
  }
}

/** 某个类型的全部实例（按创建顺序）。 */
export function instancesOf(
  scene: Scene,
  kind: InstanceKind,
): readonly { readonly id: string; readonly name: string }[] {
  switch (kind) {
    case 'array':
      return scene.arrays;
    case 'matrix':
      return scene.matrices;
    case 'stack':
      return scene.stacks;
    case 'queue':
      return scene.queues;
    case 'tree':
      return scene.trees;
    case 'graph':
      return scene.graphs;
  }
}

/** 默认实例名：数组 1、数组 2……序号取「当前最大序号 + 1」，保证不会和现有实例重名。 */
export function nextInstanceName(scene: Scene, kind: InstanceKind): string {
  const label = INSTANCE_KIND_LABELS[kind];
  const pattern = new RegExp(`^${label}\\s*(\\d+)$`, 'u');
  let max = 0;
  for (const instance of instancesOf(scene, kind)) {
    const match = pattern.exec(instance.name.trim());
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return `${label} ${max + 1}`;
}

export function createEmptyScene(): Scene {
  const instanceSeq = INSTANCE_KINDS.length + 1;
  const id = DEFAULT_INSTANCE_IDS;
  return {
    seq: 1,
    instanceSeq,
    arrays: [createArrayInstance(id.array, `${INSTANCE_KIND_LABELS.array} 1`)],
    matrices: [createMatrixInstance(id.matrix, `${INSTANCE_KIND_LABELS.matrix} 1`)],
    stacks: [createStackInstance(id.stack, `${INSTANCE_KIND_LABELS.stack} 1`)],
    queues: [createQueueInstance(id.queue, `${INSTANCE_KIND_LABELS.queue} 1`)],
    trees: [createTreeInstance(id.tree, `${INSTANCE_KIND_LABELS.tree} 1`)],
    graphs: [createGraphInstance(id.graph, `${INSTANCE_KIND_LABELS.graph} 1`)],
    callStack: [],
    heap: {},
    recursionPlan: null,
    callCount: 0,
    returnLog: [],
    highlight: null,
    operation: null,
    description: INITIAL_DESCRIPTION,
    callReturn: null,
  };
}
