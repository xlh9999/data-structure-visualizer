import { createHistory, executeOperation, getCurrentFrame } from './history';
import { runRecursion } from './recursion';
import { DEFAULT_INSTANCE_IDS } from './scene';
import type { History, Operation, RecursionPlan } from './types';

/** 示例里用的递归函数：先执行代码块1，再递归调用，最后执行代码块2。 */
export const DEMO_RECURSION_PLAN: RecursionPlan = {
  fn: 'sum',
  vars: [
    { name: 'n', kind: 'number', initial: '4', isParam: true },
    { name: 'total', kind: 'number', initial: '0', isParam: false },
  ],
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', code: ['total = total + n'] },
    { kind: 'call', id: 'c1', label: '递归调用1', args: ['n - 1'] },
    { kind: 'block', id: 'b2', label: '代码块2', code: ['total = total + 1'] },
  ],
};

const ARRAY = DEFAULT_INSTANCE_IDS.array;
const MATRIX = DEFAULT_INSTANCE_IDS.matrix;
const STACK = DEFAULT_INSTANCE_IDS.stack;
const QUEUE = DEFAULT_INSTANCE_IDS.queue;
const TREE = DEFAULT_INSTANCE_IDS.tree;
const GRAPH = DEFAULT_INSTANCE_IDS.graph;

/** 示例中固定的操作序列；递归开始后会自动推进若干步。 */
export const DEMO_STEPS: readonly Operation[] = [
  { type: 'note', text: '示例路线：数组 → 栈 → 队列 → 树 → 图 → 递归。' },
  { type: 'array:set', target: ARRAY, values: '3, 1, 4', capacity: 6 },
  { type: 'array:append', target: ARRAY, value: '5' },
  { type: 'array:insert', target: ARRAY, index: 2, value: '9' },
  { type: 'array:swap', target: ARRAY, i: 0, j: 3 },
  { type: 'array:update', target: ARRAY, index: 4, value: '8' },
  { type: 'array:delete', target: ARRAY, index: 1 },
  { type: 'instance:add', kind: 'array', name: '数组 2' },
  { type: 'array:set', target: 'n7', values: '7, 8', capacity: 4 },
  { type: 'stack:push', target: STACK, value: 'A' },
  { type: 'stack:push', target: STACK, value: 'B' },
  { type: 'stack:peek', target: STACK },
  { type: 'stack:pop', target: STACK },
  { type: 'queue:enqueue', target: QUEUE, value: '任务一' },
  { type: 'queue:enqueue', target: QUEUE, value: '任务二' },
  { type: 'queue:configure', target: QUEUE, kind: 'deque' },
  { type: 'queue:pushFront', target: QUEUE, value: '任务零' },
  { type: 'queue:dequeue', target: QUEUE },
  { type: 'queue:configure', target: QUEUE, kind: 'circular', capacity: 4 },
  { type: 'queue:enqueue', target: QUEUE, value: '任务三' },
  { type: 'matrix:set', target: MATRIX, rows: 2, cols: 3, values: '1 2 3 4 5 6' },
  { type: 'tree:set', target: TREE, values: 'A, B, C, D, E, F, G' },
  { type: 'tree:insert', target: TREE, value: '' },
  { type: 'graph:addNode', target: GRAPH, value: 'S' },
  { type: 'graph:addNode', target: GRAPH, value: 'A' },
  { type: 'graph:addNode', target: GRAPH, value: 'B' },
  { type: 'graph:addNode', target: GRAPH, value: 'C' },
  { type: 'recursion:define', plan: DEMO_RECURSION_PLAN },
  { type: 'recursion:start' },
];

/** 示例中的边按顶点值书写，构建时再换成顶点 id。 */
export const DEMO_GRAPH_EDGES: ReadonlyArray<{
  readonly from: string;
  readonly to: string;
  readonly directed: boolean;
}> = [
  { from: 'S', to: 'A', directed: true },
  { from: 'S', to: 'B', directed: true },
  { from: 'A', to: 'C', directed: true },
  { from: 'B', to: 'C', directed: false },
];

export const DEMO_FINAL_NOTE = '示例结束：拖动时间轴或点击播放，回看每一步变化。';

/** 构造一个完整示例历史，并停在第一帧等待用户播放。 */
export function buildDemoHistory(): History {
  let history = createHistory();

  for (const step of DEMO_STEPS) {
    const result = executeOperation(history, step);
    if (!result.ok) continue;
    history = result.history;
    if (step.type === 'recursion:start') {
      history = runRecursion(history).history;
    }
  }

  const idOf = (value: string): string =>
    getCurrentFrame(history).scene.graphs
      .find((item) => item.id === GRAPH)
      ?.nodes.find((node) => node.value === value)?.id ?? '';

  for (const edge of DEMO_GRAPH_EDGES) {
    const result = executeOperation(history, {
      type: 'graph:addEdge',
      target: GRAPH,
      from: idOf(edge.from),
      to: idOf(edge.to),
      directed: edge.directed,
    });
    if (result.ok) history = result.history;
  }

  const note = executeOperation(history, { type: 'note', text: DEMO_FINAL_NOTE });
  if (note.ok) history = note.history;

  return { ...history, pointer: 0 };
}
