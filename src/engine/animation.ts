import type { InstanceDiff, SceneDiff } from './diff';
import { formatCall, frameLabel, quote, QUEUE_KIND_LABELS } from './format';
import type { StructureId } from './format';
import { queueSlotItems } from './queue';
import { INSTANCE_KINDS } from './scene';
import type {
  ArrayInstance,
  CallFrame,
  GraphInstance,
  MatrixInstance,
  QueueInstance,
  Scene,
  StackInstance,
  TreeInstance,
} from './types';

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
  /** 动画属于哪个实例；调用栈为 null。 */
  readonly instanceId: string | null;
  readonly phases: readonly AnimPhase[];
}

export const EMPTY_PLAN: AnimPlan = { structure: null, instanceId: null, phases: [] };

function indexMap(items: readonly { readonly id: string }[]): Map<string, number> {
  const map = new Map<string, number>();
  items.forEach((item, index) => map.set(item.id, index));
  return map;
}

function slotMap(queue: QueueInstance): Map<string, number> {
  const map = new Map<string, number>();
  queueSlotItems(queue).forEach((item, index) => {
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
    for (const instance of scene.arrays) {
      for (const item of instance.items) map.set(item.id, item.value);
    }
    for (const instance of scene.stacks) {
      for (const item of instance.items) map.set(item.id, item.value);
    }
    for (const instance of scene.queues) {
      for (const item of instance.items) map.set(item.id, item.value);
    }
    for (const instance of scene.trees) {
      for (const node of instance.nodes) map.set(node.id, node.value);
    }
    for (const instance of scene.graphs) {
      for (const node of instance.nodes) map.set(node.id, node.value);
    }
    for (const frame of scene.callStack) map.set(frame.id, formatCall(frame));
  }
  return map;
}

function listChanged(diff: InstanceDiff): boolean {
  return (
    diff.list.added.length > 0 ||
    diff.list.removed.length > 0 ||
    diff.list.moved.length > 0 ||
    diff.list.changed.length > 0
  );
}

/** 找出本步真正发生内容变化的实例（新建 / 删除实例不参与元素动画）。 */
function changedInstance(diff: SceneDiff): InstanceDiff | null {
  for (const kind of INSTANCE_KINDS) {
    for (const item of diff.instances.values()) {
      if (item.kind !== kind) continue;
      if (item.created || item.deleted) continue;
      if (
        listChanged(item) ||
        item.configChanged ||
        item.tree.added.length > 0 ||
        item.tree.removed.length > 0 ||
        item.tree.changed.length > 0 ||
        item.graph.nodesAdded.length > 0 ||
        item.graph.nodesRemoved.length > 0 ||
        item.graph.nodesChanged.length > 0 ||
        item.graph.edgesAdded.length > 0 ||
        item.graph.edgesRemoved.length > 0
      ) {
        return item;
      }
    }
  }
  return null;
}

function planArray(
  previous: ArrayInstance,
  next: ArrayInstance,
  diff: InstanceDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.list;
  const prevPos = indexMap(previous.items);
  const nextPos = indexMap(next.items);
  const name = (id: string) => quote(values.get(id) ?? '?');

  if (!listChanged(diff)) {
    if (diff.configChanged) {
      return [
        {
          key: 'capacity',
          label: `把容量从 ${previous.capacity} 调整为 ${next.capacity}`,
        },
      ];
    }
    return [];
  }

  // 插入 / 末尾追加：先检查容量，再把插入点之后的元素整体右移一格，最后放入新元素
  if (d.added.length === 1 && d.removed.length === 0) {
    const newId = d.added[0]!;
    const at = nextPos.get(newId) ?? next.items.length - 1;
    const phases: AnimPhase[] = [
      {
        key: 'check',
        label: `检查容量：${previous.items.length} / ${next.capacity}，未满，可以插入`,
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
      label: `把新元素 ${name(newId)} 放入索引 ${at}，数组长度变为 ${next.items.length}`,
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
      label: `数组长度变为 ${next.items.length} / 容量 ${next.capacity}`,
      slots: nextPos,
    });
    return phases;
  }

  // 交换：两个元素先抬出数组，再移动到对方位置，最后放回
  if (
    d.added.length === 0 &&
    d.removed.length === 0 &&
    d.moved.length === 2 &&
    d.changed.length === 0
  ) {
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
        hidden: next.items.map((item) => item.id),
      },
      {
        key: 'fill',
        label: `写入 ${d.added.length} 个新元素，容量 ${next.capacity}`,
        slots: nextPos,
      },
    ];
  }

  // 修改：先定位旧值，再写入新值
  if (d.changed.length > 0) {
    const id = d.changed[0]!;
    const at = nextPos.get(id) ?? 0;
    const oldValue = previous.items.find((item) => item.id === id)?.value ?? '';
    const newValue = next.items.find((item) => item.id === id)?.value ?? '';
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

function planMatrix(next: MatrixInstance, diff: InstanceDiff, operation: Scene['operation']): AnimPhase[] {
  if (!operation || !operation.type.startsWith('matrix:')) {
    if (listChanged(diff) || diff.configChanged) {
      return [
        {
          key: 'grid',
          label: `二维数组变为 ${next.rows} 行 × ${next.cols} 列`,
        },
      ];
    }
    return [];
  }

  // 说明文字里已经写清楚「第几行/第几列、谁挪动了几格」，直接拿它当前缀
  const label = next.name ? `「${next.name}」` : '';

  switch (operation.type) {
    case 'matrix:set':
      return [{ key: 'size', label: `${label}设为 ${next.rows} 行 × ${next.cols} 列` }];
    case 'matrix:update':
      return [
        {
          key: 'write',
          label: `改写单元格`,
          ...(diff.list.changed.length > 0 ? { focus: [...diff.list.changed] } : {}),
        },
      ];
    case 'matrix:insertRow':
    case 'matrix:insertCol':
      return [
        {
          key: 'shift',
          label: operation.type === 'matrix:insertRow' ? '插入一行，后面的行整体下移' : '插入一列，后面的列整体右移',
          ...(diff.list.added.length > 0 ? { focus: [...diff.list.added] } : {}),
        },
      ];
    case 'matrix:deleteRow':
    case 'matrix:deleteCol':
      return [
        {
          key: 'shift',
          label: operation.type === 'matrix:deleteRow' ? '删除一行，后面的行整体上移' : '删除一列，后面的列整体左移',
          ...(diff.list.removed.length > 0 ? { lifted: [...diff.list.removed] } : {}),
        },
      ];
    default:
      return [];
  }
}

function planStack(
  previous: StackInstance,
  next: StackInstance,
  diff: InstanceDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.list;
  const name = (id: string) => quote(values.get(id) ?? '?');

  if (d.added.length === 1 && d.removed.length === 0) {
    const id = d.added[0]!;
    return [
      { key: 'ready', label: `新元素 ${name(id)} 准备入栈`, hidden: [id] },
      { key: 'push', label: `把 ${name(id)} 压入栈顶，深度 ${next.items.length}`, focus: [id] },
    ];
  }
  if (d.removed.length === 1 && d.added.length === 0) {
    const id = d.removed[0]!;
    return [
      { key: 'pop', label: `弹出栈顶元素 ${name(id)}`, lifted: [id], focus: [id] },
      { key: 'settle', label: `栈深度变为 ${next.items.length}`, duration: 420 },
    ];
  }
  if (d.changed.length > 0) {
    const id = d.changed[0]!;
    const oldValue = previous.items.find((item) => item.id === id)?.value ?? '';
    const newValue = next.items.find((item) => item.id === id)?.value ?? '';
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
  previous: QueueInstance,
  next: QueueInstance,
  diff: InstanceDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.list;
  const name = (id: string) => quote(values.get(id) ?? '?');
  const prevSlots = slotMap(previous);
  const nextSlots = slotMap(next);
  const circular = next.kind === 'circular';

  if (diff.configChanged) {
    const label = QUEUE_KIND_LABELS[next.kind];
    return [
      {
        key: 'configure',
        label: `切换为${label}${circular ? `（容量 ${next.capacity}）` : ''}`,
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
        label: `检查容量：${previous.items.length} / ${next.capacity}，未满`,
        slots: prevSlots,
        hidden: [id],
      });
    }
    phases.push({
      key: 'in',
      label: `把 ${name(id)} 加入队尾${circular ? `（槽位 ${slot}）` : ''}，队列长度变为 ${next.items.length}`,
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
        ? `队首移动到槽位 ${next.head}，队列长度变为 ${next.items.length} / 容量 ${next.capacity}`
        : `队列长度变为 ${next.items.length}`,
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
        hidden: next.items.map((item) => item.id),
      },
      { key: 'fill', label: `写入 ${d.added.length} 个新元素`, slots: nextSlots },
    ];
  }

  return [];
}

function planTree(
  previous: TreeInstance,
  next: TreeInstance,
  diff: InstanceDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.tree;
  const name = (id: string) => quote(values.get(id) ?? '?');

  if (d.added.length === 1 && d.removed.length === 0) {
    const id = d.added[0]!;
    const node = next.nodes.find((item) => item.id === id);
    const parent = node?.parentId ? next.nodes.find((item) => item.id === node.parentId) : undefined;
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
        label: `删除叶子节点 ${name(id)}，树剩余 ${next.nodes.length} 个节点`,
        lifted: [id],
        focus: [id],
      },
    ];
  }

  if (d.changed.length === 1) {
    const id = d.changed[0]!;
    const oldValue = previous.nodes.find((node) => node.id === id)?.value ?? '';
    const newValue = next.nodes.find((node) => node.id === id)?.value ?? '';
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
        hidden: next.nodes.map((node) => node.id),
      },
      { key: 'fill', label: `按层序写入 ${d.added.length} 个节点` },
    ];
  }

  return [];
}

function planGraph(
  previous: GraphInstance,
  next: GraphInstance,
  diff: InstanceDiff,
  values: ReadonlyMap<string, string>,
): AnimPhase[] {
  const d = diff.graph;
  const name = (id: string) => quote(values.get(id) ?? '?');
  const edgeLabel = (id: string): string => {
    const edge =
      next.edges.find((item) => item.id === id) ??
      previous.edges.find((item) => item.id === id);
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

function planCalls(previous: Scene, next: Scene, diff: SceneDiff): AnimPhase[] {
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
    phases.push({
      key: 'update',
      label: next.description,
      focus: [id],
    });
  }
  return phases;
}

/** 根据前后两帧的实际差异生成动画阶段；差异驱动，正放 / 倒放都能得到合理的动画。 */
export function planAnimation(
  previous: Scene,
  next: Scene,
  diff: SceneDiff,
): AnimPlan {
  const values = valueLookup([previous, next]);
  const target = changedInstance(diff);

  if (target) {
    switch (target.kind) {
      case 'array': {
        const before = previous.arrays.find((item) => item.id === target.id);
        const after = next.arrays.find((item) => item.id === target.id);
        if (before && after) {
          return {
            structure: 'array',
            instanceId: target.id,
            phases: planArray(before, after, target, values),
          };
        }
        break;
      }
      case 'matrix': {
        const after = next.matrices.find((item) => item.id === target.id);
        if (after) {
          return {
            structure: 'matrix',
            instanceId: target.id,
            phases: planMatrix(after, target, next.operation),
          };
        }
        break;
      }
      case 'stack': {
        const before = previous.stacks.find((item) => item.id === target.id);
        const after = next.stacks.find((item) => item.id === target.id);
        if (before && after) {
          return {
            structure: 'stack',
            instanceId: target.id,
            phases: planStack(before, after, target, values),
          };
        }
        break;
      }
      case 'queue': {
        const before = previous.queues.find((item) => item.id === target.id);
        const after = next.queues.find((item) => item.id === target.id);
        if (before && after) {
          return {
            structure: 'queue',
            instanceId: target.id,
            phases: planQueue(before, after, target, values),
          };
        }
        break;
      }
      case 'tree': {
        const before = previous.trees.find((item) => item.id === target.id);
        const after = next.trees.find((item) => item.id === target.id);
        if (before && after) {
          return {
            structure: 'tree',
            instanceId: target.id,
            phases: planTree(before, after, target, values),
          };
        }
        break;
      }
      case 'graph': {
        const before = previous.graphs.find((item) => item.id === target.id);
        const after = next.graphs.find((item) => item.id === target.id);
        if (before && after) {
          return {
            structure: 'graph',
            instanceId: target.id,
            phases: planGraph(before, after, target, values),
          };
        }
        break;
      }
    }
  }

  // 新建 / 删除实例：没有元素动画，只给一句说明
  for (const item of diff.instances.values()) {
    if (item.created) {
      return {
        structure: item.kind,
        instanceId: item.id,
        phases: [{ key: 'create', label: `新建实例「${item.name}」` }],
      };
    }
    if (item.deleted) {
      return {
        structure: item.kind,
        instanceId: item.id,
        phases: [{ key: 'delete', label: `删除实例「${item.name}」` }],
      };
    }
    if (item.renamed) {
      return {
        structure: item.kind,
        instanceId: item.id,
        phases: [{ key: 'rename', label: `实例重命名为「${item.name}」` }],
      };
    }
  }

  if (diff.calls.pushed.length > 0 || diff.calls.popped.length > 0 || diff.calls.updated.length > 0) {
    return { structure: 'recursion', instanceId: null, phases: planCalls(previous, next, diff) };
  }

  // 没有结构变化：peek 之类的只读操作给一个聚焦阶段
  const operation = next.operation;
  if (!operation || operation.type === 'note') return EMPTY_PLAN;
  if (operation.type === 'stack:peek' && operation.target) {
    const instance = next.stacks.find((item) => item.id === operation.target);
    const top = instance?.items[instance.items.length - 1];
    if (instance && top) {
      return {
        structure: 'stack',
        instanceId: instance.id,
        phases: [{ key: 'peek', label: `查看栈顶 ${quote(top.value)}，栈内容不变`, focus: [top.id] }],
      };
    }
  }
  return { structure: null, instanceId: operation.target, phases: [] };
}
