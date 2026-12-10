import { formatCall, frameLabel, QUEUE_KIND_LABELS, quote } from './format';
import { queueSlotItems } from './queue';
import type { CallFrame, GraphEdge, GraphNode, Scene, TreeNode, ValueItem } from './types';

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

export interface SceneDiff {
  readonly array: ListDiff;
  readonly matrix: ListDiff;
  readonly stack: ListDiff;
  readonly queue: ListDiff;
  readonly calls: CallDiff;
  readonly tree: TreeDiff;
  readonly graph: GraphDiff;
  readonly arrayCapacityChanged: boolean;
  readonly matrixConfigChanged: boolean;
  readonly queueConfigChanged: boolean;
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
  const nextIds = new Set(next.filter((item): item is ValueItem => Boolean(item)).map((item) => item.id));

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
    const beforeSteps = JSON.stringify([before.steps ?? null, before.cursor ?? null, before.ended ?? null]);
    const nextSteps = JSON.stringify([frame.steps ?? null, frame.cursor ?? null, frame.ended ?? null]);
    if (beforeSteps !== nextSteps) updated.push(frame.id);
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

function collectValueSummary(label: string, diff: ListDiff, summary: string[]): boolean {
  let changed = false;
  if (diff.added.length > 0) {
    summary.push(`${label}新增 ${diff.added.length} 个元素`);
    changed = true;
  }
  if (diff.removed.length > 0) {
    summary.push(`${label}移除 ${diff.removed.length} 个元素`);
    changed = true;
  }
  if (diff.moved.length > 0) {
    summary.push(`${label}移动 ${diff.moved.length} 个元素`);
    changed = true;
  }
  if (diff.changed.length > 0) {
    summary.push(`${label}修改 ${diff.changed.length} 个元素`);
    changed = true;
  }
  return changed;
}

export function diffScene(previous: Scene, next: Scene): SceneDiff {
  const array = diffList(previous.array, next.array);
  const matrix = diffList(previous.matrix, next.matrix);
  const stack = diffList(previous.stack, next.stack);
  const queue = diffList(queueSlotItems(previous), queueSlotItems(next));
  const calls = diffCalls(previous.callStack, next.callStack);
  const tree = diffTree(previous.tree, next.tree);
  const graph = diffGraph(
    previous.graphNodes,
    next.graphNodes,
    previous.graphEdges,
    next.graphEdges,
  );
  const arrayCapacityChanged = previous.arrayCapacity !== next.arrayCapacity;
  const matrixConfigChanged =
    previous.matrixRows !== next.matrixRows || previous.matrixCols !== next.matrixCols;
  const queueConfigChanged =
    previous.queueKind !== next.queueKind || previous.queueCapacity !== next.queueCapacity;

  const summary: string[] = [];
  let hasChanges = false;

  if (collectValueSummary('数组', array, summary)) hasChanges = true;
  if (arrayCapacityChanged) {
    summary.push(`数组容量调整为 ${next.arrayCapacity}`);
    hasChanges = true;
  }
  if (matrixConfigChanged) {
    summary.push(`二维数组变为 ${next.matrixRows} 行 × ${next.matrixCols} 列`);
    hasChanges = true;
  }
  if (matrix.added.length > 0) {
    summary.push(`二维数组新增 ${matrix.added.length} 格`);
    hasChanges = true;
  }
  if (matrix.removed.length > 0) {
    summary.push(`二维数组移除 ${matrix.removed.length} 格`);
    hasChanges = true;
  }
  if (matrix.changed.length > 0) {
    summary.push(`二维数组修改 ${matrix.changed.length} 个单元格`);
    hasChanges = true;
  }
  if (collectValueSummary('栈', stack, summary)) hasChanges = true;
  if (collectValueSummary('队列', queue, summary)) hasChanges = true;
  if (queueConfigChanged) {
    summary.push(`队列切换为${QUEUE_KIND_LABELS[next.queueKind]}`);
    hasChanges = true;
  }
  if (tree.added.length > 0) {
    summary.push(`树新增 ${tree.added.length} 个节点`);
    hasChanges = true;
  }
  if (tree.removed.length > 0) {
    summary.push(`树移除 ${tree.removed.length} 个节点`);
    hasChanges = true;
  }
  if (tree.changed.length > 0) {
    summary.push(`树修改 ${tree.changed.length} 个节点`);
    hasChanges = true;
  }
  if (graph.nodesAdded.length > 0) {
    summary.push(`图新增 ${graph.nodesAdded.length} 个顶点`);
    hasChanges = true;
  }
  if (graph.nodesRemoved.length > 0) {
    summary.push(`图移除 ${graph.nodesRemoved.length} 个顶点`);
    hasChanges = true;
  }
  if (graph.edgesAdded.length > 0) {
    summary.push(`图新增 ${graph.edgesAdded.length} 条边`);
    hasChanges = true;
  }
  if (graph.edgesRemoved.length > 0) {
    summary.push(`图移除 ${graph.edgesRemoved.length} 条边`);
    hasChanges = true;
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

  return {
    array,
    matrix,
    stack,
    queue,
    calls,
    tree,
    graph,
    arrayCapacityChanged,
    matrixConfigChanged,
    queueConfigChanged,
    hasChanges,
    summary,
  };
}

/** 供界面提示使用：提炼本步最关键的变化。 */
export function highlightSummary(scene: Scene): string | null {
  if (!scene.highlight || scene.highlight.ids.length === 0) return null;
  const values = new Map<string, string>();
  for (const item of [...scene.array, ...scene.stack, ...scene.queue]) {
    values.set(item.id, item.value);
  }
  for (const node of scene.tree) values.set(node.id, node.value);
  for (const node of scene.graphNodes) values.set(node.id, node.value);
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
