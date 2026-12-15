import type { Primitive, VarKind } from './values';

/** 数据结构沙盒的领域模型：所有帧都是不可变快照。 */

export interface ValueItem {
  readonly id: string;
  readonly value: string;
}

export type Area = 'array' | 'matrix' | 'stack' | 'queue' | 'tree' | 'graph' | 'call';

export type QueueKind = 'simple' | 'deque' | 'circular';

/** 可以创建多个实例的结构类型。调用栈只有一条，不属于此类。 */
export type InstanceKind = 'array' | 'matrix' | 'stack' | 'queue' | 'tree' | 'graph';

/** 每个实例共有的字段：稳定 id + 用户可改的名字。 */
interface InstanceBase {
  readonly id: string;
  readonly name: string;
}

export interface ArrayInstance extends InstanceBase {
  readonly items: readonly ValueItem[];
  /** 数组容量：数组满之前可以继续在末尾追加。 */
  readonly capacity: number;
}

export interface MatrixInstance extends InstanceBase {
  readonly rows: number;
  readonly cols: number;
  /** 按行优先排列，下标 = 行 × 列数 + 列。 */
  readonly cells: readonly MatrixCell[];
}

export interface StackInstance extends InstanceBase {
  readonly items: readonly ValueItem[];
}

export interface QueueInstance extends InstanceBase {
  /** 队列元素，按逻辑顺序（队首在前）。 */
  readonly items: readonly ValueItem[];
  readonly kind: QueueKind;
  /** 循环队列的槽位数量。 */
  readonly capacity: number;
  /** 循环队列中队首元素所在的物理槽位。 */
  readonly head: number;
}

export interface TreeInstance extends InstanceBase {
  readonly nodes: readonly TreeNode[];
}

export interface GraphInstance extends InstanceBase {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
}

/** 变量在栈帧里的存储形式：基本类型存值，列表存一个指向堆的引用。 */
export type RuntimeValue = Primitive | { readonly ref: string };

/**
 * 函数变量：参数参与递归传值；局部变量在每一层进入时按初值新建。
 */
export interface VarDef {
  readonly name: string;
  readonly kind: VarKind;
  readonly initial: string;
  readonly isParam: boolean;
}

/** 递归函数体里的一项。 */
export type PlanItem =
  | {
      readonly kind: 'block';
      readonly id: string;
      readonly label: string;
      /** 一块代码 = 若干行语句，推进一步执行一行。 */
      readonly code: readonly string[];
    }
  | {
      readonly kind: 'call';
      readonly id: string;
      readonly label: string;
      /** 按参数顺序给出的实参表达式。 */
      readonly args: readonly string[];
    }
  | {
      readonly kind: 'loop';
      readonly id: string;
      readonly label: string;
      /** for (i = from; i < to; i++) —— 左闭右开。 */
      readonly varName: string;
      readonly from: string;
      readonly to: string;
      readonly body: readonly PlanItem[];
    };

/**
 * 用户定义的递归函数：函数名 + 变量表 + 进入后按顺序执行的步骤。
 * 什么时候停止递归由用户在运行时决定。
 */
export interface RecursionPlan {
  readonly fn: string;
  readonly vars: readonly VarDef[];
  readonly items: readonly PlanItem[];
}

/** 一个循环在某一帧里的状态。 */
export interface LoopState {
  readonly from: number;
  readonly to: number;
  readonly i: number;
}

/**
 * 栈帧的执行位置：path 是「当前所在的循环体」id 链（根层级为空），
 * index 是当前容器里的第几项，line 是代码块里的第几行。
 */
export interface FrameExec {
  readonly path: readonly string[];
  readonly index: number;
  readonly line: number;
  readonly loops: Readonly<Record<string, LoopState>>;
  /** 已经压入子调用，正在等它返回。 */
  readonly waiting: boolean;
}

export interface CallFrame {
  readonly id: string;
  readonly fn: string;
  /** 手动 call 帧的参数（递归帧为空，参数在 vars 里）。 */
  readonly args: readonly string[];
  /** 1 表示栈底。 */
  readonly depth: number;
  /** 递归帧：第几次调用（全局序号，从 1 开始）。 */
  readonly ordinal?: number;
  /** 递归帧：这一层的变量快照（列表是引用，显示时再取堆）。 */
  readonly vars?: Readonly<Record<string, RuntimeValue>>;
  /** 递归帧：执行位置；手动帧没有。 */
  readonly exec?: FrameExec;
  /** 递归帧：用户手动结束了这一层。 */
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
  /** 高亮属于哪个实例；调用栈为 null。 */
  readonly instanceId: string | null;
  readonly ids: readonly string[];
  readonly note?: string;
}

export type Operation =
  | { readonly type: 'instance:add'; readonly kind: InstanceKind; readonly name?: string }
  | { readonly type: 'instance:remove'; readonly kind: InstanceKind; readonly id: string }
  | {
      readonly type: 'instance:rename';
      readonly kind: InstanceKind;
      readonly id: string;
      readonly name: string;
    }
  | {
      readonly type: 'array:set';
      readonly target: string;
      readonly values: string;
      readonly capacity?: number;
    }
  | { readonly type: 'array:capacity'; readonly target: string; readonly capacity: number }
  | { readonly type: 'array:append'; readonly target: string; readonly value: string }
  | {
      readonly type: 'array:insert';
      readonly target: string;
      readonly index: number;
      readonly value: string;
    }
  | { readonly type: 'array:delete'; readonly target: string; readonly index: number }
  | {
      readonly type: 'array:update';
      readonly target: string;
      readonly index: number;
      readonly value: string;
    }
  | { readonly type: 'array:swap'; readonly target: string; readonly i: number; readonly j: number }
  | {
      readonly type: 'matrix:set';
      readonly target: string;
      readonly rows: number;
      readonly cols: number;
      readonly values: string;
    }
  | {
      readonly type: 'matrix:update';
      readonly target: string;
      readonly row: number;
      readonly col: number;
      readonly value: string;
    }
  | { readonly type: 'matrix:insertRow'; readonly target: string; readonly row: number }
  | { readonly type: 'matrix:deleteRow'; readonly target: string; readonly row: number }
  | { readonly type: 'matrix:insertCol'; readonly target: string; readonly col: number }
  | { readonly type: 'matrix:deleteCol'; readonly target: string; readonly col: number }
  | { readonly type: 'stack:push'; readonly target: string; readonly value: string }
  | { readonly type: 'stack:pop'; readonly target: string }
  | { readonly type: 'stack:peek'; readonly target: string }
  | {
      readonly type: 'queue:configure';
      readonly target: string;
      readonly kind: QueueKind;
      readonly capacity?: number;
    }
  | { readonly type: 'queue:enqueue'; readonly target: string; readonly value: string }
  | { readonly type: 'queue:dequeue'; readonly target: string }
  | { readonly type: 'queue:pushFront'; readonly target: string; readonly value: string }
  | { readonly type: 'queue:popBack'; readonly target: string }
  | { readonly type: 'tree:set'; readonly target: string; readonly values: string }
  | {
      readonly type: 'tree:insert';
      readonly target: string;
      readonly value: string;
      readonly parentId?: string;
      readonly side?: 'left' | 'right';
    }
  | {
      readonly type: 'tree:update';
      readonly target: string;
      readonly nodeId: string;
      readonly value: string;
    }
  | { readonly type: 'tree:delete'; readonly target: string; readonly nodeId: string }
  | { readonly type: 'graph:addNode'; readonly target: string; readonly value: string }
  | { readonly type: 'graph:addNodes'; readonly target: string; readonly values: string }
  | { readonly type: 'graph:removeNode'; readonly target: string; readonly nodeId: string }
  | {
      readonly type: 'graph:addEdge';
      readonly target: string;
      readonly from: string;
      readonly to: string;
      readonly directed: boolean;
    }
  | { readonly type: 'graph:removeEdge'; readonly target: string; readonly edgeId: string }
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
  /** 本步操作的是哪个实例；与实例无关的操作（调用栈、注释）为 null。 */
  readonly target: string | null;
}

export interface ReturnInfo {
  readonly frameId: string;
  readonly fn: string;
  readonly value: string | null;
}

export interface Scene {
  /** 用于生成稳定元素 id 的自增序列。 */
  readonly seq: number;
  /** 下一个实例 id 的自增序列（与元素 id 分开，实例删除后不复用）。 */
  readonly instanceSeq: number;
  readonly arrays: readonly ArrayInstance[];
  readonly matrices: readonly MatrixInstance[];
  readonly stacks: readonly StackInstance[];
  readonly queues: readonly QueueInstance[];
  readonly trees: readonly TreeInstance[];
  readonly graphs: readonly GraphInstance[];
  readonly callStack: readonly CallFrame[];
  /** 列表变量的存放区：帧里只存引用，真正的数组在这里，体现「传引用」。 */
  readonly heap: Readonly<Record<string, readonly Primitive[]>>;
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
