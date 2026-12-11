import { executeOperation, getCurrentFrame } from './history';
import { currentItem, isFrameFinished } from './recursionPlan';
import type { History, Scene } from './types';

export const MAX_RECURSION_STEPS = 800;

/** 栈顶帧是否属于一次还没结束的递归。 */
export function isRecursionActive(scene: Scene): boolean {
  const top = scene.callStack[scene.callStack.length - 1];
  return Boolean(top && top.exec);
}

/** 当前栈顶这一层是否已经可以返回（步骤都执行完了）。 */
export function canReturnTop(scene: Scene): boolean {
  const top = scene.callStack[scene.callStack.length - 1];
  const plan = scene.recursionPlan;
  return Boolean(top?.exec && plan && isFrameFinished(plan, top.exec));
}

export interface RunRecursionOptions {
  /** 递归最多展开到第几层，到这一层就自动结束并开始返回。 */
  readonly maxDepth?: number;
  /** 手动结束时这一层返回的值。 */
  readonly value?: string;
}

export interface RunRecursionResult {
  readonly history: History;
  readonly steps: number;
  /** 是否已经回退到主程序（递归结束）。 */
  readonly complete: boolean;
}

/**
 * 自动演示：一路推进到指定深度，然后结束这一层，再一层层返回。
 * 手动操作时不需要它 —— 用户自己决定什么时候停止递归。
 */
export function runRecursion(
  history: History,
  options: RunRecursionOptions = {},
): RunRecursionResult {
  const maxDepth = options.maxDepth ?? 3;
  const value = options.value ?? '1';
  let current = history;
  let steps = 0;

  while (steps < MAX_RECURSION_STEPS) {
    const scene = getCurrentFrame(current).scene;
    const plan = scene.recursionPlan;
    const top = scene.callStack[scene.callStack.length - 1];
    if (!plan || !top?.exec) break;

    let operation;
    if (isFrameFinished(plan, top.exec)) {
      operation = { type: 'recursion:return' as const, value };
    } else {
      const item = currentItem(plan, top.exec);
      if (item?.kind === 'call' && top.depth >= maxDepth) {
        operation = { type: 'recursion:end' as const, value };
      } else {
        operation = { type: 'recursion:step' as const };
      }
    }

    const result = executeOperation(current, operation);
    if (!result.ok) break;
    current = result.history;
    steps += 1;
  }

  return {
    history: current,
    steps,
    complete: !isRecursionActive(getCurrentFrame(current).scene),
  };
}
