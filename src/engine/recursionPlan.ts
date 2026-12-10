/**
 * 递归函数的「定义」与「执行状态」：不涉及历史帧，可被 operations.ts 安全引用。
 *
 * 设计原则：用户只需要描述「进入函数后按什么顺序做什么」。
 * 什么时候停止递归、这一层返回什么，都由用户在运行时手动决定，
 * 因此这里没有参数、终止条件和返回值表达式。
 */

import type { CallFrame, FrameStep, PlanItem, RecursionPlan } from './types';

export const MAX_PLAN_ITEMS = 8;
export const MAX_PLAN_CALLS = 3;
export const MAX_PLAN_BLOCKS = 6;
export const MAX_PLAN_LABEL_LENGTH = 24;

/** 去掉首尾空格后的计划。 */
export function normalizePlan(plan: RecursionPlan): RecursionPlan {
  return {
    fn: plan.fn.trim(),
    items: plan.items.map((item) =>
      item.kind === 'call'
        ? { kind: 'call', id: item.id, label: item.label.trim() }
        : {
            kind: 'block',
            id: item.id,
            label: item.label.trim(),
            ...(item.note !== undefined && item.note.trim().length > 0
              ? { note: item.note.trim() }
              : {}),
          },
    ),
  };
}

export function callCount(plan: RecursionPlan): number {
  return plan.items.filter((item) => item.kind === 'call').length;
}

/** 校验用户填写的递归定义；返回中文错误说明，合法时返回 null。 */
export function validateRecursionPlan(raw: RecursionPlan): string | null {
  const plan = normalizePlan(raw);

  if (!plan.fn) return '请输入函数名';
  if (Array.from(plan.fn).length > 40) return '函数名最多 40 个字符';

  if (plan.items.length === 0) return '请至少添加一个执行步骤（代码块或递归调用）';
  if (plan.items.length > MAX_PLAN_ITEMS) return `执行步骤最多 ${MAX_PLAN_ITEMS} 个`;

  const ids = new Set<string>();
  for (const item of plan.items) {
    if (!item.id) return '执行步骤缺少标识';
    if (ids.has(item.id)) return '执行步骤的标识重复了';
    ids.add(item.id);
    if (!item.label) return '执行步骤的名称不能为空';
    if (Array.from(item.label).length > MAX_PLAN_LABEL_LENGTH) {
      return `执行步骤的名称最多 ${MAX_PLAN_LABEL_LENGTH} 个字符`;
    }
  }

  const calls = callCount(plan);
  const blocks = plan.items.length - calls;
  if (calls === 0) return '递归函数里至少要有一次递归调用';
  if (calls > MAX_PLAN_CALLS) return `一个函数里最多 ${MAX_PLAN_CALLS} 次递归调用`;
  if (blocks > MAX_PLAN_BLOCKS) return `代码块最多 ${MAX_PLAN_BLOCKS} 个`;

  return null;
}

/** 按计划生成一个全新栈帧的步骤列表。 */
export function buildFrameSteps(plan: RecursionPlan): FrameStep[] {
  return plan.items.map((item) => ({
    id: item.id,
    label: item.label,
    kind: item.kind,
    status: 'pending' as const,
    ...(item.kind === 'block' && item.note !== undefined ? { note: item.note } : {}),
  }));
}

/** 帧里下一项还没执行的步骤下标；全部执行完返回 -1。 */
export function nextPendingIndex(frame: CallFrame): number {
  if (!frame.steps) return -1;
  return frame.steps.findIndex((step) => step.status === 'pending');
}

/** 帧里是否还有没执行完的步骤。 */
export function hasPendingSteps(frame: CallFrame): boolean {
  return nextPendingIndex(frame) >= 0;
}

/**
 * 这一层最后一次递归调用带回的值。
 * 步骤全部执行完后，默认就把它原样返回给上一层。
 */
export function lastReturnValue(frame: CallFrame): string | null {
  for (let index = (frame.steps?.length ?? 0) - 1; index >= 0; index -= 1) {
    const step = frame.steps?.[index];
    if (!step || step.kind !== 'call' || step.status !== 'done') continue;
    return step.returnValue ?? null;
  }
  return null;
}

/** 已经执行完的代码块数量（用于说明「代码块不会入栈」）。 */
export function doneBlockCount(frame: CallFrame): number {
  return (frame.steps ?? []).filter((step) => step.kind === 'block' && step.status === 'done').length;
}

function describeItem(item: PlanItem): string {
  return item.label;
}

/** 一句话说明这个递归函数的执行顺序。 */
export function describePlan(plan: RecursionPlan): string {
  const order = plan.items.map(describeItem).join(' → ');
  return `已定义递归函数 ${plan.fn}：进入后依次执行 ${order}。什么时候停止递归，由你在运行时决定。`;
}
