/**
 * 递归函数的「定义」与「执行位置」：不涉及历史帧，可被 operations.ts 安全引用。
 *
 * 设计：用户只写「函数名 + 变量表 + 按顺序做什么」。
 * 代码块里的每一行是一条语句，推进一步执行一行；循环块按 for 语义展开。
 * 什么时候停止递归仍由用户在运行时决定。
 */

import { isIdentifier, parseStatement } from './values';
import { formatValue, parseInitial, VAR_KIND_LABELS } from './values';
import type { FrameExec, PlanItem, RecursionPlan, RuntimeValue, VarDef } from './types';
import type { Primitive } from './values';

export const MAX_PLAN_ITEMS = 12;
export const MAX_BLOCK_LINES = 8;
export const MAX_PLAN_VARS = 12;
export const MAX_LOOP_DEPTH = 2;
export const MAX_PLAN_LABEL_LENGTH = 24;

/** 去掉首尾空格后的计划。 */
export function normalizePlan(plan: RecursionPlan): RecursionPlan {
  const normalizeItems = (items: readonly PlanItem[]): PlanItem[] =>
    items.map((item) => {
      if (item.kind === 'block') {
        return {
          kind: 'block',
          id: item.id,
          label: item.label.trim(),
          code: item.code.map((line) => line.trim()),
        };
      }
      if (item.kind === 'call') {
        return {
          kind: 'call',
          id: item.id,
          label: item.label.trim(),
          args: item.args.map((arg) => arg.trim()),
        };
      }
      return {
        kind: 'loop',
        id: item.id,
        label: item.label.trim(),
        varName: item.varName.trim(),
        from: item.from.trim(),
        to: item.to.trim(),
        body: normalizeItems(item.body),
      };
    });

  return {
    fn: plan.fn.trim(),
    vars: plan.vars.map((item) => ({
      name: item.name.trim(),
      kind: item.kind,
      initial: item.initial.trim(),
      isParam: item.isParam,
    })),
    items: normalizeItems(plan.items),
  };
}

interface CheckCtx {
  readonly names: ReadonlySet<string>;
  readonly params: readonly VarDef[];
  readonly ids: Set<string>;
  error: string | null;
}

function checkItems(items: readonly PlanItem[], ctx: CheckCtx, depth: number): void {
  if (ctx.error) return;
  for (const item of items) {
    if (ctx.error) return;
    if (!item.id) {
      ctx.error = '有一个步骤缺少标识';
      return;
    }
    if (ctx.ids.has(item.id)) {
      ctx.error = '步骤标识重复了';
      return;
    }
    ctx.ids.add(item.id);
    if (!item.label) {
      ctx.error = '每个步骤都要有名字';
      return;
    }
    if (Array.from(item.label).length > MAX_PLAN_LABEL_LENGTH) {
      ctx.error = `步骤名最多 ${MAX_PLAN_LABEL_LENGTH} 个字符`;
      return;
    }

    if (item.kind === 'block') {
      if (item.code.length === 0) {
        ctx.error = `${item.label} 里还没有代码`;
        return;
      }
      if (item.code.length > MAX_BLOCK_LINES) {
        ctx.error = `${item.label} 最多 ${MAX_BLOCK_LINES} 行`;
        return;
      }
      for (const line of item.code) {
        if (line.trim().length === 0) {
          ctx.error = `${item.label} 里有空行`;
          return;
        }
        try {
          const statement = parseStatement(line);
          if (!ctx.names.has(statement.name)) {
            ctx.error = `${item.label} 里的「${statement.name}」没有声明`;
            return;
          }
        } catch (error) {
          ctx.error = `${item.label}：${(error as Error).message}`;
          return;
        }
      }
      continue;
    }

    if (item.kind === 'call') {
      if (item.args.length !== ctx.params.length) {
        ctx.error = `${item.label} 需要 ${ctx.params.length} 个实参（对应 ${
          ctx.params.map((param) => param.name).join('、') || '无参数'
        }）`;
        return;
      }
      if (item.args.some((arg) => arg.trim().length === 0)) {
        ctx.error = `${item.label} 有实参没填`;
        return;
      }
      continue;
    }

    // loop
    if (depth >= MAX_LOOP_DEPTH) {
      ctx.error = `循环最多嵌套 ${MAX_LOOP_DEPTH} 层`;
      return;
    }
    if (!isIdentifier(item.varName)) {
      ctx.error = `${item.label} 的循环变量名不合法`;
      return;
    }
    if (ctx.names.has(item.varName)) {
      ctx.error = `${item.label} 的循环变量「${item.varName}」和已有变量重名`;
      return;
    }
    if (!item.from || !item.to) {
      ctx.error = `${item.label} 的起止范围没填全`;
      return;
    }
    const inner = new Set(ctx.names);
    inner.add(item.varName);
    checkItems(item.body, { ...ctx, names: inner }, depth + 1);
  }
}

/** 校验递归定义；返回中文错误说明，合法时返回 null。 */
export function validateRecursionPlan(raw: RecursionPlan): string | null {
  const plan = normalizePlan(raw);

  if (!plan.fn) return '请输入函数名';
  if (!isIdentifier(plan.fn)) return '函数名只能由字母、数字、下划线组成，且不能以数字开头';
  if (Array.from(plan.fn).length > 40) return '函数名最多 40 个字符';

  if (plan.vars.length > MAX_PLAN_VARS) return `变量最多 ${MAX_PLAN_VARS} 个`;
  const names = new Set<string>();
  for (const variable of plan.vars) {
    if (!variable.name) return '变量名不能为空';
    if (!isIdentifier(variable.name)) return `变量名「${variable.name}」不合法`;
    if (names.has(variable.name)) return `变量名「${variable.name}」重复了`;
    names.add(variable.name);
    try {
      parseInitial(variable.kind, variable.initial);
    } catch (error) {
      return `变量「${variable.name}」的初值有问题：${(error as Error).message}`;
    }
  }

  if (plan.items.length === 0) return '请至少添加一个执行步骤';
  if (plan.items.length > MAX_PLAN_ITEMS) return `顶层步骤最多 ${MAX_PLAN_ITEMS} 个`;

  const ctx: CheckCtx = {
    names,
    params: plan.vars.filter((item) => item.isParam),
    ids: new Set<string>(),
    error: null,
  };
  checkItems(plan.items, ctx, 0);
  return ctx.error;
}

/** 按路径找到当前容器（根或某个循环体）里的步骤。 */
export function resolveItems(plan: RecursionPlan, path: readonly string[]): readonly PlanItem[] {
  let items: readonly PlanItem[] = plan.items;
  for (const id of path) {
    const loop = items.find(
      (item): item is Extract<PlanItem, { kind: 'loop' }> => item.kind === 'loop' && item.id === id,
    );
    if (!loop) return [];
    items = loop.body;
  }
  return items;
}

/** 当前执行到的那一项（没有则为 null）。 */
export function currentItem(plan: RecursionPlan, exec: FrameExec): PlanItem | null {
  const items = resolveItems(plan, exec.path);
  return items[exec.index] ?? null;
}

/** 当前这一层是否已经没有步骤可执行（可以返回）。 */
export function isFrameFinished(plan: RecursionPlan, exec: FrameExec): boolean {
  return exec.path.length === 0 && exec.index >= plan.items.length;
}

/** 一句话说明这个递归函数的执行顺序。 */
export function describePlan(plan: RecursionPlan): string {
  const params = plan.vars
    .filter((item) => item.isParam)
    .map((item) => `${item.name}: ${VAR_KIND_LABELS[item.kind]}`);
  const locals = plan.vars.filter((item) => !item.isParam);
  const parts = plan.items.map((item) => item.label).join(' → ');
  const localText =
    locals.length > 0 ? `；局部变量 ${locals.map((item) => item.name).join('、')}` : '';
  return `已定义递归函数 ${plan.fn}(${params.join(', ') || '无参数'})${localText}。进入后依次执行 ${parts}。什么时候停止递归，由你在运行时决定。`;
}

/** 变量初值的显示文本。 */
export function describeVariable(variable: VarDef): string {
  try {
    return `${variable.name} = ${formatValue(parseInitial(variable.kind, variable.initial))}`;
  } catch {
    return `${variable.name} = ?`;
  }
}


/** 栈帧里某个变量的显示文本：列表从堆里取当前内容。 */
export function formatRuntimeValue(
  value: RuntimeValue,
  heap: Readonly<Record<string, readonly Primitive[]>>,
): string {
  if (typeof value === 'object') {
    const list = heap[value.ref];
    return formatValue(list ? [...list] : []);
  }
  return formatValue(value);
}
