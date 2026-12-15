import { formatCall, frameLabel, quote } from './format';
import { queueSlotItems } from './queue';
import { INSTANCE_KINDS } from './scene';
import type {
  CallFrame,
  GraphEdge,
  GraphNode,
  InstanceKind,
  Scene,
  TreeNode,
  ValueItem,
} from './types';

export interface ListDiff {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly moved: readonly string[];
  readonly changed: readonly string[];
  readonly movedDetails: readonly { readonly id: string; readonly from: number; readonly to: number }[];
}

export interface CallDiff {
  readonly pushed: readonly string[];
  readonly popped: readonly string[];
  /** 帧仍在栈中，但它的执行步骤状态发生了变化。 */
  readonly updated: readonly string[];
}

export interface TreeDiff {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly changed: readonly string[];
}

export interface GraphDiff {
  readonly nodesAdded: readonly string[];
  readonly nodesRemoved: readonly string[];
  readonly nodesChanged: readonly string[];
  readonly edgesAdded: readonly string[];
  readonly edgesRemoved: readonly string[];
}

const EMPTY_LIST: ListDiff = {
  added: [],
  removed: [],
  moved: [],
  changed: [],
  movedDetails: [],
};

const EMPTY_TREE: TreeDiff = { added: [], removed: [], changed: [] };

const EMPTY_GRAPH: GraphDiff = {
  nodesAdded: [],
  nodesRemoved: [],
  nodesChanged: [],
  edgesAdded: [],
  edgesRemoved: [],
};

/** 单个实例在前后两帧之间的差异。 */
export interface InstanceDiff {
  readonly kind: InstanceKind;
  readonly id: string;
  readonly name: string;
  /** 实例是本步新建的。 */
  readonly created: boolean;
  /** 实例是本步删除的。 */
  readonly deleted: boolean;
  readonly renamed: boolean;
  /** 数组 / 二维数组 / 栈 / 队列的元素差异。 */
  readonly list: ListDiff;
  readonly tree: TreeDiff;
  readonly graph: GraphDiff;
  /** 容量、行列数、队列类型这类配置变化。 */
  readonly configChanged: boolean;
  readonly hasChanges: boolean;
}

export interface SceneDiff {
  /** 按实例 id 索引的差异；只包含前后两帧出现过的实例。 */
  readonly instances: ReadonlyMap<string, InstanceDiff>;
  readonly calls: CallDiff;
  readonly hasChanges: boolean;
  /** 面向用户的中文变化摘要。 */
  readonly summary: readonly string[];
}

function diffList(
  previous: readonly (ValueItem | undefined)[],
  next: readonly (ValueItem | undefined)[],
): ListDiff {
  const previousIndex = new Map<string, number>();
  const previousById = new Map<string, ValueItem>();
  for (let index = 0; index < previous.length; index += 1) {
    const item = previous[index];
    if (!item) continue;
    previousIndex.set(item.id, index);
    previousById.set(item.id, item);
  }
  const nextIds = new Set(
    next.filter((item): item is ValueItem => Boolean(item)).map((item) => item.id),
  );

  const added: string[] = [];
  const moved: string[] = [];
  const movedDetails: { id: string; from: number; to: number }[] = [];
  const changed: string[] = [];

  for (let index = 0; index < next.length; index += 1) {
    const item = next[index];
    if (!item) continue;
    const oldIndex = previousIndex.get(item.id);
    if (oldIndex === undefined) {
      added.push(item.id);
      continue;
    }
    if (oldIndex !== index) {
      moved.push(item.id);
      movedDetails.push({ id: item.id, from: oldIndex, to: index });
    }
    const oldItem = previousById.get(item.id);
    if (oldItem && oldItem.value !== item.value) {
      changed.push(item.id);
    }
  }

  const removed: string[] = [];
  for (const item of previous) {
    if (item && !nextIds.has(item.id)) removed.push(item.id);
  }

  return { added, removed, moved, changed, movedDetails };
}

function diffCalls(previous: readonly CallFrame[], next: readonly CallFrame[]): CallDiff {
  const previousIds = new Set(previous.map((frame) => frame.id));
  const nextIds = new Set(next.map((frame) => frame.id));
  const previousById = new Map(previous.map((frame) => [frame.id, frame]));
  const updated: string[] = [];
  for (const frame of next) {
    const before = previousById.get(frame.id);
    if (!before) continue;
    const beforeState = JSON.stringify([
      before.vars ?? null,
      before.exec ?? null,
      before.ended ?? null,
    ]);
    const nextState = JSON.stringify([frame.vars ?? null, frame.exec ?? null, frame.ended ?? null]);
    if (beforeState !== nextState) updated.push(frame.id);
  }
  return {
    pushed: next.filter((frame) => !previousIds.has(frame.id)).map((frame) => frame.id),
    popped: previous.filter((frame) => !nextIds.has(frame.id)).map((frame) => frame.id),
    updated,
  };
}

function diffTree(previous: readonly TreeNode[], next: readonly TreeNode[]): TreeDiff {
  const previousById = new Map(previous.map((node) => [node.id, node]));
  const nextIds = new Set(next.map((node) => node.id));
  const added: string[] = [];
  const changed: string[] = [];
  for (const node of next) {
    const before = previousById.get(node.id);
    if (!before) added.push(node.id);
    else if (before.value !== node.value) changed.push(node.id);
  }
  const removed = previous.filter((node) => !nextIds.has(node.id)).map((node) => node.id);
  return { added, removed, changed };
}

function diffGraph(
  previousNodes: readonly GraphNode[],
  nextNodes: readonly GraphNode[],
  previousEdges: readonly GraphEdge[],
  nextEdges: readonly GraphEdge[],
): GraphDiff {
  const previousNodesById = new Map(previousNodes.map((node) => [node.id, node]));
  const nextNodeIds = new Set(nextNodes.map((node) => node.id));
  const nodesAdded: string[] = [];
  const nodesChanged: string[] = [];
  for (const node of nextNodes) {
    const before = previousNodesById.get(node.id);
    if (!before) nodesAdded.push(node.id);
    else if (before.value !== node.value) nodesChanged.push(node.id);
  }
  const nodesRemoved = previousNodes
    .filter((node) => !nextNodeIds.has(node.id))
    .map((node) => node.id);

  const nextEdgeIds = new Set(nextEdges.map((edge) => edge.id));
  const previousEdgeIds = new Set(previousEdges.map((edge) => edge.id));
  return {
    nodesAdded,
    nodesRemoved,
    nodesChanged,
    edgesAdded: nextEdges.filter((edge) => !previousEdgeIds.has(edge.id)).map((edge) => edge.id),
    edgesRemoved: previousEdges.filter((edge) => !nextEdgeIds.has(edge.id)).map((edge) => edge.id),
  };
}

export function listChanged(diff: ListDiff): boolean {
  return (
    diff.added.length > 0 ||
    diff.removed.length > 0 ||
    diff.moved.length > 0 ||
    diff.changed.length > 0
  );
}

function treeChanged(diff: TreeDiff): boolean {
  return diff.added.length > 0 || diff.removed.length > 0 || diff.changed.length > 0;
}

function graphChanged(diff: GraphDiff): boolean {
  return (
    diff.nodesAdded.length > 0 ||
    diff.nodesRemoved.length > 0 ||
    diff.nodesChanged.length > 0 ||
    diff.edgesAdded.length > 0 ||
    diff.edgesRemoved.length > 0
  );
}

/** 某个类型在某一帧里的实例 id 集合。 */
function idsOf(scene: Scene, kind: InstanceKind): string[] {
  switch (kind) {
    case 'array':
      return scene.arrays.map((item) => item.id);
    case 'matrix':
      return scene.matrices.map((item) => item.id);
    case 'stack':
      return scene.stacks.map((item) => item.id);
    case 'queue':
      return scene.queues.map((item) => item.id);
    case 'tree':
      return scene.trees.map((item) => item.id);
    case 'graph':
      return scene.graphs.map((item) => item.id);
  }
}

/** 计算单个实例的差异；kind 决定要比哪些字段。 */
function diffInstance(
  kind: InstanceKind,
  id: string,
  previous: Scene,
  next: Scene,
): InstanceDiff {
  let list: ListDiff = EMPTY_LIST;
  let tree: TreeDiff = EMPTY_TREE;
  let graph: GraphDiff = EMPTY_GRAPH;
  let configChanged = false;
  let created = false;
  let deleted = false;
  let renamed = false;
  let name = '';

  switch (kind) {
    case 'array': {
      const before = previous.arrays.find((item) => item.id === id);
      const after = next.arrays.find((item) => item.id === id);
      created = !before && Boolean(after);
      deleted = Boolean(before) && !after;
      name = (after ?? before)?.name ?? '';
      renamed = Boolean(before && after && before.name !== after.name);
      list = diffList(before?.items ?? [], after?.items ?? []);
      configChanged = Boolean(before && after && before.capacity !== after.capacity);
      break;
    }
    case 'matrix': {
      const before = previous.matrices.find((item) => item.id === id);
      const after = next.matrices.find((item) => item.id === id);
      created = !before && Boolean(after);
      deleted = Boolean(before) && !after;
      name = (after ?? before)?.name ?? '';
      renamed = Boolean(before && after && before.name !== after.name);
      list = diffList(before?.cells ?? [], after?.cells ?? []);
      configChanged = Boolean(
        before && after && (before.rows !== after.rows || before.cols !== after.cols),
      );
      break;
    }
    case 'stack': {
      const before = previous.stacks.find((item) => item.id === id);
      const after = next.stacks.find((item) => item.id === id);
      created = !before && Boolean(after);
      deleted = Boolean(before) && !after;
      name = (after ?? before)?.name ?? '';
      renamed = Boolean(before && after && before.name !== after.name);
      list = diffList(before?.items ?? [], after?.items ?? []);
      break;
    }
    case 'queue': {
      const before = previous.queues.find((item) => item.id === id);
      const after = next.queues.find((item) => item.id === id);
      created = !before && Boolean(after);
      deleted = Boolean(before) && !after;
      name = (after ?? before)?.name ?? '';
      renamed = Boolean(before && after && before.name !== after.name);
      list = diffList(before ? queueSlotItems(before) : [], after ? queueSlotItems(after) : []);
      configChanged = Boolean(
        before && after && (before.kind !== after.kind || before.capacity !== after.capacity),
      );
      break;
    }
    case 'tree': {
      const before = previous.trees.find((item) => item.id === id);
      const after = next.trees.find((item) => item.id === id);
      created = !before && Boolean(after);
      deleted = Boolean(before) && !after;
      name = (after ?? before)?.name ?? '';
      renamed = Boolean(before && after && before.name !== after.name);
      tree = diffTree(before?.nodes ?? [], after?.nodes ?? []);
      break;
    }
    case 'graph': {
      const before = previous.graphs.find((item) => item.id === id);
      const after = next.graphs.find((item) => item.id === id);
      created = !before && Boolean(after);
      deleted = Boolean(before) && !after;
      name = (after ?? before)?.name ?? '';
      renamed = Boolean(before && after && before.name !== after.name);
      graph = diffGraph(
        before?.nodes ?? [],
        after?.nodes ?? [],
        before?.edges ?? [],
        after?.edges ?? [],
      );
      break;
    }
  }

  const hasChanges =
    created ||
    deleted ||
    renamed ||
    configChanged ||
    listChanged(list) ||
    treeChanged(tree) ||
    graphChanged(graph);

  return {
    kind,
    id,
    name,
    created,
    deleted,
    renamed,
    list,
    tree,
    graph,
    configChanged,
    hasChanges,
  };
}

function instanceLabel(name: string): string {
  return name ? `「${name}」` : '';
}

export function diffScene(previous: Scene, next: Scene): SceneDiff {
  const instances = new Map<string, InstanceDiff>();
  for (const kind of INSTANCE_KINDS) {
    const ids = new Set<string>([...idsOf(previous, kind), ...idsOf(next, kind)]);
    for (const id of ids) {
      instances.set(id, diffInstance(kind, id, previous, next));
    }
  }

  const calls = diffCalls(previous.callStack, next.callStack);

  const summary: string[] = [];
  let hasChanges = false;

  for (const diff of instances.values()) {
    if (!diff.hasChanges) continue;
    hasChanges = true;
    const label = instanceLabel(diff.name);
    if (diff.created) {
      summary.push(`新建实例${label}`);
      continue;
    }
    if (diff.deleted) {
      summary.push(`删除实例${label}`);
      continue;
    }
    if (diff.renamed) summary.push(`实例${label}已重命名`);
    if (diff.configChanged) summary.push(`${label}配置发生变化`);
    if (diff.kind === 'tree') {
      if (diff.tree.added.length > 0) {
        summary.push(`${label}树新增 ${diff.tree.added.length} 个节点`);
      }
      if (diff.tree.removed.length > 0) {
        summary.push(`${label}树移除 ${diff.tree.removed.length} 个节点`);
      }
      if (diff.tree.changed.length > 0) {
        summary.push(`${label}树修改 ${diff.tree.changed.length} 个节点`);
      }
      continue;
    }
    if (diff.kind === 'graph') {
      if (diff.graph.nodesAdded.length > 0) {
        summary.push(`${label}图新增 ${diff.graph.nodesAdded.length} 个顶点`);
      }
      if (diff.graph.nodesRemoved.length > 0) {
        summary.push(`${label}图移除 ${diff.graph.nodesRemoved.length} 个顶点`);
      }
      if (diff.graph.edgesAdded.length > 0) {
        summary.push(`${label}图新增 ${diff.graph.edgesAdded.length} 条边`);
      }
      if (diff.graph.edgesRemoved.length > 0) {
        summary.push(`${label}图移除 ${diff.graph.edgesRemoved.length} 条边`);
      }
      continue;
    }
    if (diff.list.added.length > 0) summary.push(`${label}新增 ${diff.list.added.length} 个元素`);
    if (diff.list.removed.length > 0) summary.push(`${label}移除 ${diff.list.removed.length} 个元素`);
    if (diff.list.moved.length > 0) summary.push(`${label}移动 ${diff.list.moved.length} 个元素`);
    if (diff.list.changed.length > 0) summary.push(`${label}修改 ${diff.list.changed.length} 个元素`);
  }

  const nextCalls = new Map(next.callStack.map((frame) => [frame.id, frame]));
  const previousCalls = new Map(previous.callStack.map((frame) => [frame.id, frame]));
  const pushedFrames = calls.pushed
    .map((id) => nextCalls.get(id))
    .filter((frame): frame is CallFrame => frame !== undefined);
  const poppedFrames = calls.popped
    .map((id) => previousCalls.get(id))
    .filter((frame): frame is CallFrame => frame !== undefined);

  if (pushedFrames.length > 0) {
    summary.push(`调用栈压入 ${pushedFrames.map((frame) => frameLabel(frame)).join('、')}`);
    hasChanges = true;
  }
  if (poppedFrames.length > 0) {
    summary.push(`调用栈弹出 ${poppedFrames.map((frame) => frameLabel(frame)).join('、')}`);
    hasChanges = true;
  }
  if (calls.updated.length > 0) {
    summary.push(`更新 ${calls.updated.length} 个调用帧的执行步骤`);
    hasChanges = true;
  }

  if (!hasChanges) {
    summary.push('本步骤未改变数据结构');
  }

  return { instances, calls, hasChanges, summary };
}

/** 某个实例在本步的差异。 */
export function instanceDiffOf(diff: SceneDiff, id: string): InstanceDiff | undefined {
  return diff.instances.get(id);
}

/** 供界面提示使用：提炼本步最关键的变化。 */
export function highlightSummary(scene: Scene): string | null {
  if (!scene.highlight || scene.highlight.ids.length === 0) return null;
  const values = new Map<string, string>();
  for (const instance of scene.arrays) {
    for (const item of instance.items) values.set(item.id, item.value);
  }
  for (const instance of scene.stacks) {
    for (const item of instance.items) values.set(item.id, item.value);
  }
  for (const instance of scene.queues) {
    for (const item of instance.items) values.set(item.id, item.value);
  }
  for (const instance of scene.matrices) {
    for (const cell of instance.cells) values.set(cell.id, cell.value);
  }
  for (const instance of scene.trees) {
    for (const node of instance.nodes) values.set(node.id, node.value);
  }
  for (const instance of scene.graphs) {
    for (const node of instance.nodes) values.set(node.id, node.value);
  }
  for (const frame of scene.callStack) {
    values.set(frame.id, formatCall(frame));
  }
  const names = scene.highlight.ids
    .map((id) => values.get(id))
    .filter((value): value is string => value !== undefined)
    .map((value) => quote(value));
  if (names.length === 0) return scene.highlight.note ?? null;
  return scene.highlight.note ?? `高亮：${names.join('、')}`;
}
