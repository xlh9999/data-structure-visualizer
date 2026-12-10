import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { isRecursionActive } from '../engine/recursion';
import {
  hasPendingSteps,
  lastReturnValue,
  MAX_PLAN_BLOCKS,
  MAX_PLAN_CALLS,
  MAX_PLAN_ITEMS,
  nextPendingIndex,
} from '../engine/recursionPlan';
import type { Operation, PlanItem, RecursionPlan, Scene } from '../engine/types';
import { useAppStore } from '../store/useAppStore';

interface FormProps {
  readonly scene: Scene;
}

interface DraftItem {
  readonly id: string;
  readonly kind: 'block' | 'call';
  readonly note: string;
}

function useExecute(): (op: Operation) => boolean {
  return useAppStore((state) => state.execute);
}

function uniqueId(prefix: string, taken: ReadonlySet<string>): string {
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/** 列表里每一项的显示名：代码块 / 递归调用按出现顺序编号。 */
function labelsOf(items: readonly DraftItem[]): string[] {
  let blocks = 0;
  let calls = 0;
  return items.map((item) =>
    item.kind === 'call' ? `递归调用${(calls += 1)}` : `代码块${(blocks += 1)}`,
  );
}

const DEFAULT_ITEMS: DraftItem[] = [
  { id: 'b1', kind: 'block', note: '进入函数后先做的事' },
  { id: 'c1', kind: 'call', note: '' },
  { id: 'b2', kind: 'block', note: '递归返回后接着做的事' },
];

export function RecursionForm({ scene }: FormProps) {
  const execute = useExecute();
  const runRecursion = useAppStore((state) => state.runRecursion);
  const saved = scene.recursionPlan;

  const [fn, setFn] = useState('sum');
  const [items, setItems] = useState<DraftItem[]>(DEFAULT_ITEMS);
  const [retValue, setRetValue] = useState('1');

  // 载入示例 / 导入 JSON 后，把已保存的定义回填到表单
  useEffect(() => {
    if (!saved) return;
    setFn(saved.fn);
    setItems(
      saved.items.map((item) => ({
        id: item.id,
        kind: item.kind,
        note: item.kind === 'block' ? (item.note ?? '') : '',
      })),
    );
  }, [saved]);

  const active = isRecursionActive(scene);
  const top = scene.callStack[scene.callStack.length - 1];
  const frame = top?.steps ? top : undefined;
  const readyToReturn = Boolean(frame && !hasPendingSteps(frame));
  const index = frame ? nextPendingIndex(frame) : -1;
  const nextStep = index >= 0 ? frame?.steps?.[index] : undefined;

  // 这一层可以返回时，默认把它子调用带回的值填进「返回值」
  useEffect(() => {
    if (!frame || !readyToReturn) return;
    const value = lastReturnValue(frame);
    if (value !== null) setRetValue(value);
  }, [frame?.id, readyToReturn]);

  const labels = labelsOf(items);
  const callTotal = items.filter((item) => item.kind === 'call').length;
  const blockTotal = items.length - callTotal;

  const buildPlan = (): RecursionPlan => {
    const planItems: PlanItem[] = items.map((item, position) =>
      item.kind === 'call'
        ? { kind: 'call', id: item.id, label: labels[position] ?? '递归调用' }
        : {
            kind: 'block',
            id: item.id,
            label: labels[position] ?? '代码块',
            ...(item.note.trim() ? { note: item.note.trim() } : {}),
          },
    );
    return { fn, items: planItems };
  };

  const handleDefine = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'recursion:define', plan: buildPlan() });
  };

  const addItem = (kind: 'block' | 'call') => {
    if (items.length >= MAX_PLAN_ITEMS) return;
    if (kind === 'call' && callTotal >= MAX_PLAN_CALLS) return;
    if (kind === 'block' && blockTotal >= MAX_PLAN_BLOCKS) return;
    setItems([
      ...items,
      {
        id: uniqueId(kind === 'call' ? 'c' : 'b', new Set(items.map((item) => item.id))),
        kind,
        note: '',
      },
    ]);
  };

  const moveItem = (position: number, delta: number) => {
    const target = position + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(position, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    setItems(next);
  };

  const removeItem = (id: string) => {
    setItems(items.filter((item) => item.id !== id));
  };

  const handleStart = () => {
    setRetValue('1');
    execute({ type: 'recursion:start' });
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
            value={fn}
            onChange={(event) => setFn(event.target.value)}
            placeholder="sum"
            maxLength={40}
            aria-label="递归函数名"
          />
        </label>

        <div className="plan-block">
          <div className="plan-head">
            <span className="field-label">进入函数后，按这个顺序执行</span>
            <span className="hint">用 ↑ ↓ 调整顺序</span>
          </div>

          {items.map((item, position) => (
            <div className={`plan-item is-${item.kind}`} key={item.id}>
              <div className="plan-item-head">
                <span className="plan-badge">{labels[position]}</span>
                <span className="plan-item-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => moveItem(position, -1)}
                    disabled={position === 0}
                    aria-label={`上移 ${labels[position]}`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => moveItem(position, 1)}
                    disabled={position === items.length - 1}
                    aria-label={`下移 ${labels[position]}`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => removeItem(item.id)}
                    aria-label={`删除 ${labels[position]}`}
                  >
                    删除
                  </button>
                </span>
              </div>
              {item.kind === 'block' ? (
                <input
                  className="input"
                  value={item.note}
                  onChange={(event) =>
                    setItems(
                      items.map((entry) =>
                        entry.id === item.id ? { ...entry, note: event.target.value } : entry,
                      ),
                    )
                  }
                  placeholder="这一块做什么（可不填）"
                  maxLength={40}
                  aria-label={`${labels[position]} 的说明`}
                />
              ) : (
                <p className="hint plan-call-hint">
                  执行到这里就压入新的一层，等它返回后继续往下走。
                </p>
              )}
            </div>
          ))}

          <div className="btn-grid two">
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={() => addItem('block')}
              disabled={items.length >= MAX_PLAN_ITEMS || blockTotal >= MAX_PLAN_BLOCKS}
            >
              添加代码块
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={() => addItem('call')}
              disabled={items.length >= MAX_PLAN_ITEMS || callTotal >= MAX_PLAN_CALLS}
            >
              添加递归调用
            </button>
          </div>
        </div>

        <p className="hint">
          只写顺序就够了：什么时候停止递归、这一层返回什么，运行的时候由你决定。
        </p>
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
          onClick={handleStart}
          disabled={!saved || active}
        >
          开始递归
        </button>

        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => execute({ type: 'recursion:step' })}
          disabled={!active || !nextStep}
        >
          {nextStep
            ? nextStep.kind === 'call'
              ? `推进一步：${nextStep.label}（入栈）`
              : `推进一步：执行 ${nextStep.label}`
            : '推进一步'}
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
          不想再往下递归时点「结束这一层并返回」；这一层的步骤做完了就点「执行返回」。每次返回都会写进舞台上的「返回记录」。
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
