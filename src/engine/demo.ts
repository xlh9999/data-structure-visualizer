import { createHistory, executeOperation, getCurrentFrame } from './history';
import { runRecursion } from './recursion';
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

/** 示例中固定的操作序列；递归开始后会自动推进若干步。 */
export const DEMO_STEPS: readonly Operation[] = [
  { type: 'note', text: '示例路线：数组 → 栈 → 队列 → 树 → 图 → 递归。' },
  { type: 'array:set', values: '3, 1, 4', capacity: 6 },
  { type: 'array:append', value: '5' },
  { type: 'array:insert', index: 2, value: '9' },
  { type: 'array:swap', i: 0, j: 3 },
  { type: 'array:update', index: 4, value: '8' },
  { type: 'array:delete', index: 1 },
  { type: 'stack:push', value: 'A' },
  { type: 'stack:push', value: 'B' },
  { type: 'stack:peek' },
  { type: 'stack:pop' },
  { type: 'queue:enqueue', value: '任务一' },
  { type: 'queue:enqueue', value: '任务二' },
  { type: 'queue:configure', kind: 'deque' },
  { type: 'queue:pushFront', value: '任务零' },
  { type: 'queue:dequeue' },
  { type: 'queue:configure', kind: 'circular', capacity: 4 },
  { type: 'queue:enqueue', value: '任务三' },
  { type: 'tree:set', values: 'A, B, C, D, E, F, G' },
  { type: 'tree:insert', value: '' },
  { type: 'graph:addNode', value: 'S' },
  { type: 'graph:addNode', value: 'A' },
  { type: 'graph:addNode', value: 'B' },
  { type: 'graph:addNode', value: 'C' },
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
    getCurrentFrame(history).scene.graphNodes.find((node) => node.value === value)?.id ?? '';

  for (const edge of DEMO_GRAPH_EDGES) {
    const result = executeOperation(history, {
      type: 'graph:addEdge',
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
