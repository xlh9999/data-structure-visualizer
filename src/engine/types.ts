/** 数据结构沙盒的领域模型：所有帧都是不可变快照。 */

export interface ValueItem {
  readonly id: string;
  readonly value: string;
}

export type Area = 'array' | 'matrix' | 'stack' | 'queue' | 'tree' | 'graph' | 'call';

export type QueueKind = 'simple' | 'deque' | 'circular';

export type StepStatus = 'pending' | 'active' | 'done';

/** 递归函数体里的一项：普通代码块，或一次递归调用。 */
export type PlanItem =
  | {
      readonly kind: 'block';
      readonly id: string;
      readonly label: string;
      /** 用户写的说明文字（可选）。 */
      readonly note?: string;
    }
  | {
      readonly kind: 'call';
      readonly id: string;
      readonly label: string;
    };

/**
 * 用户定义的递归函数：只有函数名和「进入函数后按什么顺序做什么」。
 * 什么时候停止递归由用户手动决定，不需要写终止条件或返回值表达式。
 */
export interface RecursionPlan {
  readonly fn: string;
  /** 进入函数后按顺序执行的代码块与递归调用。 */
  readonly items: readonly PlanItem[];
}

/** 栈帧里某一项的运行状态。 */
export interface FrameStep {
  readonly id: string;
  readonly label: string;
  readonly kind: 'block' | 'call';
  readonly status: StepStatus;
  /** 递归调用：子调用返回后带回的值。 */
  readonly returnValue?: string | null;
  readonly note?: string;
}

export interface CallFrame {
  readonly id: string;
  readonly fn: string;
  readonly args: readonly string[];
  /** 1 表示栈底。 */
  readonly depth: number;
  /** 递归帧：第几次调用（全局序号，从 1 开始）。手动 call 的帧没有这一项。 */
  readonly ordinal?: number;
  /** 递归帧：函数体各项的执行状态。普通 call 帧没有这一项。 */
  readonly steps?: readonly FrameStep[];
  /** 递归帧：正在执行（或刚执行完）的那一项的下标，-1 表示还没开始。 */
  readonly cursor?: number;
  /** 递归帧：用户手动结束了这一层，剩余步骤不再执行。 */
  readonly ended?: boolean;
}

/** 一次返回的记录：第几次调用、在第几层、返回了什么。 */
export interface ReturnRecord {
  readonly frameId: string;
  readonly ordinal: number | null;
  readonly depth: number;
  readonly fn: string;
  readonly value: string | null;
  /** 手动结束递归 / 步骤执行完 / 一路弹栈。 */
  readonly reason: string;
}

/** 二维数组的单元格：按行优先排列，下标 = 行 × 列数 + 列。 */
export interface MatrixCell {
  readonly id: string;
  readonly value: string;
}

export interface TreeNode {
  readonly id: string;
  readonly value: string;
  readonly parentId: string | null;
  readonly leftId: string | null;
  readonly rightId: string | null;
}

export interface GraphNode {
  readonly id: string;
  readonly value: string;
}

export interface GraphEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly directed: boolean;
}

export interface Highlight {
  readonly area: Area;
  readonly ids: readonly string[];
  readonly note?: string;
}

export type Operation =
  | { readonly type: 'array:set'; readonly values: string; readonly capacity?: number }
  | { readonly type: 'array:capacity'; readonly capacity: number }
  | { readonly type: 'array:append'; readonly value: string }
  | { readonly type: 'array:insert'; readonly index: number; readonly value: string }
  | { readonly type: 'array:delete'; readonly index: number }
  | { readonly type: 'array:update'; readonly index: number; readonly value: string }
  | { readonly type: 'array:swap'; readonly i: number; readonly j: number }
  | { readonly type: 'matrix:set'; readonly rows: number; readonly cols: number; readonly values: string }
  | {
      readonly type: 'matrix:update';
      readonly row: number;
      readonly col: number;
      readonly value: string;
    }
  | { readonly type: 'matrix:insertRow'; readonly row: number }
  | { readonly type: 'matrix:deleteRow'; readonly row: number }
  | { readonly type: 'matrix:insertCol'; readonly col: number }
  | { readonly type: 'matrix:deleteCol'; readonly col: number }
  | { readonly type: 'stack:push'; readonly value: string }
  | { readonly type: 'stack:pop' }
  | { readonly type: 'stack:peek' }
  | { readonly type: 'queue:configure'; readonly kind: QueueKind; readonly capacity?: number }
  | { readonly type: 'queue:enqueue'; readonly value: string }
  | { readonly type: 'queue:dequeue' }
  | { readonly type: 'queue:pushFront'; readonly value: string }
  | { readonly type: 'queue:popBack' }
  | { readonly type: 'tree:set'; readonly values: string }
  | {
      readonly type: 'tree:insert';
      readonly value: string;
      readonly parentId?: string;
      readonly side?: 'left' | 'right';
    }
  | { readonly type: 'tree:update'; readonly nodeId: string; readonly value: string }
  | { readonly type: 'tree:delete'; readonly nodeId: string }
  | { readonly type: 'graph:addNode'; readonly value: string }
  | { readonly type: 'graph:addNodes'; readonly values: string }
  | { readonly type: 'graph:removeNode'; readonly nodeId: string }
  | {
      readonly type: 'graph:addEdge';
      readonly from: string;
      readonly to: string;
      readonly directed: boolean;
    }
  | { readonly type: 'graph:removeEdge'; readonly edgeId: string }
  | { readonly type: 'call:call'; readonly fn: string; readonly args: readonly string[] }
  | { readonly type: 'call:return'; readonly value: string }
  | { readonly type: 'recursion:define'; readonly plan: RecursionPlan }
  | { readonly type: 'recursion:start' }
  | { readonly type: 'recursion:step' }
  /** 用户手动结束栈顶这一层：不再往下调用，直接带着返回值出栈。 */
  | { readonly type: 'recursion:end'; readonly value: string }
  /** 栈顶这一层的步骤都做完了：带着返回值出栈。 */
  | { readonly type: 'recursion:return'; readonly value: string }
  | { readonly type: 'note'; readonly text: string };

export type OperationType = Operation['type'];

export interface OperationMeta {
  readonly type: OperationType;
  readonly label: string;
}

export interface ReturnInfo {
  readonly frameId: string;
  readonly fn: string;
  readonly value: string | null;
}

export interface Scene {
  /** 用于生成稳定元素 id 的自增序列。 */
  readonly seq: number;
  readonly array: readonly ValueItem[];
  /** 数组容量：数组满之前可以继续在末尾追加。 */
  readonly arrayCapacity: number;
  /** 二维数组的行数与列数；单元格按行优先存放。 */
  readonly matrixRows: number;
  readonly matrixCols: number;
  readonly matrix: readonly MatrixCell[];
  readonly stack: readonly ValueItem[];
  /** 队列元素，按逻辑顺序（队首在前）。 */
  readonly queue: readonly ValueItem[];
  readonly queueKind: QueueKind;
  /** 循环队列的槽位数量。 */
  readonly queueCapacity: number;
  /** 循环队列中队首元素所在的物理槽位。 */
  readonly queueHead: number;
  readonly tree: readonly TreeNode[];
  readonly graphNodes: readonly GraphNode[];
  readonly graphEdges: readonly GraphEdge[];
  readonly callStack: readonly CallFrame[];
  /** 用户定义的递归函数；没有定义时为 null。 */
  readonly recursionPlan: RecursionPlan | null;
  /** 已经发生过多少次递归调用（用于给每次调用编号）。 */
  readonly callCount: number;
  /** 返回记录，按返回顺序排列。 */
  readonly returnLog: readonly ReturnRecord[];
  readonly highlight: Highlight | null;
  readonly operation: OperationMeta | null;
  readonly description: string;
  /** 若本帧由 return 生成，记录被弹出帧的返回值，供退场动画使用。 */
  readonly callReturn: ReturnInfo | null;
}

export type OperationResult =
  | { readonly ok: true; readonly scene: Scene }
  | { readonly ok: false; readonly error: string };

export interface Frame {
  readonly id: number;
  readonly scene: Scene;
}

export interface History {
  readonly frames: readonly Frame[];
  readonly pointer: number;
  readonly nextFrameId: number;
}
