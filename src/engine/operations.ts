import { formatCall, formatValueList, operationMeta, quote, QUEUE_KIND_LABELS } from './format';
import { findEdge, MAX_GRAPH_EDGES, MAX_GRAPH_NODES } from './graph';
import { MAX_CIRCULAR_CAPACITY, MIN_CIRCULAR_CAPACITY, queueSlotOf } from './queue';
import {
  currentItem,
  describePlan,
  isFrameFinished,
  normalizePlan,
  resolveItems,
  validateRecursionPlan,
} from './recursionPlan';
import {
  applyStatement,
  evalExpression,
  formatValue,
  isListKind,
  kindOfValue,
  parseInitial,
  parseStatement,
  VAR_KIND_LABELS,
} from './values';
import type { Lookup, MutCtx, Primitive, Value } from './values';
import {
  createInstance,
  DEFAULT_QUEUE_CAPACITY,
  INSTANCE_KIND_LABELS,
  INSTANCE_KINDS,
  instancesOf,
  MAX_INSTANCE_NAME_LENGTH,
  MAX_INSTANCES_PER_KIND,
  nextInstanceName,
} from './scene';
import {
  buildTreeFromLevelOrder,
  defaultNodeName,
  depthOf,
  describeTreeNode,
  findFirstEmptySlot,
  MAX_TREE_DEPTH,
  MAX_TREE_NODES,
  parseLevelOrder,
  treeMap,
} from './tree';
import type {
  ArrayInstance,
  CallFrame,
  GraphEdge,
  GraphInstance,
  GraphNode,
  Highlight,
  InstanceKind,
  MatrixCell,
  MatrixInstance,
  Operation,
  OperationResult,
  QueueInstance,
  QueueKind,
  RecursionPlan,
  RuntimeValue,
  Scene,
  StackInstance,
  TreeInstance,
  TreeNode,
  ValueItem,
  VarDef,
} from './types';

export const MAX_VALUE_LENGTH = 24;
export const MAX_ARRAY_ITEMS = 40;
export const MAX_ARRAY_CAPACITY = 40;
export const MAX_STACK_ITEMS = 40;
export const MAX_QUEUE_ITEMS = 40;
export const MAX_FUNCTION_NAME_LENGTH = 40;
export const MAX_ARG_LENGTH = 32;
export const MAX_ARGS = 8;
export const MAX_NOTE_LENGTH = 200;
export const MAX_CALL_DEPTH = 200;

const QUEUE_KINDS: ReadonlySet<string> = new Set<QueueKind>(['simple', 'deque', 'circular']);
const INSTANCE_KIND_SET: ReadonlySet<string> = new Set<string>(INSTANCE_KINDS);

function fail(error: string): OperationResult {
  return { ok: false, error };
}

function success(scene: Scene): OperationResult {
  return { ok: true, scene };
}

/** 支持英文/中文逗号、空格、顿号分隔。 */
export function parseListInput(raw: string): string[] {
  return raw
    .split(/[\s,，、/]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function validateValue(raw: string, label = '元素值'): string | null {
  const value = raw.trim();
  if (!value) return `${label}不能为空`;
  if (Array.from(value).length > MAX_VALUE_LENGTH) {
    return `${label}最多 ${MAX_VALUE_LENGTH} 个字符`;
  }
  return null;
}

function validateIndex(index: number, length: number, allowEnd: boolean): string | null {
  if (!Number.isInteger(index)) return '请输入有效的整数索引';
  if (index < 0) return '索引不能为负数';
  if (length === 0) {
    return allowEnd ? '数组为空，只能在索引 0 处插入' : '数组为空，没有可操作的索引';
  }
  const max = allowEnd ? length : length - 1;
  if (index > max) {
    return allowEnd
      ? `插入位置需在 0 到 ${length} 之间`
      : `索引超出范围（当前为 0 到 ${length - 1}）`;
  }
  return null;
}

function validateCapacity(capacity: number): string | null {
  if (!Number.isInteger(capacity)) return '请输入有效的整数容量';
  if (capacity < 1) return '容量至少为 1';
  if (capacity > MAX_ARRAY_CAPACITY) return `容量最多为 ${MAX_ARRAY_CAPACITY}`;
  return null;
}

/** 二维数组：按行优先存储，下标 = 行 × 列数 + 列。 */
export const MAX_MATRIX_ROWS = 12;
export const MAX_MATRIX_COLS = 12;
export const MATRIX_BASE_ADDRESS = 1000;
export const MATRIX_UNIT = 4;

export function matrixAddress(row: number, col: number, cols: number): number {
  return MATRIX_BASE_ADDRESS + (row * cols + col) * MATRIX_UNIT;
}

function validateMatrixSize(rows: number, cols: number): string | null {
  if (!Number.isInteger(rows) || !Number.isInteger(cols)) return '行数和列数必须是整数';
  if (rows < 1 || cols < 1) return '行数和列数至少为 1';
  if (rows > MAX_MATRIX_ROWS) return `行数最多 ${MAX_MATRIX_ROWS}`;
  if (cols > MAX_MATRIX_COLS) return `列数最多 ${MAX_MATRIX_COLS}`;
  return null;
}

function validateMatrixCell(row: number, col: number, rows: number, cols: number): string | null {
  if (!Number.isInteger(row) || !Number.isInteger(col)) return '行号和列号必须是整数';
  if (row < 0 || row >= rows) return `行号需在 0 到 ${rows - 1} 之间`;
  if (col < 0 || col >= cols) return `列号需在 0 到 ${cols - 1} 之间`;
  return null;
}

function cellLabel(row: number, col: number): string {
  return `a[${row}][${col}]`;
}

/* ------------------------------ 实例读写 ------------------------------ */

function tag(name: string): string {
  return quote(name);
}

function findArray(scene: Scene, target: string): ArrayInstance | undefined {
  return scene.arrays.find((item) => item.id === target);
}

function findMatrix(scene: Scene, target: string): MatrixInstance | undefined {
  return scene.matrices.find((item) => item.id === target);
}

function findStack(scene: Scene, target: string): StackInstance | undefined {
  return scene.stacks.find((item) => item.id === target);
}

function findQueue(scene: Scene, target: string): QueueInstance | undefined {
  return scene.queues.find((item) => item.id === target);
}

function findTree(scene: Scene, target: string): TreeInstance | undefined {
  return scene.trees.find((item) => item.id === target);
}

function findGraph(scene: Scene, target: string): GraphInstance | undefined {
  return scene.graphs.find((item) => item.id === target);
}

function notFound(kind: InstanceKind): string {
  return `找不到指定的${INSTANCE_KIND_LABELS[kind]}实例，请先选择或新建一个实例`;
}

function highlightOf(
  area: Highlight['area'],
  instanceId: string | null,
  ids: readonly string[],
  note?: string,
): Highlight | null {
  if (ids.length === 0) return null;
  return { area, instanceId, ids, ...(note ? { note } : {}) };
}

/* ------------------------------ 递归执行 ------------------------------ */

type Heap = Readonly<Record<string, readonly Primitive[]>>;

function cloneHeap(heap: Heap): Record<string, Primitive[]> {
  const next: Record<string, Primitive[]> = {};
  for (const [key, list] of Object.entries(heap)) next[key] = [...list];
  return next;
}

/** 复制整条调用栈：帧里的变量表和循环状态都要独立，才能生成不可变快照。 */
function cloneFrames(frames: readonly CallFrame[]): CallFrame[] {
  return frames.map((frame) => ({
    ...frame,
    ...(frame.vars ? { vars: { ...frame.vars } } : {}),
    ...(frame.exec ? { exec: { ...frame.exec, loops: { ...frame.exec.loops } } } : {}),
  }));
}

/** 第几次调用 / 第几层，用于说明文字。 */
function frameName(frame: CallFrame): string {
  return frame.ordinal === undefined ? formatCall(frame) : `第 ${frame.ordinal} 次调用`;
}

/** 读变量（列表按引用读出，供表达式读取元素）。 */
function lookupOf(frame: CallFrame, heap: Heap): Lookup {
  return (name: string): Value | undefined => {
    const stored = frame.vars?.[name];
    if (stored === undefined) return undefined;
    if (typeof stored === 'object') {
      const list = heap[stored.ref];
      return list ? [...list] : [];
    }
    return stored;
  };
}

/** 语句执行用的读写入口：列表返回堆里的真数组，才能原地 add / swap。 */
function mutationCtx(frame: CallFrame, heap: Record<string, Primitive[]>): MutCtx {
  return {
    get: (name: string): Value | undefined => {
      const stored = frame.vars?.[name];
      if (stored === undefined) return undefined;
      if (typeof stored === 'object') return heap[stored.ref];
      return stored;
    },
    set: (name: string, value: Value): void => {
      const vars = frame.vars as Record<string, RuntimeValue> | undefined;
      if (!vars || !(name in vars)) throw new Error(`没有声明变量「${name}」`);
      vars[name] = value as Primitive;
    },
  };
}

interface SeqRef {
  n: number;
}

/** 按变量定义生成一个值：列表会分配一个堆引用。 */
function makeValue(variable: VarDef, heap: Record<string, Primitive[]>, seq: SeqRef): RuntimeValue {
  const value = parseInitial(variable.kind, variable.initial);
  if (Array.isArray(value)) {
    const ref = `h${seq.n++}`;
    heap[ref] = value;
    return { ref };
  }
  return value;
}

function createRecursionFrame(
  plan: RecursionPlan,
  options: {
    readonly id: string;
    readonly ordinal: number;
    readonly depth: number;
    readonly args?: readonly RuntimeValue[];
  },
  heap: Record<string, Primitive[]>,
  seq: SeqRef,
): CallFrame {
  const vars: Record<string, RuntimeValue> = {};
  const params = plan.vars.filter((item) => item.isParam);
  const provided = options.args;
  for (const variable of plan.vars) {
    if (variable.isParam && provided) {
      const index = params.findIndex((item) => item.name === variable.name);
      const value = provided[index];
      if (value === undefined) throw new Error(`参数「${variable.name}」没有值`);
      vars[variable.name] = value;
    } else {
      // 第一次调用：参数也用它自己的初值
      vars[variable.name] = makeValue(variable, heap, seq);
    }
  }
  return {
    id: options.id,
    fn: plan.fn,
    args: [],
    depth: options.depth,
    ordinal: options.ordinal,
    vars,
    exec: { path: [], index: 0, line: 0, loops: {}, waiting: false },
  };
}

function checkParamValue(variable: VarDef, value: RuntimeValue): string | null {
  if (isListKind(variable.kind)) {
    return typeof value === 'object'
      ? null
      : `参数「${variable.name}」需要一个列表，请传列表变量名`;
  }
  if (typeof value === 'object') {
    return `参数「${variable.name}」需要${VAR_KIND_LABELS[variable.kind]}，不能传列表`;
  }
  const actual = kindOfValue(value);
  if (actual !== variable.kind) {
    return `参数「${variable.name}」需要${VAR_KIND_LABELS[variable.kind]}，实际是${VAR_KIND_LABELS[actual]}`;
  }
  return null;
}

/** 计算一个实参；如果直接写列表变量名，就按引用传过去。 */
function evaluateArg(text: string, frame: CallFrame, heap: Heap): RuntimeValue {
  const trimmed = text.trim();
  const direct = frame.vars?.[trimmed];
  if (direct !== undefined && typeof direct === 'object') return direct;
  const value = evalExpression(trimmed, lookupOf(frame, heap));
  if (Array.isArray(value)) throw new Error('实参不能直接写列表，请传列表变量名');
  return value;
}

/** 堆里下一个可用的引用编号。 */
function nextHeapSeq(heap: Heap): number {
  let max = 0;
  for (const key of Object.keys(heap)) {
    const value = Number(key.replace(/^h/u, ''));
    if (Number.isFinite(value) && value > max) max = value;
  }
  return max + 1;
}

/** 变量的显示文本：列表从堆里取当前内容。 */
function displayRuntimeValue(value: RuntimeValue, heap: Heap): string {
  if (typeof value === 'object') {
    const list = heap[value.ref];
    return formatValue(list ? [...list] : []);
  }
  return formatValue(value);
}

/** 这一层接下来会发生什么。 */
function hintOf(plan: RecursionPlan, frame: CallFrame): string {
  if (!frame.exec) return '';
  if (isFrameFinished(plan, frame.exec)) return '这一层的步骤都做完了，下一步执行返回。';
  const item = currentItem(plan, frame.exec);
  if (!item) return '下一步：进入下一轮循环。';
  if (item.kind === 'block') {
    return `下一步：执行 ${item.label} 第 ${frame.exec.line + 1} 行`;
  }
  if (item.kind === 'call') return `下一步：执行 ${item.label}，压入新的一层。`;
  return `下一步：进入 ${item.label}（for ${item.varName} = ${item.from} …）。`;
}

/** 弹出栈顶帧：记录返回值，并让父帧继续往下执行。 */
function popFrame(
  scene: Scene,
  plan: RecursionPlan,
  top: CallFrame,
  value: string | null,
  reason: { readonly phrase: string; readonly log: string },
  operationType: 'recursion:step' | 'recursion:end' | 'recursion:return',
): OperationResult {
  const rest = scene.callStack.slice(0, -1);
  const parent = rest[rest.length - 1];
  const callStack = parent?.exec
    ? [...rest.slice(0, -1), { ...parent, exec: { ...parent.exec, waiting: false } }]
    : rest;

  const outcome = value === null ? '没有返回值' : `返回值 ${quote(value)}`;
  const skipped =
    top.exec && !isFrameFinished(plan, top.exec) ? '（跳过剩下的步骤）' : '';
  const record =
    top.ordinal === undefined
      ? `记录：${formatCall(top)} → ${outcome}。`
      : `记录：第 ${top.ordinal} 次调用（深度 ${top.depth}）→ ${outcome}。`;
  const tail = parent
    ? `${frameName(top)}出栈，回到${frameName(parent)}。${hintOf(plan, parent)}`
    : '调用栈已清空，递归结束。';

  return success({
    ...scene,
    callStack,
    returnLog: [
      ...scene.returnLog,
      {
        frameId: top.id,
        ordinal: top.ordinal ?? null,
        depth: top.depth,
        fn: top.fn,
        value,
        reason: reason.log,
      },
    ],
    highlight: parent
      ? { area: 'call', instanceId: null, ids: [parent.id], note: '返回后继续执行' }
      : null,
    operation: operationMeta(operationType),
    description: `${frameName(top)}${reason.phrase}${skipped}，${outcome}。${record}${tail}`,
    callReturn: { frameId: top.id, fn: top.fn, value },
  });
}

/** 把某个类型的实例列表整体换掉。 */
function withInstances(scene: Scene, kind: InstanceKind, list: readonly { readonly id: string }[]): Scene {
  switch (kind) {
    case 'array':
      return { ...scene, arrays: list as readonly ArrayInstance[] };
    case 'matrix':
      return { ...scene, matrices: list as readonly MatrixInstance[] };
    case 'stack':
      return { ...scene, stacks: list as readonly StackInstance[] };
    case 'queue':
      return { ...scene, queues: list as readonly QueueInstance[] };
    case 'tree':
      return { ...scene, trees: list as readonly TreeInstance[] };
    case 'graph':
      return { ...scene, graphs: list as readonly GraphInstance[] };
  }
}

export function applyOperation(scene: Scene, op: Operation): OperationResult {
  switch (op.type) {
    /* ------------------------------ 实例管理 ------------------------------ */

    case 'instance:add': {
      if (!INSTANCE_KIND_SET.has(op.kind)) return fail('未知的结构类型');
      const list = instancesOf(scene, op.kind);
      if (list.length >= MAX_INSTANCES_PER_KIND) {
        return fail(`每种结构最多创建 ${MAX_INSTANCES_PER_KIND} 个实例`);
      }
      const typed = op.name?.trim();
      let name = typed && typed.length > 0 ? typed : nextInstanceName(scene, op.kind);
      if (Array.from(name).length > MAX_INSTANCE_NAME_LENGTH) {
        return fail(`实例名最多 ${MAX_INSTANCE_NAME_LENGTH} 个字符`);
      }
      if (list.some((item) => item.name === name)) {
        return fail(`已经有同名的${INSTANCE_KIND_LABELS[op.kind]}实例「${name}」`);
      }
      const id = `n${scene.instanceSeq}`;
      const created = createInstance(op.kind, id, name);
      const next = withInstances(scene, op.kind, [...list, created]);
      return success({
        ...next,
        instanceSeq: scene.instanceSeq + 1,
        highlight: null,
        operation: operationMeta('instance:add', id),
        description: `新建${INSTANCE_KIND_LABELS[op.kind]}实例 ${tag(name)}，现在共 ${
          list.length + 1
        } 个。`,
        callReturn: null,
      });
    }

    case 'instance:remove': {
      if (!INSTANCE_KIND_SET.has(op.kind)) return fail('未知的结构类型');
      const list = instancesOf(scene, op.kind);
      const target = list.find((item) => item.id === op.id);
      if (!target) return fail(notFound(op.kind));
      if (list.length <= 1) {
        return fail(`至少保留一个${INSTANCE_KIND_LABELS[op.kind]}实例`);
      }
      const next = withInstances(
        scene,
        op.kind,
        list.filter((item) => item.id !== op.id),
      );
      return success({
        ...next,
        highlight: null,
        operation: operationMeta('instance:remove', op.id),
        description: `删除${INSTANCE_KIND_LABELS[op.kind]}实例 ${tag(target.name)}，现在还剩 ${
          list.length - 1
        } 个。`,
        callReturn: null,
      });
    }

    case 'instance:rename': {
      if (!INSTANCE_KIND_SET.has(op.kind)) return fail('未知的结构类型');
      const list = instancesOf(scene, op.kind);
      const target = list.find((item) => item.id === op.id);
      if (!target) return fail(notFound(op.kind));
      const name = op.name.trim();
      if (!name) return fail('实例名不能为空');
      if (Array.from(name).length > MAX_INSTANCE_NAME_LENGTH) {
        return fail(`实例名最多 ${MAX_INSTANCE_NAME_LENGTH} 个字符`);
      }
      if (name === target.name) return fail('实例名没有变化');
      if (list.some((item) => item.name === name)) {
        return fail(`已经有同名的${INSTANCE_KIND_LABELS[op.kind]}实例「${name}」`);
      }
      const next = withInstances(
        scene,
        op.kind,
        list.map((item) => (item.id === op.id ? { ...item, name } : item)),
      );
      return success({
        ...next,
        highlight: null,
        operation: operationMeta('instance:rename', op.id),
        description: `把${INSTANCE_KIND_LABELS[op.kind]}实例 ${tag(target.name)} 重命名为 ${tag(name)}。`,
        callReturn: null,
      });
    }

    /* ------------------------------ 数组 ------------------------------ */

    case 'array:set': {
      const instance = findArray(scene, op.target);
      if (!instance) return fail(notFound('array'));
      const values = parseListInput(op.values);
      if (values.length === 0) {
        return fail('请输入至少一个元素，可用逗号或空格分隔');
      }
      if (values.length > MAX_ARRAY_ITEMS) {
        return fail(`一次最多设置 ${MAX_ARRAY_ITEMS} 个元素`);
      }
      for (const value of values) {
        const error = validateValue(value);
        if (error) return fail(error);
      }
      let capacity = Math.max(instance.capacity, values.length);
      if (op.capacity !== undefined) {
        const capacityError = validateCapacity(op.capacity);
        if (capacityError) return fail(capacityError);
        if (op.capacity < values.length) {
          return fail(`容量不能小于元素个数 ${values.length}`);
        }
        capacity = op.capacity;
      }
      let seq = scene.seq;
      const items: ValueItem[] = values.map((value) => {
        const item = { id: `a${seq}`, value };
        seq += 1;
        return item;
      });
      return success({
        ...scene,
        seq,
        arrays: scene.arrays.map((item) =>
          item.id === instance.id ? { ...item, items, capacity } : item,
        ),
        highlight: null,
        operation: operationMeta('array:set', instance.id),
        description: `${tag(instance.name)} 设置数组为 ${formatValueList(values)}，共 ${
          items.length
        } 个元素，容量 ${capacity}。`,
        callReturn: null,
      });
    }

    case 'array:capacity': {
      const instance = findArray(scene, op.target);
      if (!instance) return fail(notFound('array'));
      const error = validateCapacity(op.capacity);
      if (error) return fail(error);
      if (op.capacity < instance.items.length) {
        return fail(`容量不能小于当前元素个数 ${instance.items.length}`);
      }
      if (op.capacity === instance.capacity) return fail('容量没有变化');
      const direction = op.capacity > instance.capacity ? '扩大' : '缩小';
      return success({
        ...scene,
        arrays: scene.arrays.map((item) =>
          item.id === instance.id ? { ...item, capacity: op.capacity } : item,
        ),
        highlight: null,
        operation: operationMeta('array:capacity', instance.id),
        description: `${tag(instance.name)} 把数组容量从 ${instance.capacity} ${direction}到 ${
          op.capacity
        }，当前 ${instance.items.length} 个元素。`,
        callReturn: null,
      });
    }

    case 'array:append': {
      const instance = findArray(scene, op.target);
      if (!instance) return fail(notFound('array'));
      const valueError = validateValue(op.value);
      if (valueError) return fail(valueError);
      if (instance.items.length >= instance.capacity) {
        return fail(
          `${tag(instance.name)} 数组已满（${instance.items.length} / ${instance.capacity}），请先删除元素或扩大容量`,
        );
      }
      const value = op.value.trim();
      const item: ValueItem = { id: `a${scene.seq}`, value };
      const items = [...instance.items, item];
      return success({
        ...scene,
        seq: scene.seq + 1,
        arrays: scene.arrays.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: highlightOf('array', instance.id, [item.id]),
        operation: operationMeta('array:append', instance.id),
        description: `${tag(instance.name)} 在末尾（索引 ${items.length - 1}）追加元素 ${quote(
          value,
        )}，数组长度变为 ${items.length} / 容量 ${instance.capacity}。`,
        callReturn: null,
      });
    }

    case 'array:insert': {
      const instance = findArray(scene, op.target);
      if (!instance) return fail(notFound('array'));
      const error = validateIndex(op.index, instance.items.length, true);
      if (error) return fail(error);
      const valueError = validateValue(op.value);
      if (valueError) return fail(valueError);
      if (instance.items.length >= instance.capacity) {
        return fail(
          `${tag(instance.name)} 数组已满（${instance.items.length} / ${instance.capacity}），请先删除元素或扩大容量`,
        );
      }
      const value = op.value.trim();
      const item: ValueItem = { id: `a${scene.seq}`, value };
      const items = [
        ...instance.items.slice(0, op.index),
        item,
        ...instance.items.slice(op.index),
      ];
      const shifted = instance.items.length - op.index;
      const detail =
        shifted > 0
          ? `容量检查通过（${instance.items.length} / ${instance.capacity}），把索引 ${op.index} 之后的 ${shifted} 个元素整体右移一格`
          : `容量检查通过（${instance.items.length} / ${instance.capacity}），直接在末尾放入`;
      return success({
        ...scene,
        seq: scene.seq + 1,
        arrays: scene.arrays.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: highlightOf('array', instance.id, [item.id]),
        operation: operationMeta('array:insert', instance.id),
        description: `${tag(instance.name)} 在索引 ${op.index} 处插入元素 ${quote(value)}：${detail}，数组长度变为 ${
          items.length
        }。`,
        callReturn: null,
      });
    }

    case 'array:delete': {
      const instance = findArray(scene, op.target);
      if (!instance) return fail(notFound('array'));
      const error = validateIndex(op.index, instance.items.length, false);
      if (error) return fail(error);
      const removed = instance.items[op.index];
      if (!removed) return fail('索引超出范围');
      const items = instance.items.filter((_, index) => index !== op.index);
      const shifted = items.length - op.index;
      return success({
        ...scene,
        arrays: scene.arrays.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: null,
        operation: operationMeta('array:delete', instance.id),
        description:
          shifted > 0
            ? `${tag(instance.name)} 删除索引 ${op.index} 处的元素 ${quote(removed.value)}，后面的 ${shifted} 个元素依次左移一格，数组长度变为 ${items.length}。`
            : `${tag(instance.name)} 删除索引 ${op.index} 处的元素 ${quote(removed.value)}，数组长度变为 ${items.length}。`,
        callReturn: null,
      });
    }

    case 'array:update': {
      const instance = findArray(scene, op.target);
      if (!instance) return fail(notFound('array'));
      const error = validateIndex(op.index, instance.items.length, false);
      if (error) return fail(error);
      const valueError = validateValue(op.value);
      if (valueError) return fail(valueError);
      const current = instance.items[op.index];
      if (!current) return fail('索引超出范围');
      const value = op.value.trim();
      const items = instance.items.map((item, index) =>
        index === op.index ? { ...item, value } : item,
      );
      return success({
        ...scene,
        arrays: scene.arrays.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: highlightOf('array', instance.id, [current.id]),
        operation: operationMeta('array:update', instance.id),
        description: `${tag(instance.name)} 把索引 ${op.index} 处的元素 ${quote(current.value)} 修改为 ${quote(
          value,
        )}，位置保持不变。`,
        callReturn: null,
      });
    }

    case 'array:swap': {
      const instance = findArray(scene, op.target);
      if (!instance) return fail(notFound('array'));
      const errorI = validateIndex(op.i, instance.items.length, false);
      if (errorI) return fail(errorI);
      const errorJ = validateIndex(op.j, instance.items.length, false);
      if (errorJ) return fail(errorJ);
      if (op.i === op.j) return fail('两个索引相同，无需交换');
      const a = instance.items[op.i];
      const b = instance.items[op.j];
      if (!a || !b) return fail('索引超出范围');
      const items = instance.items.map((item, index) => {
        if (index === op.i) return b;
        if (index === op.j) return a;
        return item;
      });
      return success({
        ...scene,
        arrays: scene.arrays.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: highlightOf('array', instance.id, [a.id, b.id]),
        operation: operationMeta('array:swap', instance.id),
        description: `${tag(instance.name)} 交换索引 ${op.i}（${quote(a.value)}）与索引 ${op.j}（${quote(
          b.value,
        )}）：先把两个元素抬出数组，再移动到对方的位置。`,
        callReturn: null,
      });
    }

    /* ------------------------------ 二维数组 ------------------------------ */

    case 'matrix:set': {
      const instance = findMatrix(scene, op.target);
      if (!instance) return fail(notFound('matrix'));
      const sizeError = validateMatrixSize(op.rows, op.cols);
      if (sizeError) return fail(sizeError);
      const values = parseListInput(op.values);
      const total = op.rows * op.cols;
      if (values.length > total) {
        return fail(`${op.rows} 行 × ${op.cols} 列最多 ${total} 个值`);
      }
      for (const value of values) {
        if (Array.from(value).length > MAX_VALUE_LENGTH) {
          return fail(`每个值最多 ${MAX_VALUE_LENGTH} 个字符`);
        }
      }
      let seq = scene.seq;
      const cells: MatrixCell[] = Array.from({ length: total }, (_, index) => ({
        id: `m${seq++}`,
        value: values[index] ?? '',
      }));
      return success({
        ...scene,
        seq,
        matrices: scene.matrices.map((entry) =>
          entry.id === instance.id ? { ...entry, rows: op.rows, cols: op.cols, cells } : entry,
        ),
        highlight: null,
        operation: operationMeta('matrix:set', instance.id),
        description: `${tag(instance.name)} 把二维数组设为 ${op.rows} 行 × ${op.cols} 列，共 ${total} 格。按行存储：${cellLabel(
          0,
          0,
        )} 的地址是 ${matrixAddress(0, 0, op.cols)}，${cellLabel(1, 0)} 的地址是 ${matrixAddress(
          1,
          0,
          op.cols,
        )}。`,
        callReturn: null,
      });
    }

    case 'matrix:update': {
      const instance = findMatrix(scene, op.target);
      if (!instance) return fail(notFound('matrix'));
      if (instance.rows === 0 || instance.cols === 0) return fail('数组还是空的，请先设置行列');
      const cellError = validateMatrixCell(op.row, op.col, instance.rows, instance.cols);
      if (cellError) return fail(cellError);
      const value = op.value.trim();
      if (!value) return fail('单元格的值不能为空');
      if (Array.from(value).length > MAX_VALUE_LENGTH) {
        return fail(`单元格的值最多 ${MAX_VALUE_LENGTH} 个字符`);
      }
      const index = op.row * instance.cols + op.col;
      const target = instance.cells[index];
      if (!target) return fail('单元格不存在');
      const cells = instance.cells.map((cell, position) =>
        position === index ? { ...cell, value } : cell,
      );
      return success({
        ...scene,
        matrices: scene.matrices.map((entry) =>
          entry.id === instance.id ? { ...entry, cells } : entry,
        ),
        highlight: highlightOf('matrix', instance.id, [target.id]),
        operation: operationMeta('matrix:update', instance.id),
        description: `${tag(instance.name)} 把 ${cellLabel(op.row, op.col)} 从 ${quote(
          target.value || '空',
        )} 改成 ${quote(value)}：还是同一格，地址 ${matrixAddress(
          op.row,
          op.col,
          instance.cols,
        )} 不变。`,
        callReturn: null,
      });
    }

    case 'matrix:insertRow': {
      const instance = findMatrix(scene, op.target);
      if (!instance) return fail(notFound('matrix'));
      if (instance.rows === 0) return fail('数组还是空的，请先设置行列');
      if (!Number.isInteger(op.row) || op.row < 0 || op.row > instance.rows) {
        return fail(`插入位置需在 0 到 ${instance.rows} 之间`);
      }
      if (instance.rows >= MAX_MATRIX_ROWS) return fail(`行数最多 ${MAX_MATRIX_ROWS}`);
      let seq = scene.seq;
      const fresh: MatrixCell[] = Array.from({ length: instance.cols }, () => ({
        id: `m${seq++}`,
        value: '',
      }));
      const at = op.row * instance.cols;
      const cells = [...instance.cells.slice(0, at), ...fresh, ...instance.cells.slice(at)];
      const rows = instance.rows + 1;
      return success({
        ...scene,
        seq,
        matrices: scene.matrices.map((entry) =>
          entry.id === instance.id ? { ...entry, rows, cells } : entry,
        ),
        highlight: highlightOf('matrix', instance.id, fresh.map((cell) => cell.id)),
        operation: operationMeta('matrix:insertRow', instance.id),
        description: `${tag(instance.name)} 在第 ${op.row} 行前插入一行（${instance.cols} 格），原来的第 ${op.row} 行及之后的行整体下移一行；现在共 ${rows} 行。`,
        callReturn: null,
      });
    }

    case 'matrix:deleteRow': {
      const instance = findMatrix(scene, op.target);
      if (!instance) return fail(notFound('matrix'));
      if (instance.rows === 0) return fail('数组还是空的，请先设置行列');
      if (instance.rows <= 1) return fail('至少保留一行');
      if (!Number.isInteger(op.row) || op.row < 0 || op.row >= instance.rows) {
        return fail(`行号需在 0 到 ${instance.rows - 1} 之间`);
      }
      const at = op.row * instance.cols;
      const cells = [
        ...instance.cells.slice(0, at),
        ...instance.cells.slice(at + instance.cols),
      ];
      const rows = instance.rows - 1;
      return success({
        ...scene,
        matrices: scene.matrices.map((entry) =>
          entry.id === instance.id ? { ...entry, rows, cells } : entry,
        ),
        highlight: null,
        operation: operationMeta('matrix:deleteRow', instance.id),
        description: `${tag(instance.name)} 删除第 ${op.row} 行（${instance.cols} 格），后面的行整体上移一行；现在共 ${rows} 行。`,
        callReturn: null,
      });
    }

    case 'matrix:insertCol': {
      const instance = findMatrix(scene, op.target);
      if (!instance) return fail(notFound('matrix'));
      if (instance.cols === 0) return fail('数组还是空的，请先设置行列');
      if (!Number.isInteger(op.col) || op.col < 0 || op.col > instance.cols) {
        return fail(`插入位置需在 0 到 ${instance.cols} 之间`);
      }
      if (instance.cols >= MAX_MATRIX_COLS) return fail(`列数最多 ${MAX_MATRIX_COLS}`);
      let seq = scene.seq;
      const cells: MatrixCell[] = [];
      const freshIds: string[] = [];
      for (let row = 0; row < instance.rows; row += 1) {
        const base = row * instance.cols;
        const rowCells = instance.cells.slice(base, base + instance.cols);
        const fresh: MatrixCell = { id: `m${seq++}`, value: '' };
        freshIds.push(fresh.id);
        cells.push(...rowCells.slice(0, op.col), fresh, ...rowCells.slice(op.col));
      }
      const cols = instance.cols + 1;
      return success({
        ...scene,
        seq,
        matrices: scene.matrices.map((entry) =>
          entry.id === instance.id ? { ...entry, cols, cells } : entry,
        ),
        highlight: highlightOf('matrix', instance.id, freshIds),
        operation: operationMeta('matrix:insertCol', instance.id),
        description: `${tag(instance.name)} 在第 ${op.col} 列前插入一列（${instance.rows} 格），原来的第 ${op.col} 列及之后整体右移一列；现在共 ${cols} 列。`,
        callReturn: null,
      });
    }

    case 'matrix:deleteCol': {
      const instance = findMatrix(scene, op.target);
      if (!instance) return fail(notFound('matrix'));
      if (instance.cols === 0) return fail('数组还是空的，请先设置行列');
      if (instance.cols <= 1) return fail('至少保留一列');
      if (!Number.isInteger(op.col) || op.col < 0 || op.col >= instance.cols) {
        return fail(`列号需在 0 到 ${instance.cols - 1} 之间`);
      }
      const cells: MatrixCell[] = [];
      for (let row = 0; row < instance.rows; row += 1) {
        const base = row * instance.cols;
        const rowCells = instance.cells.slice(base, base + instance.cols);
        cells.push(...rowCells.filter((_, index) => index !== op.col));
      }
      const cols = instance.cols - 1;
      return success({
        ...scene,
        matrices: scene.matrices.map((entry) =>
          entry.id === instance.id ? { ...entry, cols, cells } : entry,
        ),
        highlight: null,
        operation: operationMeta('matrix:deleteCol', instance.id),
        description: `${tag(instance.name)} 删除第 ${op.col} 列（${instance.rows} 格），后面的列整体左移一列；现在共 ${cols} 列。`,
        callReturn: null,
      });
    }

    /* ------------------------------ 栈 ------------------------------ */

    case 'stack:push': {
      const instance = findStack(scene, op.target);
      if (!instance) return fail(notFound('stack'));
      const valueError = validateValue(op.value);
      if (valueError) return fail(valueError);
      if (instance.items.length >= MAX_STACK_ITEMS) {
        return fail(`栈最多支持 ${MAX_STACK_ITEMS} 个元素`);
      }
      const value = op.value.trim();
      const item: ValueItem = { id: `s${scene.seq}`, value };
      const items = [...instance.items, item];
      return success({
        ...scene,
        seq: scene.seq + 1,
        stacks: scene.stacks.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: highlightOf('stack', instance.id, [item.id]),
        operation: operationMeta('stack:push', instance.id),
        description: `${tag(instance.name)} 把元素 ${quote(value)} 压入栈顶，栈深度变为 ${items.length}。`,
        callReturn: null,
      });
    }

    case 'stack:pop': {
      const instance = findStack(scene, op.target);
      if (!instance) return fail(notFound('stack'));
      const top = instance.items[instance.items.length - 1];
      if (!top) return fail(`${tag(instance.name)} 栈为空，无法执行 pop`);
      const items = instance.items.slice(0, -1);
      return success({
        ...scene,
        stacks: scene.stacks.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: null,
        operation: operationMeta('stack:pop', instance.id),
        description: `${tag(instance.name)} 弹出栈顶元素 ${quote(top.value)}，栈深度变为 ${items.length}。`,
        callReturn: null,
      });
    }

    case 'stack:peek': {
      const instance = findStack(scene, op.target);
      if (!instance) return fail(notFound('stack'));
      const top = instance.items[instance.items.length - 1];
      if (!top) return fail(`${tag(instance.name)} 栈为空，无法执行 peek`);
      return success({
        ...scene,
        highlight: highlightOf('stack', instance.id, [top.id], '栈顶元素'),
        operation: operationMeta('stack:peek', instance.id),
        description: `${tag(instance.name)} 查看栈顶元素 ${quote(top.value)}，栈内容保持不变。`,
        callReturn: null,
      });
    }

    /* ------------------------------ 队列 ------------------------------ */

    case 'queue:configure': {
      const instance = findQueue(scene, op.target);
      if (!instance) return fail(notFound('queue'));
      if (!QUEUE_KINDS.has(op.kind)) return fail('未知的队列类型');
      let capacity = instance.capacity;
      if (op.kind === 'circular') {
        const wanted =
          op.capacity ??
          Math.max(instance.capacity, instance.items.length, DEFAULT_QUEUE_CAPACITY);
        if (!Number.isInteger(wanted)) return fail('请输入有效的整数容量');
        if (wanted < MIN_CIRCULAR_CAPACITY || wanted > MAX_CIRCULAR_CAPACITY) {
          return fail(`循环队列容量需在 ${MIN_CIRCULAR_CAPACITY} 到 ${MAX_CIRCULAR_CAPACITY} 之间`);
        }
        if (wanted < instance.items.length) {
          return fail(`容量不能小于当前队列长度 ${instance.items.length}`);
        }
        capacity = wanted;
      }
      if (op.kind === instance.kind && capacity === instance.capacity) {
        return fail('队列类型没有变化');
      }
      const label = QUEUE_KIND_LABELS[op.kind];
      const description =
        op.kind === 'circular'
          ? `${tag(instance.name)} 切换为${label}，容量 ${capacity}，队首回到槽位 0。`
          : op.kind === 'deque'
            ? `${tag(instance.name)} 切换为${label}：队首和队尾都可以入队、出队。`
            : `${tag(instance.name)} 切换为${label}：只能从队尾入队、从队首出队。`;
      return success({
        ...scene,
        queues: scene.queues.map((entry) =>
          entry.id === instance.id
            ? { ...entry, kind: op.kind, capacity, head: 0 }
            : entry,
        ),
        highlight: null,
        operation: operationMeta('queue:configure', instance.id),
        description,
        callReturn: null,
      });
    }

    case 'queue:enqueue': {
      const instance = findQueue(scene, op.target);
      if (!instance) return fail(notFound('queue'));
      const valueError = validateValue(op.value);
      if (valueError) return fail(valueError);
      const circular = instance.kind === 'circular';
      if (circular && instance.items.length >= instance.capacity) {
        return fail(
          `${tag(instance.name)} 循环队列已满（${instance.items.length} / ${instance.capacity}），请先出队`,
        );
      }
      if (!circular && instance.items.length >= MAX_QUEUE_ITEMS) {
        return fail(`队列最多支持 ${MAX_QUEUE_ITEMS} 个元素`);
      }
      const value = op.value.trim();
      const item: ValueItem = { id: `q${scene.seq}`, value };
      const items = [...instance.items, item];
      const slot = queueSlotOf(instance.kind, instance.capacity, instance.head, items.length - 1);
      return success({
        ...scene,
        seq: scene.seq + 1,
        queues: scene.queues.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: highlightOf('queue', instance.id, [item.id]),
        operation: operationMeta('queue:enqueue', instance.id),
        description: circular
          ? `${tag(instance.name)} 把元素 ${quote(value)} 加入队尾（槽位 ${slot}），队列长度变为 ${items.length} / 容量 ${instance.capacity}。`
          : `${tag(instance.name)} 把元素 ${quote(value)} 加入队尾，队列长度变为 ${items.length}。`,
        callReturn: null,
      });
    }

    case 'queue:dequeue': {
      const instance = findQueue(scene, op.target);
      if (!instance) return fail(notFound('queue'));
      const front = instance.items[0];
      if (!front) return fail(`${tag(instance.name)} 队列为空，无法执行 dequeue`);
      const items = instance.items.slice(1);
      const circular = instance.kind === 'circular';
      const head = circular
        ? items.length === 0
          ? 0
          : (instance.head + 1) % instance.capacity
        : 0;
      return success({
        ...scene,
        queues: scene.queues.map((entry) =>
          entry.id === instance.id ? { ...entry, items, head } : entry,
        ),
        highlight: null,
        operation: operationMeta('queue:dequeue', instance.id),
        description: circular
          ? `${tag(instance.name)} 从队首（槽位 ${instance.head}）移除元素 ${quote(front.value)}，队首移动到槽位 ${head}，队列长度变为 ${items.length} / 容量 ${instance.capacity}。`
          : `${tag(instance.name)} 从队首移除元素 ${quote(front.value)}，队列长度变为 ${items.length}。`,
        callReturn: null,
      });
    }

    case 'queue:pushFront': {
      const instance = findQueue(scene, op.target);
      if (!instance) return fail(notFound('queue'));
      if (instance.kind !== 'deque') {
        return fail('只有双向队列支持队首入队，请先切换队列类型');
      }
      const valueError = validateValue(op.value);
      if (valueError) return fail(valueError);
      if (instance.items.length >= MAX_QUEUE_ITEMS) {
        return fail(`队列最多支持 ${MAX_QUEUE_ITEMS} 个元素`);
      }
      const value = op.value.trim();
      const item: ValueItem = { id: `q${scene.seq}`, value };
      const items = [item, ...instance.items];
      return success({
        ...scene,
        seq: scene.seq + 1,
        queues: scene.queues.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: highlightOf('queue', instance.id, [item.id]),
        operation: operationMeta('queue:pushFront', instance.id),
        description: `${tag(instance.name)} 把元素 ${quote(value)} 加入队首，队列长度变为 ${items.length}。`,
        callReturn: null,
      });
    }

    case 'queue:popBack': {
      const instance = findQueue(scene, op.target);
      if (!instance) return fail(notFound('queue'));
      if (instance.kind !== 'deque') {
        return fail('只有双向队列支持队尾出队，请先切换队列类型');
      }
      const back = instance.items[instance.items.length - 1];
      if (!back) return fail(`${tag(instance.name)} 队列为空，无法执行 popBack`);
      const items = instance.items.slice(0, -1);
      return success({
        ...scene,
        queues: scene.queues.map((entry) =>
          entry.id === instance.id ? { ...entry, items } : entry,
        ),
        highlight: null,
        operation: operationMeta('queue:popBack', instance.id),
        description: `${tag(instance.name)} 从队尾移除元素 ${quote(back.value)}，队列长度变为 ${items.length}。`,
        callReturn: null,
      });
    }

    /* ------------------------------ 树 ------------------------------ */

    case 'tree:set': {
      const instance = findTree(scene, op.target);
      if (!instance) return fail(notFound('tree'));
      const parsed = parseLevelOrder(op.values);
      if (!parsed.ok) return fail(parsed.error);
      const built = buildTreeFromLevelOrder(parsed.slots, scene.seq);
      return success({
        ...scene,
        seq: built.nextSeq,
        trees: scene.trees.map((entry) =>
          entry.id === instance.id ? { ...entry, nodes: built.nodes } : entry,
        ),
        highlight: null,
        operation: operationMeta('tree:set', instance.id),
        description: `${tag(instance.name)} 按层序设置二叉树，共 ${built.nodes.length} 个节点。`,
        callReturn: null,
      });
    }

    case 'tree:insert': {
      const instance = findTree(scene, op.target);
      if (!instance) return fail(notFound('tree'));
      const typed = op.value.trim();
      if (typed.length > MAX_VALUE_LENGTH) return fail(`节点值最多 ${MAX_VALUE_LENGTH} 个字符`);
      if (instance.nodes.length === 0) {
        if (!typed) return fail('树为空，请填写根节点的值');
        const root: TreeNode = {
          id: `t${scene.seq}`,
          value: typed,
          parentId: null,
          leftId: null,
          rightId: null,
        };
        return success({
          ...scene,
          seq: scene.seq + 1,
          trees: scene.trees.map((entry) =>
            entry.id === instance.id ? { ...entry, nodes: [root] } : entry,
          ),
          highlight: highlightOf('tree', instance.id, [root.id]),
          operation: operationMeta('tree:insert', instance.id),
          description: `${tag(instance.name)} 树为空，插入根节点 ${quote(typed)}。`,
          callReturn: null,
        });
      }
      if (instance.nodes.length >= MAX_TREE_NODES) {
        return fail(`树最多支持 ${MAX_TREE_NODES} 个节点`);
      }

      const byId = treeMap(instance.nodes);
      let parent: TreeNode | undefined;
      let side: 'left' | 'right';
      let auto = false;
      if (op.parentId !== undefined || op.side !== undefined) {
        if (!op.parentId || !op.side) return fail('请同时选择父节点和左右位置');
        parent = byId.get(op.parentId);
        if (!parent) return fail('找不到指定的父节点');
        const occupied = op.side === 'left' ? parent.leftId : parent.rightId;
        if (occupied) {
          return fail(
            `${describeTreeNode(instance.nodes, parent)} 的${op.side === 'left' ? '左' : '右'}子位置已有节点`,
          );
        }
        side = op.side;
      } else {
        const slot = findFirstEmptySlot(instance.nodes);
        if (!slot) return fail('树已没有空位，无法继续插入');
        parent = byId.get(slot.parentId);
        if (!parent) return fail('找不到指定的父节点');
        side = slot.side;
        auto = true;
      }

      const depth = depthOf(instance.nodes, parent.id) + 1;
      if (depth > MAX_TREE_DEPTH) {
        return fail(`树的最大深度为 ${MAX_TREE_DEPTH} 层`);
      }

      // 用户没填值时按位置自动命名：根节点的子节点叫 L / R，更深一层依次是 L1 / R1、L2 / R2…
      const value = typed || defaultNodeName(side, depth);
      const node: TreeNode = {
        id: `t${scene.seq}`,
        value,
        parentId: parent.id,
        leftId: null,
        rightId: null,
      };
      const nodes = instance.nodes
        .map((item) =>
          item.id === parent.id
            ? { ...item, ...(side === 'left' ? { leftId: node.id } : { rightId: node.id }) }
            : item,
        )
        .concat(node);
      const sideLabel = side === 'left' ? '左' : '右';
      return success({
        ...scene,
        seq: scene.seq + 1,
        trees: scene.trees.map((entry) =>
          entry.id === instance.id ? { ...entry, nodes } : entry,
        ),
        highlight: highlightOf('tree', instance.id, [node.id]),
        operation: operationMeta('tree:insert', instance.id),
        description: `${tag(instance.name)} ${auto ? '按层序找到第一个空位，' : ''}在 ${describeTreeNode(
          instance.nodes,
          parent,
        )} 的${sideLabel}子位置插入节点 ${quote(value)}${typed ? '' : '（未填写节点值，按位置自动命名）'}。`,
        callReturn: null,
      });
    }

    case 'tree:update': {
      const instance = findTree(scene, op.target);
      if (!instance) return fail(notFound('tree'));
      const node = treeMap(instance.nodes).get(op.nodeId);
      if (!node) return fail('找不到指定的节点');
      const valueError = validateValue(op.value);
      if (valueError) return fail(valueError);
      const value = op.value.trim();
      const nodes = instance.nodes.map((item) =>
        item.id === node.id ? { ...item, value } : item,
      );
      return success({
        ...scene,
        trees: scene.trees.map((entry) =>
          entry.id === instance.id ? { ...entry, nodes } : entry,
        ),
        highlight: highlightOf('tree', instance.id, [node.id]),
        operation: operationMeta('tree:update', instance.id),
        description: `${tag(instance.name)} 把 ${describeTreeNode(instance.nodes, node)} 的值修改为 ${quote(
          value,
        )}。`,
        callReturn: null,
      });
    }

    case 'tree:delete': {
      const instance = findTree(scene, op.target);
      if (!instance) return fail(notFound('tree'));
      const node = treeMap(instance.nodes).get(op.nodeId);
      if (!node) return fail('找不到指定的节点');
      if (node.leftId || node.rightId) {
        return fail(`节点 ${quote(node.value)} 还有子节点，只能先删除叶子节点`);
      }
      const nodes = instance.nodes
        .filter((item) => item.id !== node.id)
        .map((item) => {
          if (item.id !== node.parentId) return item;
          return {
            ...item,
            leftId: item.leftId === node.id ? null : item.leftId,
            rightId: item.rightId === node.id ? null : item.rightId,
          };
        });
      return success({
        ...scene,
        trees: scene.trees.map((entry) =>
          entry.id === instance.id ? { ...entry, nodes } : entry,
        ),
        highlight: null,
        operation: operationMeta('tree:delete', instance.id),
        description: `${tag(instance.name)} 删除叶子节点 ${quote(node.value)}，树剩余 ${nodes.length} 个节点。`,
        callReturn: null,
      });
    }

    /* ------------------------------ 图 ------------------------------ */

    case 'graph:addNode': {
      const instance = findGraph(scene, op.target);
      if (!instance) return fail(notFound('graph'));
      const valueError = validateValue(op.value, '顶点值');
      if (valueError) return fail(valueError);
      if (instance.nodes.length >= MAX_GRAPH_NODES) {
        return fail(`图最多支持 ${MAX_GRAPH_NODES} 个顶点`);
      }
      const value = op.value.trim();
      const node: GraphNode = { id: `g${scene.seq}`, value };
      const nodes = [...instance.nodes, node];
      return success({
        ...scene,
        seq: scene.seq + 1,
        graphs: scene.graphs.map((entry) =>
          entry.id === instance.id ? { ...entry, nodes } : entry,
        ),
        highlight: highlightOf('graph', instance.id, [node.id]),
        operation: operationMeta('graph:addNode', instance.id),
        description: `${tag(instance.name)} 添加顶点 ${quote(value)}，图共有 ${nodes.length} 个顶点。`,
        callReturn: null,
      });
    }

    case 'graph:addNodes': {
      const instance = findGraph(scene, op.target);
      if (!instance) return fail(notFound('graph'));
      const values = parseListInput(op.values);
      if (values.length === 0) return fail('请输入至少一个顶点，可用逗号或空格分隔');
      if (instance.nodes.length + values.length > MAX_GRAPH_NODES) {
        return fail(
          `图最多支持 ${MAX_GRAPH_NODES} 个顶点，现在已有 ${instance.nodes.length} 个，最多还能加 ${Math.max(
            MAX_GRAPH_NODES - instance.nodes.length,
            0,
          )} 个`,
        );
      }
      for (const value of values) {
        const error = validateValue(value, '顶点值');
        if (error) return fail(error);
      }
      let seq = scene.seq;
      const added: GraphNode[] = values.map((value) => ({ id: `g${seq++}`, value }));
      const nodes = [...instance.nodes, ...added];
      return success({
        ...scene,
        seq,
        graphs: scene.graphs.map((entry) =>
          entry.id === instance.id ? { ...entry, nodes } : entry,
        ),
        highlight: highlightOf('graph', instance.id, added.map((node) => node.id)),
        operation: operationMeta('graph:addNodes', instance.id),
        description:
          values.length === 1
            ? `${tag(instance.name)} 添加顶点 ${quote(values[0]!)}，图共有 ${nodes.length} 个顶点。`
            : `${tag(instance.name)} 一次性添加 ${values.length} 个顶点 ${values
                .map((value) => quote(value))
                .join('、')}，图共有 ${nodes.length} 个顶点。`,
        callReturn: null,
      });
    }

    case 'graph:removeNode': {
      const instance = findGraph(scene, op.target);
      if (!instance) return fail(notFound('graph'));
      const node = instance.nodes.find((item) => item.id === op.nodeId);
      if (!node) return fail('找不到指定的顶点');
      const nodes = instance.nodes.filter((item) => item.id !== node.id);
      const edges = instance.edges.filter(
        (edge) => edge.from !== node.id && edge.to !== node.id,
      );
      const removedEdges = instance.edges.length - edges.length;
      return success({
        ...scene,
        graphs: scene.graphs.map((entry) =>
          entry.id === instance.id ? { ...entry, nodes, edges } : entry,
        ),
        highlight: null,
        operation: operationMeta('graph:removeNode', instance.id),
        description: `${tag(instance.name)} 删除顶点 ${quote(node.value)}${
          removedEdges > 0 ? `，同时移除 ${removedEdges} 条关联的边` : ''
        }，图剩余 ${nodes.length} 个顶点。`,
        callReturn: null,
      });
    }

    case 'graph:addEdge': {
      const instance = findGraph(scene, op.target);
      if (!instance) return fail(notFound('graph'));
      const from = instance.nodes.find((item) => item.id === op.from);
      const to = instance.nodes.find((item) => item.id === op.to);
      if (!from || !to) return fail('请选择两个已存在的顶点');
      if (from.id === to.id) return fail('不能连接同一个顶点');
      if (instance.edges.length >= MAX_GRAPH_EDGES) {
        return fail(`图最多支持 ${MAX_GRAPH_EDGES} 条边`);
      }
      if (findEdge(instance.edges, from.id, to.id, op.directed)) {
        return fail('这两个顶点之间已存在相同的边');
      }
      const edge: GraphEdge = {
        id: `e${scene.seq}`,
        from: from.id,
        to: to.id,
        directed: op.directed,
      };
      const edges = [...instance.edges, edge];
      return success({
        ...scene,
        seq: scene.seq + 1,
        graphs: scene.graphs.map((entry) =>
          entry.id === instance.id ? { ...entry, edges } : entry,
        ),
        highlight: highlightOf('graph', instance.id, [edge.id]),
        operation: operationMeta('graph:addEdge', instance.id),
        description: `${tag(instance.name)} 添加${op.directed ? '有向' : '无向'}边 ${quote(from.value)} ${
          op.directed ? '→' : '—'
        } ${quote(to.value)}，图共有 ${edges.length} 条边。`,
        callReturn: null,
      });
    }

    case 'graph:removeEdge': {
      const instance = findGraph(scene, op.target);
      if (!instance) return fail(notFound('graph'));
      const edge = instance.edges.find((item) => item.id === op.edgeId);
      if (!edge) return fail('找不到指定的边');
      const values = new Map(instance.nodes.map((node) => [node.id, node.value]));
      const edges = instance.edges.filter((item) => item.id !== edge.id);
      return success({
        ...scene,
        graphs: scene.graphs.map((entry) =>
          entry.id === instance.id ? { ...entry, edges } : entry,
        ),
        highlight: null,
        operation: operationMeta('graph:removeEdge', instance.id),
        description: `${tag(instance.name)} 删除${edge.directed ? '有向' : '无向'}边 ${quote(
          values.get(edge.from) ?? '?',
        )} ${edge.directed ? '→' : '—'} ${quote(values.get(edge.to) ?? '?')}，图剩余 ${
          edges.length
        } 条边。`,
        callReturn: null,
      });
    }

    /* ------------------------------ 调用栈与递归 ------------------------------ */

    case 'call:call': {
      const fn = op.fn.trim();
      if (!fn) return fail('请输入函数名');
      if (Array.from(fn).length > MAX_FUNCTION_NAME_LENGTH) {
        return fail(`函数名最多 ${MAX_FUNCTION_NAME_LENGTH} 个字符`);
      }
      const args = op.args.map((arg) => arg.trim()).filter((arg) => arg.length > 0);
      if (args.length > MAX_ARGS) return fail(`参数最多 ${MAX_ARGS} 个`);
      for (const arg of args) {
        if (Array.from(arg).length > MAX_ARG_LENGTH) {
          return fail(`每个参数最多 ${MAX_ARG_LENGTH} 个字符`);
        }
      }
      if (scene.callStack.some((frame) => frame.exec !== undefined)) {
        return fail('当前正在进行递归，请使用「推进一步」继续');
      }
      if (scene.callStack.length >= MAX_CALL_DEPTH) {
        return fail(`调用栈最深支持 ${MAX_CALL_DEPTH} 层，请先执行 return`);
      }
      const frame: CallFrame = {
        id: `c${scene.seq}`,
        fn,
        args,
        depth: scene.callStack.length + 1,
      };
      const callStack = [...scene.callStack, frame];
      return success({
        ...scene,
        seq: scene.seq + 1,
        callStack,
        highlight: { area: 'call', instanceId: null, ids: [frame.id], note: '新的调用帧' },
        operation: operationMeta('call:call'),
        description: `调用函数 ${formatCall(frame)}，新的调用帧压入栈顶，当前深度 ${callStack.length}。`,
        callReturn: null,
      });
    }

    case 'call:return': {
      const top = scene.callStack[scene.callStack.length - 1];
      if (!top) return fail('调用栈为空，没有可返回的函数');
      if (top.exec !== undefined) {
        return fail('当前正在进行递归，请使用「推进一步」继续');
      }
      const value = op.value.trim();
      const returnValue = value.length > 0 ? value : null;
      if (returnValue && Array.from(returnValue).length > MAX_VALUE_LENGTH) {
        return fail(`返回值最多 ${MAX_VALUE_LENGTH} 个字符`);
      }
      const callStack = scene.callStack.slice(0, -1);
      const parent = callStack[callStack.length - 1];
      const outcome =
        returnValue === null
          ? `${formatCall(top)} 执行结束（无返回值）`
          : `${formatCall(top)} 返回 ${quote(returnValue)}`;
      const destination = parent ? `，回到 ${formatCall(parent)} 继续执行` : '，调用栈清空，回到主程序';
      return success({
        ...scene,
        callStack,
        highlight: parent
          ? { area: 'call', instanceId: null, ids: [parent.id], note: '返回后继续执行' }
          : null,
        operation: operationMeta('call:return'),
        description: `${outcome}${destination}。当前调用深度 ${callStack.length}。`,
        callReturn: { frameId: top.id, fn: top.fn, value: returnValue },
      });
    }

    case 'recursion:define': {
      const error = validateRecursionPlan(op.plan);
      if (error) return fail(error);
      if (scene.callStack.length > 0) {
        return fail('调用栈不为空，请先让所有函数返回再修改递归定义');
      }
      const plan = normalizePlan(op.plan);
      return success({
        ...scene,
        recursionPlan: plan,
        callCount: 0,
        returnLog: [],
        heap: {},
        highlight: null,
        operation: operationMeta('recursion:define'),
        description: describePlan(plan),
        callReturn: null,
      });
    }

    case 'recursion:start': {
      const plan = scene.recursionPlan;
      if (!plan) return fail('请先定义递归函数（函数名 + 变量 + 执行顺序）');
      if (scene.callStack.length > 0) return fail('调用栈不为空，请先让所有函数返回');
      const heap: Record<string, Primitive[]> = {};
      let frame: CallFrame;
      try {
        frame = createRecursionFrame(
          plan,
          { id: `c${scene.seq}`, ordinal: 1, depth: 1 },
          heap,
          { n: 1 },
        );
      } catch (error) {
        return fail((error as Error).message);
      }
      return success({
        ...scene,
        seq: scene.seq + 1,
        callCount: 1,
        returnLog: [],
        heap,
        callStack: [frame],
        highlight: { area: 'call', instanceId: null, ids: [frame.id], note: '第 1 次调用入栈' },
        operation: operationMeta('recursion:start'),
        description: `开始递归：第 1 次调用 ${plan.fn}() 入栈（深度 1），参数 ${Object.entries(
          frame.vars ?? {},
        )
          .filter(([name]) => plan.vars.some((item) => item.name === name && item.isParam))
          .map(([name, value]) => `${name} = ${displayRuntimeValue(value, heap)}`)
          .join('、')}。${hintOf(plan, frame)}`,
        callReturn: null,
      });
    }

    case 'recursion:step': {
      const plan = scene.recursionPlan;
      const top = scene.callStack[scene.callStack.length - 1];
      if (!plan || !top || !top.exec) {
        return fail('当前没有进行中的递归，请先定义递归函数并点击「开始递归」');
      }
      if (top.ended) return fail('这一层已经手动结束了，请点击「执行返回」让它出栈');

      const frames = cloneFrames(scene.callStack);
      const heap = cloneHeap(scene.heap);
      let current = frames[frames.length - 1]!;
      const exec = current.exec!;
      const items = resolveItems(plan, exec.path);
      const item = items[exec.index];
      const seq: SeqRef = { n: nextHeapSeq(heap) };

      if (!item) {
        if (exec.path.length === 0) {
          return fail('这一层已经没有要执行的步骤了，请点击「执行返回」让它出栈');
        }
        const loopId = exec.path[exec.path.length - 1]!;
        const loop = exec.loops[loopId]!;
        const parentPath = exec.path.slice(0, -1);
        const parentItems = resolveItems(plan, parentPath);
        const loopItem = parentItems.find((entry) => entry.id === loopId);
        const varName = loopItem?.kind === 'loop' ? loopItem.varName : 'i';
        const next = loop.i + 1;
        if (next < loop.to) {
          current = {
            ...current,
            vars: { ...current.vars, [varName]: next },
            exec: { ...exec, index: 0, line: 0, loops: { ...exec.loops, [loopId]: { ...loop, i: next } } },
          };
          frames[frames.length - 1] = current;
          return success({
            ...scene,
            callStack: frames,
            heap,
            highlight: { area: 'call', instanceId: null, ids: [current.id], note: `${varName} = ${next}` },
            operation: operationMeta('recursion:step'),
            description: `${frameName(current)}：${varName} = ${next}（第 ${
              next - loop.from + 1
            } 轮 / 共 ${loop.to - loop.from} 轮），继续执行循环体。`,
            callReturn: null,
          });
        }
        const loopIndex = parentItems.findIndex((entry) => entry.id === loopId);
        current = {
          ...current,
          exec: {
            path: parentPath,
            index: loopIndex + 1,
            line: 0,
            loops: { ...exec.loops, [loopId]: { ...loop, i: loop.to } },
            waiting: false,
          },
        };
        frames[frames.length - 1] = current;
        return success({
          ...scene,
          callStack: frames,
          heap,
          highlight: { area: 'call', instanceId: null, ids: [current.id], note: '循环结束' },
          operation: operationMeta('recursion:step'),
          description: `${frameName(current)}：${varName} 走完 ${loop.from} → ${
            loop.to - 1
          }（共 ${loop.to - loop.from} 轮），退出循环。`,
          callReturn: null,
        });
      }

      if (item.kind === 'block') {
        const lineIndex = exec.line;
        const source = item.code[lineIndex] ?? '';
        let detail: string;
        try {
          detail = applyStatement(parseStatement(source), mutationCtx(current, heap));
        } catch (error) {
          return fail(`${item.label} 第 ${lineIndex + 1} 行：${(error as Error).message}`);
        }
        const blockDone = lineIndex + 1 >= item.code.length;
        current = {
          ...current,
          exec: blockDone
            ? { ...exec, index: exec.index + 1, line: 0 }
            : { ...exec, line: lineIndex + 1 },
        };
        frames[frames.length - 1] = current;
        return success({
          ...scene,
          callStack: frames,
          heap,
          highlight: { area: 'call', instanceId: null, ids: [current.id], note: item.label },
          operation: operationMeta('recursion:step'),
          description: `${frameName(current)} · ${item.label} 第 ${lineIndex + 1} 行「${source}」→ ${detail}。${
            blockDone ? '这块执行完。' : ''
          }${hintOf(plan, current)}`,
          callReturn: null,
        });
      }

      if (item.kind === 'call') {
        const params = plan.vars.filter((entry) => entry.isParam);
        let args: RuntimeValue[];
        try {
          if (item.args.length !== params.length) {
            throw new Error(`${item.label} 需要 ${params.length} 个实参`);
          }
          args = item.args.map((arg) => evaluateArg(arg, current, heap));
          for (let index = 0; index < params.length; index += 1) {
            const typeError = checkParamValue(params[index]!, args[index]!);
            if (typeError) return fail(typeError);
          }
        } catch (error) {
          return fail(`${item.label}：${(error as Error).message}`);
        }
        if (scene.callStack.length >= MAX_CALL_DEPTH) {
          return fail(`递归超过最大深度 ${MAX_CALL_DEPTH} 层，请先结束这一层`);
        }
        const ordinal = scene.callCount + 1;
        const child = createRecursionFrame(
          plan,
          { id: `c${scene.seq}`, ordinal, depth: current.depth + 1, args },
          heap,
          seq,
        );
        current = { ...current, exec: { ...exec, index: exec.index + 1, line: 0 } };
        frames[frames.length - 1] = current;
        frames.push(child);
        return success({
          ...scene,
          seq: scene.seq + 1,
          callCount: ordinal,
          callStack: frames,
          heap,
          highlight: { area: 'call', instanceId: null, ids: [child.id], note: `第 ${ordinal} 次调用入栈` },
          operation: operationMeta('recursion:step'),
          description: `${frameName(current)}执行 ${item.label}：第 ${ordinal} 次调用入栈（深度 ${
            child.depth
          }），参数 ${params
            .map((param, index) => `${param.name} = ${displayRuntimeValue(args[index]!, heap)}`)
            .join('、')}。${hintOf(plan, child)}`,
          callReturn: null,
        });
      }

      // loop
      let from: Value;
      let to: Value;
      try {
        from = evalExpression(item.from, lookupOf(current, heap));
        to = evalExpression(item.to, lookupOf(current, heap));
      } catch (error) {
        return fail(`${item.label} 的循环范围算不出来：${(error as Error).message}`);
      }
      if (typeof from !== 'number' || typeof to !== 'number') {
        return fail(`${item.label} 的循环范围必须是数字`);
      }
      if (from >= to) {
        current = { ...current, exec: { ...exec, index: exec.index + 1, line: 0 } };
        frames[frames.length - 1] = current;
        return success({
          ...scene,
          callStack: frames,
          heap,
          highlight: { area: 'call', instanceId: null, ids: [current.id], note: item.label },
          operation: operationMeta('recursion:step'),
          description: `${frameName(current)}：${item.label} 的范围 ${from} < ${to} 不成立，整个循环跳过。${hintOf(
            plan,
            current,
          )}`,
          callReturn: null,
        });
      }
      current = {
        ...current,
        vars: { ...current.vars, [item.varName]: from },
        exec: {
          path: [...exec.path, item.id],
          index: 0,
          line: 0,
          loops: { ...exec.loops, [item.id]: { from, to, i: from } },
          waiting: false,
        },
      };
      frames[frames.length - 1] = current;
      return success({
        ...scene,
        callStack: frames,
        heap,
        highlight: { area: 'call', instanceId: null, ids: [current.id], note: `${item.varName} = ${from}` },
        operation: operationMeta('recursion:step'),
        description: `${frameName(current)} 进入 ${item.label}：${item.varName} 从 ${from} 到 ${
          to - 1
        }，共 ${to - from} 轮。`,
        callReturn: null,
      });
    }

    case 'recursion:end': {
      const plan = scene.recursionPlan;
      const top = scene.callStack[scene.callStack.length - 1];
      if (!plan || !top || !top.exec) return fail('当前没有进行中的递归');
      const raw = op.value.trim();
      if (raw.length > MAX_VALUE_LENGTH) return fail(`返回值最多 ${MAX_VALUE_LENGTH} 个字符`);
      return popFrame(
        scene,
        plan,
        top,
        raw.length > 0 ? raw : null,
        { phrase: '被手动结束', log: '手动结束' },
        'recursion:end',
      );
    }

    case 'recursion:return': {
      const plan = scene.recursionPlan;
      const top = scene.callStack[scene.callStack.length - 1];
      if (!plan || !top || !top.exec) return fail('当前没有进行中的递归');
      if (!isFrameFinished(plan, top.exec)) {
        return fail('这一层还有步骤没执行，请先「推进一步」；想立刻结束请用「结束这一层并返回」');
      }
      const raw = op.value.trim();
      if (raw.length > MAX_VALUE_LENGTH) return fail(`返回值最多 ${MAX_VALUE_LENGTH} 个字符`);
      return popFrame(
        scene,
        plan,
        top,
        raw.length > 0 ? raw : null,
        { phrase: '的步骤都执行完了', log: '步骤执行完' },
        'recursion:return',
      );
    }

    case 'note': {
      const text = op.text.trim();
      if (!text) return fail('注释内容不能为空');
      if (Array.from(text).length > MAX_NOTE_LENGTH) {
        return fail(`注释最多 ${MAX_NOTE_LENGTH} 个字符`);
      }
      return success({
        ...scene,
        highlight: null,
        operation: operationMeta('note'),
        description: `注释：${text}`,
        callReturn: null,
      });
    }

    default: {
      const exhaustive: never = op;
      return fail(`未知操作：${JSON.stringify(exhaustive)}`);
    }
  }
}
