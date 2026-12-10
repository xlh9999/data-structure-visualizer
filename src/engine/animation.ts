import type { SceneDiff } from './diff';
import { diffScene } from './diff';
import { formatCall, frameLabel, quote, QUEUE_KIND_LABELS, structureOfOperation } from './format';
import type { StructureId } from './format';
import { queueSlotItems } from './queue';
import type { ListDiff } from './diff';
import type { CallFrame, Scene } from './types';

/**
 * 一个动画阶段：描述「这一刻」元素应该出现在哪里、哪些元素还没出现、哪些被抬出数组。
 * 面板按阶段覆盖最终状态，从而把一次操作拆成多步播放。
 */
export interface AnimPhase {
  readonly key: string;
  readonly label: string;
  /** 元素 id → 位置（数组下标 / 队列物理槽位）。缺省时使用最终位置。 */
  readonly slots?: ReadonlyMap<string, number>;
  /** 本阶段暂不可见的元素 id。 */
  readonly hidden?: readonly string[];
  /** 被抬出数组的元素 id，数组顺序即抬升的层数（1、2）。 */
  readonly lifted?: readonly string[];
  readonly focus?: readonly string[];
  /** 本阶段显示的文本覆盖（用于「修改」时先显示旧值）。 */
  readonly texts?: ReadonlyMap<string, string>;
  readonly duration?: number;
}

export interface AnimPlan {
  readonly structure: StructureId | null;
  readonly phases: readonly AnimPhase[];
}

export const EMPTY_PLAN: AnimPlan = { structure: null, phases: [] };

function indexMap(items: readonly { readonly id: string }[]): Map<string, number> {
  const map = new Map<string, number>();
  items.forEach((item, index) => map.set(item.id, index));
  return map;
}

function slotMap(scene: Scene): Map<string, number> {
  const map = new Map<string, number>();
  queueSlotItems(scene).forEach((item, index) => {
    if (item) map.set(item.id, index);
  });
  return map;
}

function withSlots(
  base: ReadonlyMap<string, number>,
  overrides: readonly { readonly id: string; readonly to: number }[],
): Map<string, number> {
  const map = new Map(base);
  for (const override of overrides) map.set(override.id, override.to);
  return map;
}

function valueLookup(scenes: readonly Scene[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const scene of scenes) {
    for (const item of [...scene.array, ...scene.stack, ...scene.queue]) {
      map.set(item.id, item.value);
    }
    for (const node of scene.tree) map.set(node.id, node.value);
    for (const node of scene.graphNodes) map.set(node.id, node.value);
    for (const frame of scene.callStack) map.set(frame.id, formatCall(frame));
  }
  return map;
}

function listChanged(diff: ListDiff): boolean {
  return (
    diff.added.length > 0 ||
    diff.removed.length > 0 ||
    diff.moved.length > 0 ||
    diff.changed.length > 0
  );
}

function detectStructure(diff: SceneDiff): StructureId | null {
  if (listChanged(diff.array) || diff.arrayCapacityChanged) return 'array';
  if (listChanged(diff.matrix) || diff.matrixConfigChanged) return 'matrix';
  if (listChanged(diff.stack)) return 'stack';
  if (listChanged(diff.queue) || diff.queueConfigChanged) return 'queue';
  if (diff.tree.added.length > 0 || diff.tree.removed.length > 0 || diff.tree.changed.length > 0) {
    return 'tree';
  }
  const graph = diff.graph;
  if (
    graph.nodesAdded.length > 0 ||
    graph.nodesRemoved.length > 0 ||
    graph.nodesChanged.length > 0 ||
    graph.edgesAdded.length > 0 ||
    graph.edgesRemoved.length > 0
  ) {
    return 'graph';
  }
  if (diff.calls.pushed.length > 0 || diff.calls.popped.length > 0 || diff.calls.updated.length > 0) {
    return 'recursion';
  }
  return null;
}

function planArray(
  previous: Scene,
  next: Scene,
  diff: SceneDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.array;
  const prevPos = indexMap(previous.array);
  const nextPos = indexMap(next.array);
  const name = (id: string) => quote(values.get(id) ?? '?');

  if (!listChanged(d)) {
    if (diff.arrayCapacityChanged) {
      return [
        {
          key: 'capacity',
          label: `把容量从 ${previous.arrayCapacity} 调整为 ${next.arrayCapacity}`,
        },
      ];
    }
    return [];
  }

  // 插入 / 末尾追加：先检查容量，再把插入点之后的元素整体右移一格，最后放入新元素
  if (d.added.length === 1 && d.removed.length === 0) {
    const newId = d.added[0]!;
    const at = nextPos.get(newId) ?? next.array.length - 1;
    const phases: AnimPhase[] = [
      {
        key: 'check',
        label: `检查容量：${previous.array.length} / ${next.arrayCapacity}，未满，可以插入`,
        slots: prevPos,
        hidden: [newId],
      },
    ];
    // 同时移动所有被挤开的元素：分多批会让先前移动的元素在下一阶段被还原，看起来来回跳。
    const moved = [...d.movedDetails];
    if (moved.length > 0) {
      const from = Math.min(...moved.map((item) => item.from));
      const to = Math.max(...moved.map((item) => item.from));
      phases.push({
        key: 'shift',
        label:
          from === to
            ? `把索引 ${to} 的元素 ${name(moved[0]!.id)} 右移到索引 ${at}`
            : `把索引 ${from} ~ ${to} 的 ${moved.length} 个元素整体右移一格，腾出索引 ${at}`,
        slots: withSlots(prevPos, moved),
        hidden: [newId],
        focus: moved.map((item) => item.id),
      });
    }
    phases.push({
      key: 'place',
      label: `把新元素 ${name(newId)} 放入索引 ${at}，数组长度变为 ${next.array.length}`,
      slots: nextPos,
      focus: [newId],
    });
    return phases;
  }

  // 删除：先取出元素，再把后面的元素整体左移一格
  if (d.removed.length === 1 && d.added.length === 0) {
    const removedId = d.removed[0]!;
    const at = prevPos.get(removedId) ?? 0;
    const phases: AnimPhase[] = [
      {
        key: 'take',
        label: `取出索引 ${at} 的元素 ${name(removedId)}`,
        slots: prevPos,
        lifted: [removedId],
        focus: [removedId],
      },
    ];
    const moved = [...d.movedDetails];
    if (moved.length > 0) {
      const from = Math.min(...moved.map((item) => item.from));
      const to = Math.max(...moved.map((item) => item.from));
      phases.push({
        key: 'shift',
        label:
          from === to
            ? `把索引 ${from} 的元素 ${name(moved[0]!.id)} 左移到索引 ${at}`
            : `把索引 ${from} ~ ${to} 的 ${moved.length} 个元素整体左移一格`,
        slots: withSlots(prevPos, moved),
        focus: moved.map((item) => item.id),
      });
    }
    phases.push({
      key: 'done',
      label: `数组长度变为 ${next.array.length} / 容量 ${next.arrayCapacity}`,
      slots: nextPos,
    });
    return phases;
  }

  // 交换：两个元素先抬出数组，再移动到对方位置，最后放回
  if (d.added.length === 0 && d.removed.length === 0 && d.moved.length === 2 && d.changed.length === 0) {
    const sorted = [...d.movedDetails].sort((a, b) => a.from - b.from);
    const left = sorted[0]!;
    const right = sorted[1]!;
    return [
      {
        key: 'lift',
        label: `把索引 ${left.from} 的 ${name(left.id)} 和索引 ${right.from} 的 ${name(right.id)} 抬出数组`,
        slots: prevPos,
        lifted: [left.id, right.id],
        focus: [left.id, right.id],
      },
      {
        key: 'move',
        label: `${name(left.id)} 移到索引 ${left.to}，${name(right.id)} 移到索引 ${right.to}`,
        slots: nextPos,
        lifted: [left.id, right.id],
        focus: [left.id, right.id],
      },
      {
        key: 'drop',
        label: '把两个元素放回数组，交换完成',
        slots: nextPos,
      },
    ];
  }

  // 整体替换
  if (d.added.length > 0 && d.removed.length > 0) {
    return [
      {
        key: 'clear',
        label: `移除原有的 ${d.removed.length} 个元素`,
        slots: prevPos,
        hidden: next.array.map((item) => item.id),
      },
      {
        key: 'fill',
        label: `写入 ${d.added.length} 个新元素，容量 ${next.arrayCapacity}`,
        slots: nextPos,
      },
    ];
  }

  // 修改：先定位旧值，再写入新值
  if (d.changed.length > 0) {
    const id = d.changed[0]!;
    const at = nextPos.get(id) ?? 0;
    const oldValue = previous.array.find((item) => item.id === id)?.value ?? '';
    const newValue = next.array.find((item) => item.id === id)?.value ?? '';
    return [
      {
        key: 'locate',
        label: `定位索引 ${at} 的元素 ${quote(oldValue)}`,
        slots: prevPos,
        focus: [id],
        texts: new Map([[id, oldValue]]),
      },
      {
        key: 'write',
        label: `把 ${quote(oldValue)} 修改为 ${quote(newValue)}`,
        slots: nextPos,
        focus: [id],
      },
    ];
  }

  return [];
}

function planMatrix(
  _previous: Scene,
  next: Scene,
  diff: SceneDiff,
): AnimPhase[] {
  const op = next.operation;
  if (!op || !op.type.startsWith('matrix:')) {
    if (listChanged(diff.matrix) || diff.matrixConfigChanged) {
      return [
        {
          key: 'grid',
          label: `二维数组变为 ${next.matrixRows} 行 × ${next.matrixCols} 列`,
        },
      ];
    }
    return [];
  }

  // 说明文字里已经写清楚「第几行/第几列、谁挪动了几格」，直接拿它当前缀
  const label = next.description.split('；')[0] ?? next.description;
  const added = diff.matrix.added;
  const removed = diff.matrix.removed;
  const changed = diff.matrix.changed;

  switch (op.type) {
    case 'matrix:set':
      return [{ key: 'size', label }];
    case 'matrix:update':
      return [
        {
          key: 'write',
          label,
          ...(changed.length > 0 ? { focus: [...changed] } : {}),
        },
      ];
    case 'matrix:insertRow':
    case 'matrix:insertCol':
      return [
        {
          key: 'shift',
          label,
          ...(added.length > 0 ? { focus: [...added] } : {}),
        },
      ];
    case 'matrix:deleteRow':
    case 'matrix:deleteCol':
      return [
        {
          key: 'shift',
          label,
          ...(removed.length > 0 ? { lifted: [...removed] } : {}),
        },
      ];
    default:
      return [];
  }
}

function planStack(
  previous: Scene,
  next: Scene,
  diff: SceneDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.stack;
  const name = (id: string) => quote(values.get(id) ?? '?');

  if (d.added.length === 1 && d.removed.length === 0) {
    const id = d.added[0]!;
    return [
      { key: 'ready', label: `新元素 ${name(id)} 准备入栈`, hidden: [id] },
      { key: 'push', label: `把 ${name(id)} 压入栈顶，深度 ${next.stack.length}`, focus: [id] },
    ];
  }
  if (d.removed.length === 1 && d.added.length === 0) {
    const id = d.removed[0]!;
    return [
      { key: 'pop', label: `弹出栈顶元素 ${name(id)}`, lifted: [id], focus: [id] },
      { key: 'settle', label: `栈深度变为 ${next.stack.length}`, duration: 420 },
    ];
  }
  if (d.changed.length > 0) {
    const id = d.changed[0]!;
    const oldValue = previous.stack.find((item) => item.id === id)?.value ?? '';
    const newValue = next.stack.find((item) => item.id === id)?.value ?? '';
    return [
      {
        key: 'locate',
        label: `定位元素 ${quote(oldValue)}`,
        focus: [id],
        texts: new Map([[id, oldValue]]),
      },
      { key: 'write', label: `把 ${quote(oldValue)} 修改为 ${quote(newValue)}`, focus: [id] },
    ];
  }
  return [];
}

function planQueue(
  previous: Scene,
  next: Scene,
  diff: SceneDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.queue;
  const name = (id: string) => quote(values.get(id) ?? '?');
  const prevSlots = slotMap(previous);
  const nextSlots = slotMap(next);
  const circular = next.queueKind === 'circular';

  if (diff.queueConfigChanged) {
    const label = QUEUE_KIND_LABELS[next.queueKind];
    return [
      {
        key: 'configure',
        label: `切换为${label}${circular ? `（容量 ${next.queueCapacity}）` : ''}`,
      },
    ];
  }

  if (d.added.length === 1 && d.removed.length === 0) {
    const id = d.added[0]!;
    const slot = nextSlots.get(id) ?? 0;
    const phases: AnimPhase[] = [];
    if (circular) {
      phases.push({
        key: 'check',
        label: `检查容量：${previous.queue.length} / ${next.queueCapacity}，未满`,
        slots: prevSlots,
        hidden: [id],
      });
    }
    phases.push({
      key: 'in',
      label: `把 ${name(id)} 加入队尾${circular ? `（槽位 ${slot}）` : ''}，队列长度变为 ${next.queue.length}`,
      slots: nextSlots,
      focus: [id],
    });
    return phases;
  }

  if (d.removed.length === 1 && d.added.length === 0) {
    const id = d.removed[0]!;
    const slot = prevSlots.get(id) ?? 0;
    const phases: AnimPhase[] = [
      {
        key: 'out',
        label: `队首 ${name(id)} 出队${circular ? `（槽位 ${slot}）` : ''}`,
        slots: prevSlots,
        lifted: [id],
        focus: [id],
      },
    ];
    const moved = [...d.movedDetails];
    if (moved.length > 0) {
      phases.push({
        key: 'shift',
        label:
          moved.length === 1
            ? `把 ${name(moved[0]!.id)} 向前移动到位置 ${moved[0]!.to}`
            : `把后面的 ${moved.length} 个元素整体前移一格`,
        slots: withSlots(prevSlots, moved),
        focus: moved.map((item) => item.id),
      });
    }
    phases.push({
      key: 'done',
      label: circular
        ? `队首移动到槽位 ${next.queueHead}，队列长度变为 ${next.queue.length} / 容量 ${next.queueCapacity}`
        : `队列长度变为 ${next.queue.length}`,
      slots: nextSlots,
    });
    return phases;
  }

  if (d.added.length > 0 && d.removed.length > 0) {
    return [
      {
        key: 'clear',
        label: `移除原有的 ${d.removed.length} 个元素`,
        slots: prevSlots,
        hidden: next.queue.map((item) => item.id),
      },
      { key: 'fill', label: `写入 ${d.added.length} 个新元素`, slots: nextSlots },
    ];
  }

  return [];
}

function planTree(
  previous: Scene,
  next: Scene,
  diff: SceneDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.tree;
  const name = (id: string) => quote(values.get(id) ?? '?');

  if (d.added.length === 1 && d.removed.length === 0) {
    const id = d.added[0]!;
    const node = next.tree.find((item) => item.id === id);
    const parent = node?.parentId
      ? next.tree.find((item) => item.id === node.parentId)
      : undefined;
    const side = parent?.leftId === id ? '左' : '右';
    const where = parent ? `${quote(parent.value)} 的${side}子位置` : '根节点位置';
    return [
      {
        key: 'slot',
        label: `找到空位：${where}`,
        hidden: [id],
        focus: parent ? [parent.id] : [],
      },
      { key: 'insert', label: `插入节点 ${name(id)}`, focus: [id] },
    ];
  }

  if (d.removed.length === 1 && d.added.length === 0) {
    const id = d.removed[0]!;
    return [
      {
        key: 'remove',
        label: `删除叶子节点 ${name(id)}，树剩余 ${next.tree.length} 个节点`,
        lifted: [id],
        focus: [id],
      },
    ];
  }

  if (d.changed.length === 1) {
    const id = d.changed[0]!;
    const oldValue = previous.tree.find((node) => node.id === id)?.value ?? '';
    const newValue = next.tree.find((node) => node.id === id)?.value ?? '';
    return [
      {
        key: 'locate',
        label: `定位节点 ${quote(oldValue)}`,
        focus: [id],
        texts: new Map([[id, oldValue]]),
      },
      { key: 'write', label: `把 ${quote(oldValue)} 修改为 ${quote(newValue)}`, focus: [id] },
    ];
  }

  if (d.added.length > 0 || d.removed.length > 0) {
    return [
      {
        key: 'clear',
        label: `移除原有的 ${d.removed.length} 个节点`,
        hidden: next.tree.map((node) => node.id),
      },
      { key: 'fill', label: `按层序写入 ${d.added.length} 个节点` },
    ];
  }

  return [];
}

function planGraph(
  previous: Scene,
  next: Scene,
  diff: SceneDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.graph;
  const name = (id: string) => quote(values.get(id) ?? '?');
  const edgeLabel = (id: string): string => {
    const edge =
      next.graphEdges.find((item) => item.id === id) ??
      previous.graphEdges.find((item) => item.id === id);
    if (!edge) return '边';
    return `${name(edge.from)} ${edge.directed ? '→' : '—'} ${name(edge.to)}`;
  };

  const phases: AnimPhase[] = [];
  if (d.nodesRemoved.length > 0) {
    phases.push({
      key: 'node-out',
      label: `删除顶点 ${d.nodesRemoved.map(name).join('、')}`,
      lifted: d.nodesRemoved,
      focus: d.nodesRemoved,
    });
  }
  if (d.edgesRemoved.length > 0) {
    phases.push({
      key: 'edge-out',
      label: `移除边 ${d.edgesRemoved.map(edgeLabel).join('、')}`,
      focus: d.edgesRemoved,
    });
  }
  if (d.nodesAdded.length > 0) {
    phases.push({
      key: 'node-in',
      label: `添加顶点 ${d.nodesAdded.map(name).join('、')}`,
      focus: d.nodesAdded,
    });
  }
  if (d.edgesAdded.length > 0) {
    phases.push({
      key: 'edge-in',
      label: `连接 ${d.edgesAdded.map(edgeLabel).join('、')}`,
      focus: d.edgesAdded,
    });
  }
  return phases;
}

/** 找出这一帧里状态发生变化的那一步，用一句话说明发生了什么。 */
function changedStep(before: CallFrame | undefined, after: CallFrame | undefined): string | null {
  if (!before?.steps || !after?.steps) return null;
  for (let index = 0; index < after.steps.length; index += 1) {
    const from = before.steps[index];
    const to = after.steps[index];
    if (!from || !to || from.status === to.status) continue;
    if (to.kind === 'block' && to.status === 'done') {
      return `执行 ${to.label}${to.note ? `（${to.note}）` : ''}`;
    }
    if (to.kind === 'call' && to.status === 'active') {
      return `执行 ${to.label}：新的调用帧入栈`;
    }
    if (to.kind === 'call' && to.status === 'done') {
      return to.returnValue === null || to.returnValue === undefined
        ? `${to.label} 已返回（无返回值）`
        : `${to.label} 已返回 ${quote(to.returnValue)}`;
    }
  }
  return null;
}

function planCalls(
  previous: Scene,
  next: Scene,
  diff: SceneDiff,
): AnimPhase[] {
  const d = diff.calls;
  const frameOf = (id: string): CallFrame | undefined =>
    next.callStack.find((frame) => frame.id === id) ??
    previous.callStack.find((frame) => frame.id === id);
  const phases: AnimPhase[] = [];

  if (d.popped.length > 0) {
    const id = d.popped[0]!;
    const frame = frameOf(id);
    const returnValue =
      next.callReturn && next.callReturn.frameId === id ? next.callReturn.value : null;
    const reason =
      next.operation?.type === 'recursion:end'
        ? '被手动结束'
        : next.operation?.type === 'recursion:return'
          ? '步骤都执行完了'
          : '执行结束';
    phases.push({
      key: 'return',
      label: `${frame ? frameLabel(frame) : '函数'} ${reason}${returnValue ? `，返回值 ${quote(returnValue)}` : ''}，出栈`,
      focus: [id],
    });
  }

  if (d.pushed.length > 0) {
    const id = d.pushed[0]!;
    const frame = frameOf(id);
    const signature = frame ? frameLabel(frame) : '新的调用';
    phases.push({
      key: 'push',
      label: `${signature}入栈，深度 ${frame?.depth ?? next.callStack.length}`,
      focus: [id],
    });
  }

  if (phases.length === 0 && d.updated.length > 0) {
    const id = d.updated[d.updated.length - 1]!;
    const before = previous.callStack.find((frame) => frame.id === id);
    const after = next.callStack.find((frame) => frame.id === id);
    const changed = changedStep(before, after);
    phases.push({
      key: 'update',
      label: changed ?? next.description,
      focus: [id],
    });
  }
  return phases;
}

/** 根据前后两帧的实际差异生成动画阶段；差异驱动，正放 / 倒放都能得到合理的动画。 */
export function planAnimation(
  previous: Scene,
  next: Scene,
  diff: SceneDiff = diffScene(previous, next),
): AnimPlan {
  const values = valueLookup([previous, next]);
  const structure = detectStructure(diff);

  if (structure === 'array') {
    return { structure, phases: planArray(previous, next, diff, values) };
  }
  if (structure === 'matrix') {
    return { structure, phases: planMatrix(previous, next, diff) };
  }
  if (structure === 'stack') {
    return { structure, phases: planStack(previous, next, diff, values) };
  }
  if (structure === 'queue') {
    return { structure, phases: planQueue(previous, next, diff, values) };
  }
  if (structure === 'tree') {
    return { structure, phases: planTree(previous, next, diff, values) };
  }
  if (structure === 'graph') {
    return { structure, phases: planGraph(previous, next, diff, values) };
  }
  if (structure === 'recursion') {
    return { structure, phases: planCalls(previous, next, diff) };
  }

  // 没有结构变化：peek 之类的只读操作给一个聚焦阶段
  const operation = next.operation;
  if (!operation || operation.type === 'note') return EMPTY_PLAN;
  if (operation.type === 'stack:peek') {
    const top = next.stack[next.stack.length - 1];
    if (top) {
      return {
        structure: 'stack',
        phases: [{ key: 'peek', label: `查看栈顶 ${quote(top.value)}，栈内容不变`, focus: [top.id] }],
      };
    }
  }
  return { structure: structureOfOperation(operation.type), phases: [] };
}
