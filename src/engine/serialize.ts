import { OPERATION_LABELS, operationMeta } from './format';
import { DEFAULT_ARRAY_CAPACITY, DEFAULT_QUEUE_CAPACITY } from './scene';
import type { Primitive, VarKind } from './values';
import type {
  Area,
  CallFrame,
  Frame,
  FrameExec,
  GraphEdge,
  GraphNode,
  Highlight,
  History,
  OperationType,
  PlanItem,
  QueueKind,
  LoopState,
  RecursionPlan,
  RuntimeValue,
  Scene,
  TreeNode,
  VarDef,
  ValueItem,
} from './types';

export const EXPORT_APP_ID = 'ds-visualizer';
export const EXPORT_VERSION = 4;
/** 导入时仍接受旧版本（v1 没有容量、队列类型、树、图；v2 的递归依赖树）。 */
export const SUPPORTED_VERSIONS: ReadonlySet<number> = new Set([1, 2, 3, EXPORT_VERSION]);

const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const MAX_FRAMES = 3000;
const MAX_ITEMS_PER_STRUCTURE = 200;
const MAX_TREE_NODES = 64;
const MAX_GRAPH_NODES = 64;
const MAX_GRAPH_EDGES = 200;
const MAX_CALLS = 300;
const MAX_PLAN_ITEMS = 12;
const MAX_PLAN_VARS = 12;
const MAX_BLOCK_LINES = 8;
const MAX_LOOP_DEPTH = 2;
const VAR_KINDS: ReadonlySet<VarKind> = new Set<VarKind>([
  'number',
  'string',
  'boolean',
  'numbers',
  'strings',
]);
const MAX_PLAN_CALL_ARGS = 6;
const MAX_STRING = 200;
const MAX_DESCRIPTION = 1000;
const MAX_CAPACITY = 200;

const AREAS: ReadonlySet<string> = new Set<Area>([
  'array',
  'matrix',
  'stack',
  'queue',
  'tree',
  'graph',
  'call',
]);
const OPERATION_TYPES: ReadonlySet<string> = new Set<OperationType>(
  Object.keys(OPERATION_LABELS) as OperationType[],
);
const QUEUE_KINDS: ReadonlySet<string> = new Set<QueueKind>(['simple', 'deque', 'circular']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown, maxLength = MAX_STRING): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function parseValueItem(raw: unknown): ValueItem | null {
  if (!isRecord(raw)) return null;
  const { id, value } = raw;
  if (!isString(id, 80) || id.length === 0) return null;
  if (!isString(value, 120)) return null;
  return { id, value };
}

function parseValueItems(raw: unknown, limit: number): ValueItem[] | null {
  if (!Array.isArray(raw) || raw.length > limit) return null;
  const items: ValueItem[] = [];
  for (const entry of raw) {
    const item = parseValueItem(entry);
    if (!item) return null;
    items.push(item);
  }
  return items;
}

function parseStringArray(raw: unknown, limit: number): string[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > limit) return null;
  const values: string[] = [];
  for (const entry of raw) {
    if (!isString(entry, 80)) return null;
    values.push(entry);
  }
  return values;
}

function parseRuntimeValue(raw: unknown): RuntimeValue | null | undefined {
  if (typeof raw === 'number' || typeof raw === 'string' || typeof raw === 'boolean') return raw;
  if (isRecord(raw) && isString(raw.ref, 40)) return { ref: raw.ref };
  return undefined;
}

function parseVars(raw: unknown): Record<string, RuntimeValue> | null {
  if (!isRecord(raw)) return null;
  const vars: Record<string, RuntimeValue> = {};
  for (const [name, value] of Object.entries(raw)) {
    const parsed = parseRuntimeValue(value);
    if (parsed === null || parsed === undefined) return null;
    vars[name] = parsed;
  }
  return vars;
}

function parseExec(raw: unknown): FrameExec | null | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) return undefined;
  const { path, index, line, loops, waiting } = raw;
  if (!Array.isArray(path) || !path.every((entry) => isString(entry, 80))) return undefined;
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return undefined;
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 0) return undefined;
  if (!isRecord(loops)) return undefined;
  const parsedLoops: Record<string, LoopState> = {};
  for (const [key, value] of Object.entries(loops)) {
    if (!isRecord(value)) return undefined;
    const { from, to, i } = value;
    if (typeof from !== 'number' || typeof to !== 'number' || typeof i !== 'number') {
      return undefined;
    }
    parsedLoops[key] = { from, to, i };
  }
  if (typeof waiting !== 'boolean') return undefined;
  return {
    path: path as string[],
    index,
    line,
    loops: parsedLoops,
    waiting,
  };
}

function parseCallFrame(raw: unknown, index: number): CallFrame | null {
  if (!isRecord(raw)) return null;
  const { id, fn, args, ordinal, vars, exec, ended } = raw;
  if (!isString(id, 80) || id.length === 0) return null;
  if (!isString(fn, 80) || fn.trim().length === 0) return null;
  if (!Array.isArray(args) || args.length > MAX_PLAN_CALL_ARGS) return null;
  const parsedArgs: string[] = [];
  for (const arg of args) {
    if (!isString(arg, 120) || arg.length === 0) return null;
    parsedArgs.push(arg);
  }
  const parsedVars = vars === undefined ? undefined : parseVars(vars);
  if (parsedVars === null) return null;
  const parsedExec = parseExec(exec);
  if (parsedExec === null) return null;
  if (ordinal !== undefined && (typeof ordinal !== 'number' || !Number.isInteger(ordinal))) return null;
  if (ended !== undefined && typeof ended !== 'boolean') return null;
  return {
    id,
    fn,
    args: parsedArgs,
    depth: index + 1,
    ...(parsedVars ? { vars: parsedVars } : {}),
    ...(ordinal !== undefined ? { ordinal } : {}),
    ...(parsedExec ? { exec: parsedExec } : {}),
    ...(ended !== undefined ? { ended } : {}),
  };
}

function parsePlanItem(raw: unknown, depth = 0): PlanItem | null {
  if (!isRecord(raw)) return null;
  const { id, label, kind } = raw;
  if (!isString(id, 80) || id.length === 0) return null;
  if (!isString(label, 120) || label.trim().length === 0) return null;

  if (kind === 'block') {
    const code = parseStringArray(raw.code, MAX_BLOCK_LINES);
    if (!code || code.length === 0) return null;
    return { kind: 'block', id, label, code };
  }
  if (kind === 'call') {
    const args = parseStringArray(raw.args, MAX_PLAN_CALL_ARGS);
    if (!args) return null;
    return { kind: 'call', id, label, args };
  }
  if (kind === 'loop') {
    if (depth >= MAX_LOOP_DEPTH) return null;
    const { varName, from, to, body } = raw;
    if (!isString(varName, 40) || !isString(from, 200) || !isString(to, 200)) return null;
    if (!Array.isArray(body) || body.length > MAX_PLAN_ITEMS) return null;
    const parsedBody: PlanItem[] = [];
    for (const entry of body) {
      const item = parsePlanItem(entry, depth + 1);
      if (!item) return null;
      parsedBody.push(item);
    }
    return { kind: 'loop', id, label, varName, from, to, body: parsedBody };
  }
  return null;
}

function parseRecursionPlan(raw: unknown): RecursionPlan | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) return undefined;
  const { fn, vars, items } = raw;
  if (!isString(fn, 80) || fn.trim().length === 0) return undefined;
  if (!Array.isArray(vars) || vars.length > MAX_PLAN_VARS) return undefined;
  const parsedVars: VarDef[] = [];
  for (const entry of vars) {
    if (!isRecord(entry)) return undefined;
    const { name, kind, initial, isParam } = entry;
    if (!isString(name, 40) || !isString(initial, 200)) return undefined;
    if (typeof kind !== 'string' || !VAR_KINDS.has(kind as VarKind)) return undefined;
    if (typeof isParam !== 'boolean') return undefined;
    parsedVars.push({ name, kind: kind as VarKind, initial, isParam });
  }
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_PLAN_ITEMS) return undefined;
  const parsedItems: PlanItem[] = [];
  for (const entry of items) {
    const item = parsePlanItem(entry);
    if (!item) return undefined;
    parsedItems.push(item);
  }
  return { fn, vars: parsedVars, items: parsedItems };
}

function parseHeap(raw: unknown): Record<string, Primitive[]> | null {
  if (raw === undefined) return {};
  if (!isRecord(raw)) return null;
  const heap: Record<string, Primitive[]> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!Array.isArray(value) || value.length > 200) return null;
    const list: Primitive[] = [];
    for (const item of value) {
      if (typeof item !== 'number' && typeof item !== 'string' && typeof item !== 'boolean') {
        return null;
      }
      list.push(item);
    }
    heap[key] = list;
  }
  return heap;
}

function parseReturnLog(raw: unknown): Scene['returnLog'] | undefined {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_CALLS) return undefined;
  const records: Scene['returnLog'][number][] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) return undefined;
    const { frameId, ordinal, depth, fn, value, reason } = entry;
    if (!isString(frameId, 80) || !isString(fn, 80) || !isString(reason, 40)) return undefined;
    if (ordinal !== null && (typeof ordinal !== 'number' || !Number.isInteger(ordinal))) return undefined;
    if (typeof depth !== 'number' || !Number.isInteger(depth)) return undefined;
    if (value !== null && !isString(value, 120)) return undefined;
    records.push({ frameId, ordinal: ordinal ?? null, depth, fn, value, reason });
  }
  return records;
}

function parseCalls(raw: unknown): CallFrame[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_CALLS) return null;
  const frames: CallFrame[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const frame = parseCallFrame(raw[index], index);
    if (!frame) return null;
    frames.push(frame);
  }
  return frames;
}

function parseHighlight(raw: unknown): Highlight | null | undefined {
  if (raw === null) return null;
  if (!isRecord(raw)) return undefined;
  const { area, ids, note } = raw;
  if (typeof area !== 'string' || !AREAS.has(area)) return undefined;
  if (!Array.isArray(ids) || ids.length > 100) return undefined;
  const parsedIds: string[] = [];
  for (const id of ids) {
    if (!isString(id, 80)) return undefined;
    parsedIds.push(id);
  }
  if (note !== undefined && !isString(note, MAX_STRING)) return undefined;
  const highlight: Highlight = {
    area: area as Area,
    ids: parsedIds,
    ...(note !== undefined ? { note } : {}),
  };
  return highlight;
}

function parseCallReturn(raw: unknown): Scene['callReturn'] | undefined {
  if (raw === null) return null;
  if (!isRecord(raw)) return undefined;
  const { frameId, fn, value } = raw;
  if (!isString(frameId, 80) || !isString(fn, 80)) return undefined;
  if (value !== null && !isString(value, 120)) return undefined;
  return { frameId, fn, value };
}

function parseTree(raw: unknown): TreeNode[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_TREE_NODES) return null;
  const nodes: TreeNode[] = [];
  const ids = new Set<string>();
  for (const entry of raw) {
    if (!isRecord(entry)) return null;
    const { id, value, parentId, leftId, rightId } = entry;
    if (!isString(id, 80) || id.length === 0 || ids.has(id)) return null;
    if (!isString(value, 120)) return null;
    if (parentId !== null && !isString(parentId, 80)) return null;
    if (leftId !== null && !isString(leftId, 80)) return null;
    if (rightId !== null && !isString(rightId, 80)) return null;
    ids.add(id);
    nodes.push({
      id,
      value,
      parentId: parentId ?? null,
      leftId: leftId ?? null,
      rightId: rightId ?? null,
    });
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const childOwners = new Map<string, string>();
  let roots = 0;
  for (const node of nodes) {
    if (node.parentId === null) {
      roots += 1;
    } else if (!byId.has(node.parentId)) {
      return null;
    }
    for (const childId of [node.leftId, node.rightId]) {
      if (childId === null) continue;
      if (!byId.has(childId)) return null;
      if (childOwners.has(childId)) return null;
      childOwners.set(childId, node.id);
    }
  }
  if (nodes.length > 0 && roots !== 1) return null;
  for (const node of nodes) {
    const owner = childOwners.get(node.id);
    if ((owner ?? null) !== node.parentId) return null;
  }
  return nodes;
}

function parseGraphNodes(raw: unknown): GraphNode[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_GRAPH_NODES) return null;
  const nodes: GraphNode[] = [];
  const ids = new Set<string>();
  for (const entry of raw) {
    if (!isRecord(entry)) return null;
    const { id, value } = entry;
    if (!isString(id, 80) || id.length === 0 || ids.has(id)) return null;
    if (!isString(value, 120)) return null;
    ids.add(id);
    nodes.push({ id, value });
  }
  return nodes;
}

function parseGraphEdges(raw: unknown, nodes: readonly GraphNode[]): GraphEdge[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_GRAPH_EDGES) return null;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: GraphEdge[] = [];
  const ids = new Set<string>();
  for (const entry of raw) {
    if (!isRecord(entry)) return null;
    const { id, from, to, directed } = entry;
    if (!isString(id, 80) || id.length === 0 || ids.has(id)) return null;
    if (!isString(from, 80) || !isString(to, 80)) return null;
    if (typeof directed !== 'boolean') return null;
    if (!nodeIds.has(from) || !nodeIds.has(to)) return null;
    ids.add(id);
    edges.push({ id, from, to, directed });
  }
  return edges;
}

function parseCount(
  raw: unknown,
  fallback: number,
  min: number,
  max: number,
): number | null {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return null;
  return Math.min(Math.max(raw, min), max);
}

function maxSequenceFromIds(ids: readonly string[]): number {
  let max = 0;
  for (const id of ids) {
    const match = /^[asqctgem](\d+)$/u.exec(id);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return max;
}

function parseScene(raw: unknown): Scene | null {
  if (!isRecord(raw)) return null;
  const {
    seq,
    array,
    stack,
    queue,
    callStack,
    highlight,
    operation,
    description,
    callReturn,
  } = raw;
  if (!isPositiveInteger(seq)) return null;
  if (!isString(description, MAX_DESCRIPTION)) return null;

  const parsedArray = parseValueItems(array, MAX_ITEMS_PER_STRUCTURE);
  const parsedStack = parseValueItems(stack, MAX_ITEMS_PER_STRUCTURE);
  const parsedQueue = parseValueItems(queue, MAX_ITEMS_PER_STRUCTURE);
  const parsedCalls = parseCalls(callStack);
  const parsedHeap = parseHeap(raw.heap);
  if (!parsedHeap) return null;
  const matrixRows = parseCount(raw.matrixRows, 0, 0, 12);
  const matrixCols = parseCount(raw.matrixCols, 0, 0, 12);
  if (matrixRows === null || matrixCols === null) return null;
  const matrixRaw = raw.matrix === undefined ? [] : raw.matrix;
  const parsedMatrix = parseValueItems(matrixRaw, 12 * 12);
  if (!parsedMatrix || parsedMatrix.length !== matrixRows * matrixCols) return null;
  const parsedHighlight = parseHighlight(highlight);
  const parsedReturn = parseCallReturn(callReturn);
  if (!parsedArray || !parsedStack || !parsedQueue || !parsedCalls) return null;
  if (parsedHighlight === undefined || parsedReturn === undefined) return null;

  const tree = parseTree(raw.tree);
  const graphNodes = parseGraphNodes(raw.graphNodes);
  if (!tree || !graphNodes) return null;
  const graphEdges = parseGraphEdges(raw.graphEdges, graphNodes);
  if (!graphEdges) return null;
  const recursionPlan = parseRecursionPlan(raw.recursionPlan);
  if (recursionPlan === undefined) return null;
  const returnLog = parseReturnLog(raw.returnLog);
  if (returnLog === undefined) return null;
  const callCount = parseCount(
    raw.callCount,
    Math.max(0, ...parsedCalls.map((frame) => frame.ordinal ?? 0)),
    0,
    MAX_CALLS,
  );
  if (callCount === null) return null;

  const queueKindRaw = raw.queueKind;
  if (queueKindRaw !== undefined && (typeof queueKindRaw !== 'string' || !QUEUE_KINDS.has(queueKindRaw))) {
    return null;
  }
  const queueKind = (queueKindRaw as QueueKind | undefined) ?? 'simple';

  const arrayCapacity = parseCount(
    raw.arrayCapacity,
    Math.max(DEFAULT_ARRAY_CAPACITY, parsedArray.length),
    parsedArray.length,
    MAX_CAPACITY,
  );
  const queueCapacity = parseCount(
    raw.queueCapacity,
    Math.max(DEFAULT_QUEUE_CAPACITY, parsedQueue.length),
    parsedQueue.length,
    MAX_CAPACITY,
  );
  const queueHead = parseCount(raw.queueHead, 0, 0, MAX_CAPACITY);
  if (arrayCapacity === null || queueCapacity === null || queueHead === null) return null;

  let parsedOperation: Scene['operation'] = null;
  if (operation !== null) {
    if (!isRecord(operation)) return null;
    const type = operation.type;
    if (typeof type !== 'string' || !OPERATION_TYPES.has(type)) return null;
    parsedOperation = operationMeta(type as OperationType);
  }

  const allIds = [
    ...parsedArray.map((item) => item.id),
    ...parsedStack.map((item) => item.id),
    ...parsedQueue.map((item) => item.id),
    ...tree.map((node) => node.id),
    ...graphNodes.map((node) => node.id),
    ...graphEdges.map((edge) => edge.id),
    ...parsedCalls.map((frame) => frame.id),
    ...parsedMatrix.map((cell) => cell.id),
  ];
  if (new Set(allIds).size !== allIds.length) return null;

  const normalizedSeq = Math.max(seq, maxSequenceFromIds(allIds) + 1);

  return {
    seq: normalizedSeq,
    array: parsedArray,
    arrayCapacity,
    matrixRows,
    matrixCols,
    matrix: parsedMatrix.map((cell) => ({ id: cell.id, value: cell.value })),
    stack: parsedStack,
    queue: parsedQueue,
    queueKind,
    queueCapacity,
    queueHead: queueKind === 'circular' ? queueHead % Math.max(queueCapacity, 1) : 0,
    tree,
    graphNodes,
    graphEdges,
    callStack: parsedCalls,
    heap: parsedHeap,
    recursionPlan,
    callCount,
    returnLog,
    highlight: parsedHighlight,
    operation: parsedOperation,
    description,
    callReturn: parsedReturn,
  };
}

function parseFrame(raw: unknown): Frame | null {
  if (!isRecord(raw)) return null;
  if (!isPositiveInteger(raw.id)) return null;
  const scene = parseScene(raw.scene);
  if (!scene) return null;
  return { id: raw.id, scene };
}

function parseHistory(raw: unknown): History | null {
  if (!isRecord(raw)) return null;
  if (raw.app !== EXPORT_APP_ID) return null;
  if (typeof raw.version !== 'number' || !SUPPORTED_VERSIONS.has(raw.version)) return null;
  if (!Array.isArray(raw.frames)) return null;
  const frameValues = raw.frames;
  if (frameValues.length === 0 || frameValues.length > MAX_FRAMES) return null;

  const frames: Frame[] = [];
  const ids = new Set<number>();
  for (const value of frameValues) {
    const frame = parseFrame(value);
    if (!frame || ids.has(frame.id)) return null;
    ids.add(frame.id);
    frames.push(frame);
  }

  const pointer = raw.pointer;
  if (typeof pointer !== 'number' || !Number.isInteger(pointer)) return null;
  if (pointer < 0 || pointer >= frames.length) return null;

  let maxFrameId = 0;
  for (const id of ids) maxFrameId = Math.max(maxFrameId, id);
  let nextFrameId = maxFrameId + 1;
  if (typeof raw.nextFrameId === 'number' && Number.isInteger(raw.nextFrameId)) {
    nextFrameId = Math.max(raw.nextFrameId, maxFrameId + 1);
  }

  return { frames, pointer, nextFrameId };
}

export function serializeHistory(history: History): string {
  return JSON.stringify(
    {
      app: EXPORT_APP_ID,
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      frames: history.frames,
      pointer: history.pointer,
      nextFrameId: history.nextFrameId,
    },
  );
}

export function deserializeHistory(text: string): History | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_IMPORT_BYTES) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  return parseHistory(parsed);
}
