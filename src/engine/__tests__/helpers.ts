import { expect } from 'vitest';
import { planAnimation } from '../animation';
import type { AnimPlan } from '../animation';
import { diffScene } from '../diff';
import { executeOperation } from '../history';
import { applyOperation } from '../operations';
import { DEFAULT_INSTANCE_IDS } from '../scene';
import type {
  ArrayInstance,
  GraphInstance,
  History,
  InstanceKind,
  MatrixInstance,
  Operation,
  OperationResult,
  QueueInstance,
  Scene,
  StackInstance,
  TreeInstance,
} from '../types';

/**
 * 测试里写操作时可以省略 target：没写就自动补上该结构默认实例的 id。
 * 这样旧用例不必逐条改写，只在需要验证多实例时才显式写 target。
 */
type Loose<T> = T extends { readonly target: string }
  ? Omit<T, 'target'> & { readonly target?: string }
  : T;

export type TestOperation = Loose<Operation>;

const KIND_BY_PREFIX: ReadonlyArray<readonly [string, InstanceKind]> = [
  ['array:', 'array'],
  ['matrix:', 'matrix'],
  ['stack:', 'stack'],
  ['queue:', 'queue'],
  ['tree:', 'tree'],
  ['graph:', 'graph'],
];

/** 把「省略了 target 的操作」补成完整的 Operation。 */
export function toOperation(op: TestOperation): Operation {
  const record = op as { readonly type: string; readonly target?: string };
  if (typeof record.target === 'string' && record.target.length > 0) return op as Operation;
  const found = KIND_BY_PREFIX.find(([prefix]) => record.type.startsWith(prefix));
  if (!found) return op as Operation;
  return { ...op, target: DEFAULT_INSTANCE_IDS[found[1]] } as Operation;
}

export function applyOp(scene: Scene, op: TestOperation): OperationResult {
  return applyOperation(scene, toOperation(op));
}

export function mustApply(scene: Scene, op: TestOperation): Scene {
  const result = applyOp(scene, op);
  if (!result.ok) throw new Error(result.error);
  return result.scene;
}

export function expectFailure(scene: Scene, op: TestOperation, fragment: string): void {
  const result = applyOp(scene, op);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain(fragment);
}

export function executeOp(history: History, op: TestOperation) {
  return executeOperation(history, toOperation(op));
}

export function mustExecute(history: History, op: TestOperation): History {
  const result = executeOp(history, op);
  if (!result.ok) throw new Error(result.error);
  return result.history;
}

/** 按差异生成动画计划（引擎侧要求显式传入 diff）。 */
export function plan(previous: Scene, next: Scene): AnimPlan {
  return planAnimation(previous, next, diffScene(previous, next));
}

/* ------------------------------ 实例取值 ------------------------------ */

export function arrayOf(scene: Scene): ArrayInstance {
  return scene.arrays[0]!;
}

export function matrixOf(scene: Scene): MatrixInstance {
  return scene.matrices[0]!;
}

export function stackOf(scene: Scene): StackInstance {
  return scene.stacks[0]!;
}

export function queueOf(scene: Scene): QueueInstance {
  return scene.queues[0]!;
}

export function treeOf(scene: Scene): TreeInstance {
  return scene.trees[0]!;
}

export function graphOf(scene: Scene): GraphInstance {
  return scene.graphs[0]!;
}
