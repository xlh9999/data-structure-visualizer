import type { Scene } from './types';

export const INITIAL_DESCRIPTION =
  '初始状态：所有结构为空。在上方选择要操作的数据结构，然后在操作面板下达第一条指令。';

export const DEFAULT_ARRAY_CAPACITY = 8;
export const DEFAULT_QUEUE_CAPACITY = 6;

export function createEmptyScene(): Scene {
  return {
    seq: 1,
    array: [],
    arrayCapacity: DEFAULT_ARRAY_CAPACITY,
    matrixRows: 0,
    matrixCols: 0,
    matrix: [],
    stack: [],
    queue: [],
    queueKind: 'simple',
    queueCapacity: DEFAULT_QUEUE_CAPACITY,
    queueHead: 0,
    tree: [],
    graphNodes: [],
    graphEdges: [],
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
