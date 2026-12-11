import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { canReturnTop, isRecursionActive } from '../engine/recursion';
import { MAX_LOOP_DEPTH, MAX_PLAN_ITEMS, MAX_PLAN_VARS } from '../engine/recursionPlan';
import type { Operation, PlanItem, RecursionPlan, Scene, VarDef } from '../engine/types';
import { VAR_KIND_LABELS } from '../engine/values';
import type { VarKind } from '../engine/values';
import { useAppStore } from '../store/useAppStore';

interface FormProps {
  readonly scene: Scene;
}

const KINDS: readonly VarKind[] = ['number', 'string', 'boolean', 'numbers', 'strings'];
const KIND_PLACEHOLDER: Record<VarKind, string> = {
  number: '0',
  string: 'abc',
  boolean: 'false',
  numbers: '1 2 3',
  strings: 'a b c',
};

function useExecute(): (op: Operation) => boolean {
  return useAppStore((state) => state.execute);
}

let counter = 0;
function nextId(prefix: string, taken: ReadonlySet<string>): string {
  counter += 1;
  let id = `${prefix}${counter}`;
  while (taken.has(id)) {
    counter += 1;
    id = `${prefix}${counter}`;
  }
  return id;
}

function collectIds(items: readonly PlanItem[], into = new Set<string>()): Set<string> {
  for (const item of items) {
    into.add(item.id);
    if (item.kind === 'loop') collectIds(item.body, into);
  }
  return into;
}

/** 按顺序给每一类步骤编号：代码块1、循环1、递归调用1… */
function labelOf(item: PlanItem, items: readonly PlanItem[], index: number): string {
  const sameKindBefore = items
    .slice(0, index)
    .filter((entry) => entry.kind === item.kind).length;
  const prefix = item.kind === 'block' ? '代码块' : item.kind === 'loop' ? '循环' : '递归调用';
  return `${prefix}${sameKindBefore + 1}`;
}

const DEMO: RecursionPlan = {
  fn: 'backtrack',
  vars: [
    { name: 'first', kind: 'number', initial: '0', isParam: true },
    { name: 'n', kind: 'number', initial: '4', isParam: true },
    { name: 'output', kind: 'numbers', initial: '1 2 3 4', isParam: true },
  ],
  items: [
    {
      kind: 'loop',
      id: 'l1',
      label: '循环1',
      varName: 'i',
      from: 'first',
      to: 'n',
      body: [
        { kind: 'block', id: 'b1', label: '代码块1', code: ['swap(output, first, i)'] },
        { kind: 'call', id: 'c1', label: '递归调用1', args: ['first + 1', 'n', 'output'] },
        { kind: 'block', id: 'b2', label: '代码块2', code: ['swap(output, first, i)'] },
      ],
    },
  ],
};

function toDraft(plan: RecursionPlan): RecursionPlan {
  return {
    fn: plan.fn,
    vars: plan.vars.map((item) => ({ ...item })),
    items: plan.items.map(function copy(item): PlanItem {
      return item.kind === 'loop' ? { ...item, body: item.body.map(copy) } : { ...item };
    }),
  };
}

function patchItem(
  items: readonly PlanItem[],
  id: string,
  patch: (item: PlanItem) => PlanItem,
): PlanItem[] {
  return items.map((item) => {
    if (item.id === id) return patch(item);
    if (item.kind === 'loop') return { ...item, body: patchItem(item.body, id, patch) };
    return item;
  });
}

function removeItem(items: readonly PlanItem[], id: string): PlanItem[] {
  return items
    .filter((item) => item.id !== id)
    .map((item) =>
      item.kind === 'loop' ? { ...item, body: removeItem(item.body, id) } : item,
    );
}

function moveItem(items: readonly PlanItem[], id: string, delta: number): PlanItem[] {
  const index = items.findIndex((item) => item.id === id);
  if (index >= 0) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return [...items];
    const next = [...items];
    const [moved] = next.splice(index, 1);
    if (moved) next.splice(target, 0, moved);
    return next;
  }
  return items.map((item) =>
    item.kind === 'loop' ? { ...item, body: moveItem(item.body, id, delta) } : item,
  );
}

function countItems(items: readonly PlanItem[]): number {
  return items.reduce((sum, item) => sum + 1 + (item.kind === 'loop' ? countItems(item.body) : 0), 0);
}

function ItemList({
  items,
  onChange,
  params,
  depth,
}: {
  readonly items: readonly PlanItem[];
  readonly onChange: (items: PlanItem[]) => void;
  readonly params: readonly VarDef[];
  readonly depth: number;
}) {
  const taken = collectIds(items);
  const add = (kind: 'block' | 'call' | 'loop') => {
    if (countItems(items) >= MAX_PLAN_ITEMS) return;
    if (kind === 'block') {
      onChange([
        ...items,
        { kind: 'block', id: nextId('b', taken), label: '', code: [''] },
      ]);
    } else if (kind === 'call') {
      onChange([
        ...items,
        {
          kind: 'call',
          id: nextId('c', taken),
          label: '',
          args: params.map(() => ''),
        },
      ]);
    } else {
      if (depth >= MAX_LOOP_DEPTH) return;
      onChange([
        ...items,
        {
          kind: 'loop',
          id: nextId('l', taken),
          label: '',
          varName: 'i',
          from: '0',
          to: 'n',
          body: [],
        },
      ]);
    }
  };

  return (
    <div className="plan-list">
      {items.map((item, index) => {
        const label = labelOf(item, items, index);
        return (
          <div className={`plan-item is-${item.kind}`} key={item.id}>
            <div className="plan-item-head">
              <span className="plan-badge">{label}</span>
              <span className="plan-item-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => onChange(moveItem(items, item.id, -1))}
                  disabled={index === 0}
                  aria-label={`上移 ${label}`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => onChange(moveItem(items, item.id, 1))}
                  disabled={index === items.length - 1}
                  aria-label={`下移 ${label}`}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => onChange(removeItem(items, item.id))}
                  aria-label={`删除 ${label}`}
                >
                  删除
                </button>
              </span>
            </div>

            {item.kind === 'block' ? (
              <>
                <textarea
                  className="input textarea code-input"
                  value={item.code.join('\n')}
                  onChange={(event) => {
                    const code = event.target.value.split('\n');
                    onChange(patchItem(items, item.id, (entry) => ({ ...entry, code })));
                  }}
                  rows={Math.min(6, Math.max(2, item.code.length + 1))}
                  spellCheck={false}
                  placeholder={'每行一条语句，例如：\nfirst = first + 1\noutput.add(x)\nswap(output, first, i)'}
                  aria-label={`${label} 的代码`}
                />
                <p className="hint">
                  推进一步执行一行。可用：赋值、++ / --、list.add / removeAt / remove / set / clear、swap(list, i, j)。
                </p>
              </>
            ) : null}

            {item.kind === 'call' ? (
              <div className="plan-args">
                {params.length === 0 ? (
                  <p className="hint">没有参数，这次调用不传值。</p>
                ) : (
                  params.map((param, position) => (
                    <label className="field" key={`${item.id}-${param.name}`}>
                      <span className="field-label">传给 {param.name}</span>
                      <input
                        className="input"
                        value={item.args[position] ?? ''}
                        onChange={(event) => {
                          const args = [...item.args];
                          args[position] = event.target.value;
                          onChange(
                            patchItem(items, item.id, (entry) =>
                              entry.kind === 'call' ? { ...entry, args } : entry,
                            ),
                          );
                        }}
                        placeholder={param.name}
                        maxLength={80}
                        aria-label={`${label} 传给 ${param.name} 的值`}
                      />
                    </label>
                  ))
                )}
              </div>
            ) : null}

            {item.kind === 'loop' ? (
              <div className="loop-editor">
                <div className="field-grid three">
                  <label className="field">
                    <span className="field-label">循环变量</span>
                    <input
                      className="input"
                      value={item.varName}
                      onChange={(event) =>
                        onChange(
                          patchItem(items, item.id, (entry) =>
                            entry.kind === 'loop'
                              ? { ...entry, varName: event.target.value }
                              : entry,
                          ),
                        )
                      }
                      maxLength={24}
                      aria-label={`${label} 的循环变量`}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">从（含）</span>
                    <input
                      className="input"
                      value={item.from}
                      onChange={(event) =>
                        onChange(
                          patchItem(items, item.id, (entry) =>
                            entry.kind === 'loop' ? { ...entry, from: event.target.value } : entry,
                          ),
                        )
                      }
                      maxLength={40}
                      aria-label={`${label} 的起点`}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">到（不含）</span>
                    <input
                      className="input"
                      value={item.to}
                      onChange={(event) =>
                        onChange(
                          patchItem(items, item.id, (entry) =>
                            entry.kind === 'loop' ? { ...entry, to: event.target.value } : entry,
                          ),
                        )
                      }
                      maxLength={40}
                      aria-label={`${label} 的终点`}
                    />
                  </label>
                </div>
                <div className="loop-body">
                  <span className="field-label">循环体</span>
                  <ItemList
                    items={item.body}
                    onChange={(body) =>
                      onChange(
                        patchItem(items, item.id, (entry) =>
                          entry.kind === 'loop' ? { ...entry, body } : entry,
                        ),
                      )
                    }
                    params={params}
                    depth={depth + 1}
                  />
                </div>
              </div>
            ) : null}
          </div>
        );
      })}

      <div className="btn-grid three">
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => add('block')}
          disabled={countItems(items) >= MAX_PLAN_ITEMS}
        >
          + 代码块
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => add('loop')}
          disabled={countItems(items) >= MAX_PLAN_ITEMS || depth >= MAX_LOOP_DEPTH}
        >
          + 循环
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => add('call')}
          disabled={countItems(items) >= MAX_PLAN_ITEMS}
        >
          + 递归调用
        </button>
      </div>
    </div>
  );
}

export function RecursionForm({ scene }: FormProps) {
  const execute = useExecute();
  const runRecursion = useAppStore((state) => state.runRecursion);
  const saved = scene.recursionPlan;

  const [draft, setDraft] = useState<RecursionPlan>(DEMO);
  const [retValue, setRetValue] = useState('1');

  useEffect(() => {
    if (saved) setDraft(toDraft(saved));
  }, [saved]);

  const active = isRecursionActive(scene);
  const top = scene.callStack[scene.callStack.length - 1];
  const readyToReturn = canReturnTop(scene);
  const params = draft.vars.filter((item) => item.isParam);

  const updateVar = (index: number, patch: Partial<VarDef>) => {
    setDraft((plan) => ({
      ...plan,
      vars: plan.vars.map((item, position) =>
        position === index ? { ...item, ...patch } : item,
      ),
    }));
  };

  const addVar = (isParam: boolean) => {
    if (draft.vars.length >= MAX_PLAN_VARS) return;
    setDraft((plan) => ({
      ...plan,
      vars: [
        ...plan.vars,
        {
          name: isParam ? `p${plan.vars.filter((item) => item.isParam).length + 1}` : `v${plan.vars.length + 1}`,
          kind: 'number',
          initial: '0',
          isParam,
        },
      ],
    }));
  };

  const removeVar = (index: number) => {
    setDraft((plan) => ({ ...plan, vars: plan.vars.filter((_, position) => position !== index) }));
  };

  const buildPlan = (): RecursionPlan => {
    const relabel = (items: readonly PlanItem[]): PlanItem[] =>
      items.map((item, index) => {
        const label = labelOf(item, items, index);
        if (item.kind === 'loop') return { ...item, label, body: relabel(item.body) };
        if (item.kind === 'call') {
          return { ...item, label, args: params.map((_, position) => item.args[position] ?? '') };
        }
        return { ...item, label, code: item.code };
      });
    return { fn: draft.fn, vars: draft.vars, items: relabel(draft.items) };
  };

  const handleDefine = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'recursion:define', plan: buildPlan() });
  };

  const varRows = (isParam: boolean) => {
    const rows = draft.vars
      .map((item, index) => ({ item, index }))
      .filter((entry) => entry.item.isParam === isParam);
    return (
      <>
        {rows.map(({ item, index }) => (
          <div className="var-row" key={`${isParam ? 'p' : 'v'}-${index}`}>
            <input
              className="input"
              value={item.name}
              onChange={(event) => updateVar(index, { name: event.target.value })}
              placeholder="名字"
              maxLength={24}
              aria-label={`${isParam ? '参数' : '局部变量'}名 ${index + 1}`}
            />
            <select
              className="input select"
              value={item.kind}
              onChange={(event) => updateVar(index, { kind: event.target.value as VarKind })}
              aria-label={`${item.name || '变量'}的类型`}
            >
              {KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {VAR_KIND_LABELS[kind]}
                </option>
              ))}
            </select>
            <input
              className="input"
              value={item.initial}
              onChange={(event) => updateVar(index, { initial: event.target.value })}
              placeholder={KIND_PLACEHOLDER[item.kind]}
              maxLength={80}
              aria-label={`${item.name || '变量'}的初值`}
            />
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => removeVar(index)}
              aria-label={`删除变量 ${item.name}`}
            >
              ✕
            </button>
          </div>
        ))}
      </>
    );
  };

  return (
    <div className="form-stack">
      <form className="op-section" onSubmit={handleDefine}>
        <div className="section-head">
          <span className="section-label">递归函数</span>
          <span className="section-hint">{saved ? `已保存：${saved.fn}` : '尚未定义'}</span>
        </div>

        <label className="field">
          <span className="field-label">函数名</span>
          <input
            className="input"
            value={draft.fn}
            onChange={(event) => setDraft((plan) => ({ ...plan, fn: event.target.value }))}
            placeholder="backtrack"
            maxLength={40}
            aria-label="递归函数名"
          />
        </label>

        <div className="plan-block">
          <div className="plan-head">
            <span className="field-label">参数（递归调用时传值）</span>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => addVar(true)}
              disabled={draft.vars.length >= MAX_PLAN_VARS}
            >
              + 参数
            </button>
          </div>
          {varRows(true)}
          {params.length === 0 ? <p className="hint">没有参数也可以，递归时不传值。</p> : null}
        </div>

        <div className="plan-block">
          <div className="plan-head">
            <span className="field-label">局部变量（每层进入时重新初始化）</span>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => addVar(false)}
              disabled={draft.vars.length >= MAX_PLAN_VARS}
            >
              + 局部变量
            </button>
          </div>
          {varRows(false)}
        </div>

        <div className="plan-block">
          <div className="plan-head">
            <span className="field-label">进入函数后，按这个顺序执行</span>
            <span className="hint">代码块一行一条语句</span>
          </div>
          <ItemList
            items={draft.items}
            onChange={(items) => setDraft((plan) => ({ ...plan, items }))}
            params={params}
            depth={0}
          />
        </div>

        <button type="submit" className="btn btn-primary btn-block" disabled={active}>
          保存定义
        </button>
        {active ? <p className="hint">递归进行中不能改定义，先把栈清空。</p> : null}
      </form>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">运行递归</span>
          <span className="section-hint">
            {active ? `当前栈顶：第 ${top?.ordinal ?? top?.depth} 次调用` : '未开始 / 已结束'}
          </span>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => {
            setRetValue('1');
            execute({ type: 'recursion:start' });
          }}
          disabled={!saved || active}
        >
          开始递归
        </button>

        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => execute({ type: 'recursion:step' })}
          disabled={!active || readyToReturn}
        >
          推进一步（执行下一行 / 下一轮 / 入栈）
        </button>

        <label className="field">
          <span className="field-label">这一层的返回值</span>
          <input
            className="input"
            value={retValue}
            onChange={(event) => setRetValue(event.target.value)}
            placeholder="例如 1"
            maxLength={24}
            aria-label="这一层的返回值"
          />
        </label>

        <div className="btn-grid two">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => execute({ type: 'recursion:end', value: retValue })}
            disabled={!active}
          >
            结束这一层并返回
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => execute({ type: 'recursion:return', value: retValue })}
            disabled={!readyToReturn}
          >
            执行返回
          </button>
        </div>

        <p className="hint">
          不想再往下递归时点「结束这一层并返回」；这一层做完了就点「执行返回」。每次返回都会写进下方「返回记录」。
        </p>

        <button
          type="button"
          className="btn btn-ghost btn-block"
          onClick={() => runRecursion({ maxDepth: 1, value: retValue })}
          disabled={!active}
        >
          自动返回到底（从内到外依次弹栈）
        </button>
      </div>
    </div>
  );
}
