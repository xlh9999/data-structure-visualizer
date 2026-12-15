import type {
  Area,
  CallFrame,
  InstanceKind,
  Operation,
  OperationMeta,
  OperationType,
  QueueKind,
} from './types';

export const OPERATION_LABELS: Record<OperationType, string> = {
  'instance:add': '新建实例',
  'instance:remove': '删除实例',
  'instance:rename': '重命名实例',
  'array:set': '设置数组',
  'array:capacity': '调整容量',
  'array:append': '末尾追加',
  'array:insert': '指定位置插入',
  'array:delete': '删除元素',
  'array:update': '修改元素',
  'array:swap': '交换元素',
  'matrix:set': '设置二维数组',
  'matrix:update': '修改单元格',
  'matrix:insertRow': '插入一行',
  'matrix:deleteRow': '删除一行',
  'matrix:insertCol': '插入一列',
  'matrix:deleteCol': '删除一列',
  'stack:push': '压栈 push',
  'stack:pop': '出栈 pop',
  'stack:peek': '查看栈顶 peek',
  'queue:configure': '切换队列类型',
  'queue:enqueue': '入队 enqueue',
  'queue:dequeue': '出队 dequeue',
  'queue:pushFront': '队首入队 pushFront',
  'queue:popBack': '队尾出队 popBack',
  'tree:set': '设置树',
  'tree:insert': '插入节点',
  'tree:update': '修改节点',
  'tree:delete': '删除节点',
  'graph:addNode': '添加顶点',
  'graph:addNodes': '批量添加顶点',
  'graph:removeNode': '删除顶点',
  'graph:addEdge': '添加边',
  'graph:removeEdge': '删除边',
  'call:call': '函数调用 call',
  'call:return': '函数返回 return',
  'recursion:define': '定义递归函数',
  'recursion:start': '开始递归',
  'recursion:step': '递归推进',
  'recursion:end': '结束这一层',
  'recursion:return': '执行返回',
  note: '注释',
};

export function operationMeta(type: OperationType, target: string | null = null): OperationMeta {
  return { type, label: OPERATION_LABELS[type], target };
}

export const AREA_LABELS: Record<Area, string> = {
  array: '数组',
  matrix: '二维数组',
  stack: '栈',
  queue: '队列',
  tree: '树',
  graph: '图',
  call: '调用栈',
};

export const QUEUE_KIND_LABELS: Record<QueueKind, string> = {
  simple: '单向队列',
  deque: '双向队列',
  circular: '循环队列',
};

export type StructureId = InstanceKind | 'recursion';

export const STRUCTURE_LABELS: Record<StructureId, string> = {
  array: '数组',
  matrix: '二维数组',
  stack: '栈',
  queue: '队列',
  tree: '树',
  graph: '图',
  recursion: '递归调用',
};

function areaOfType(type: OperationType): Area | null {
  if (type.startsWith('array:')) return 'array';
  if (type.startsWith('matrix:')) return 'matrix';
  if (type.startsWith('stack:')) return 'stack';
  if (type.startsWith('queue:')) return 'queue';
  if (type.startsWith('tree:')) return 'tree';
  if (type.startsWith('graph:')) return 'graph';
  if (type.startsWith('call:') || type.startsWith('recursion:')) return 'call';
  return null;
}

/** 操作属于哪种结构；注释等不改变结构的步骤返回 null。 */
export function structureOfOperation(op: Operation): StructureId | null {
  if (op.type === 'instance:add' || op.type === 'instance:remove' || op.type === 'instance:rename') {
    return op.kind;
  }
  const area = areaOfType(op.type);
  return area === 'call' ? 'recursion' : area;
}

/**
 * 只知道操作类型时（例如历史帧里只存了 meta）属于哪种结构。
 * 实例管理步骤没有记录类型，这里返回 null，表示「保持当前视图」。
 */
export function structureOfType(type: OperationType): StructureId | null {
  if (type.startsWith('instance:')) return null;
  const area = areaOfType(type);
  return area === 'call' ? 'recursion' : area;
}

export function areaOfOperation(op: Operation): Area | null {
  if (op.type === 'instance:add' || op.type === 'instance:remove' || op.type === 'instance:rename') {
    return op.kind;
  }
  return areaOfType(op.type);
}

/** 只知道操作类型时属于哪个区域；实例管理步骤返回 null。 */
export function areaOfOperationType(type: OperationType): Area | null {
  if (type.startsWith('instance:')) return null;
  return areaOfType(type);
}

export function formatCall(frame: Pick<CallFrame, 'fn' | 'args'>): string {
  return `${frame.fn}(${frame.args.join(', ')})`;
}

/** 调用帧的显示名：递归帧用「第 N 次调用」，手动帧用函数签名。 */
export function frameLabel(frame: Pick<CallFrame, 'fn' | 'args' | 'ordinal'>): string {
  return frame.ordinal === undefined ? formatCall(frame) : `第 ${frame.ordinal} 次调用`;
}

const QUOTES: ReadonlyArray<readonly [string, string]> = [['「', '」']];

export function quote(value: string): string {
  const [open, close] = QUOTES[0]!;
  return `${open}${value}${close}`;
}

export function formatValueList(values: readonly string[]): string {
  return `[${values.map((value) => quote(value)).join(', ')}]`;
}

/** 按字符数截断文本（用于 SVG 中的窄槽位）。 */
export function truncateText(text: string, maxChars: number): string {
  if (maxChars <= 0) return '';
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  if (maxChars === 1) return '…';
  return `${chars.slice(0, maxChars - 1).join('')}…`;
}

const CJK_PATTERN = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/u;

/** 中文占用更宽，按是否包含 CJK 字符选择截断长度。 */
export function fitSvgLabel(text: string, cjkChars: number, asciiChars: number): string {
  return truncateText(text, CJK_PATTERN.test(text) ? cjkChars : asciiChars);
}

/** 估算 SVG 文本像素宽度：ASCII 约 0.58em，中日韩字符约 1em。 */
export function measureText(text: string, fontSize: number): number {
  let width = 0;
  for (const char of Array.from(text)) {
    width += CJK_PATTERN.test(char) ? fontSize : fontSize * 0.58;
  }
  return width;
}
