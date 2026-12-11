import type { ReactNode } from 'react';
import {
  currentItem,
  formatRuntimeValue,
  isFrameFinished,
  resolveItems,
} from '../engine/recursionPlan';
import type { CallFrame, RecursionPlan, Scene } from '../engine/types';
import { useRenderList } from '../hooks/useRenderList';
import type { PanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

/** 当前这一层正在做什么：一句话。 */
function activityOf(plan: RecursionPlan, frame: CallFrame): string {
  if (!frame.exec) return '手动调用';
  if (isFrameFinished(plan, frame.exec)) return '可以返回';
  const item = currentItem(plan, frame.exec);
  if (!item) {
    const loopId = frame.exec.path[frame.exec.path.length - 1];
    const loop = loopId ? frame.exec.loops[loopId] : undefined;
    if (loop) return `第 ${loop.i - loop.from + 1} 轮执行完了，i 即将 +1`;
    return '继续执行';
  }
  if (item.kind === 'block') {
    return `${item.label}：${item.code[frame.exec.line] ?? ''}`;
  }
  if (item.kind === 'call') {
    return `${item.label}（${item.args.join(', ')}）`;
  }
  const state = frame.exec.loops[item.id];
  return `for ${item.varName} = ${state ? state.i : item.from}`;
}

/** 这一层所在的循环（显示第几轮）。 */
function loopOf(plan: RecursionPlan, frame: CallFrame): string | null {
  if (!frame.exec || frame.exec.path.length === 0) return null;
  const outerPath = frame.exec.path.slice(0, -1);
  const loopId = frame.exec.path[frame.exec.path.length - 1]!;
  const items = resolveItems(plan, outerPath);
  const loop = items.find((item) => item.id === loopId);
  if (!loop || loop.kind !== 'loop') return null;
  const state = frame.exec.loops[loopId];
  if (!state) return null;
  return `${loop.varName} = ${state.i} · 第 ${state.i - state.from + 1} / ${state.to - state.from} 轮`;
}

function FrameBox({
  scene,
  plan,
  frame,
  depth,
  isTop,
  exiting = false,
  children,
}: {
  readonly scene: Scene;
  readonly plan: RecursionPlan;
  readonly frame: CallFrame;
  readonly depth: number;
  readonly isTop: boolean;
  readonly exiting?: boolean;
  readonly children?: ReactNode;
}) {
  const vars = Object.entries(frame.vars ?? {});
  const loopText = loopOf(plan, frame);
  const classes = ['rec-nest'];
  if (depth === 0) classes.push('is-outer');
  if (isTop) classes.push('is-top');
  if (exiting) classes.push('is-exiting');

  return (
    <div className={classes.join(' ')}>
      <div className="rec-nest-head">
        <span className="rec-nest-name">
          {frame.ordinal === undefined ? frame.fn : `第 ${frame.ordinal} 次调用`}
          <span className="rec-nest-fn">{frame.fn}()</span>
        </span>
        <span className="rec-nest-depth">深度 {frame.depth}</span>
      </div>
      {vars.length > 0 ? (
        <div className="rec-nest-vars">
          {vars.map(([name, value]) => (
            <span className="var-chip" key={name}>
              <span className="var-key">{name}</span>
              <span className="var-eq">=</span>
              <span className="var-val">{formatRuntimeValue(value, scene.heap)}</span>
            </span>
          ))}
        </div>
      ) : null}
      <div className="rec-nest-now">
        <span className="rec-nest-label">下一步</span>
        <span className="rec-nest-code">{activityOf(plan, frame)}</span>
      </div>
      {loopText ? <div className="rec-nest-loop">{loopText}</div> : null}
      {children ? <div className="rec-nest-children">{children}</div> : null}
    </div>
  );
}

const MAX_VISIBLE_DEPTH = 6;

export function CallStackPanel({ scene, holdMs }: PanelProps) {
  const plan = scene.recursionPlan;
  const stack = scene.callStack;
  const render = useRenderList(stack, Math.min(holdMs, 520));
  const topId = stack[stack.length - 1]?.id ?? null;

  if (!plan) {
    return (
      <VizCard tone="call" title="调用栈" badge="未定义函数" hint="先在右侧定义函数与变量">
        <div className="viz-body">
          <EmptyState
            title="还没有递归函数"
            hint="在右侧填函数名、变量表和执行顺序，保存后点「开始递归」。"
          />
        </div>
      </VizCard>
    );
  }

  if (stack.length === 0) {
    return (
      <VizCard tone="call" title="调用栈" badge="深度 0" hint="栈顶 = 当前正在执行的那一层">
        <div className="viz-body">
          <div className="rec-preview">
            <p className="rec-preview-title">
              {plan.fn}(
              {plan.vars
                .filter((item) => item.isParam)
                .map((item) => item.name)
                .join(', ')}
              )
            </p>
            <p className="hint">
              点「开始递归」后，第 1 次调用会压在这里；每一层的变量和执行位置都留在自己身上，返回时原样带回上一层。
            </p>
            <div className="rec-preview-body">
              {plan.items.map((item, index) => (
                <div className={`preview-item is-${item.kind}`} key={item.id}>
                  <span className="preview-index">{index + 1}</span>
                  <span className="preview-label">{item.label}</span>
                  {item.kind === 'block' ? (
                    <code className="preview-code">{item.code.join(' ; ')}</code>
                  ) : null}
                  {item.kind === 'loop' ? (
                    <code className="preview-code">
                      for {item.varName} = {item.from} … {item.to}
                    </code>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      </VizCard>
    );
  }

  // 嵌套渲染：最外层是第 1 次调用，里面套着下一次调用
  const visibleFrames = render.filter((entry) => !entry.exiting);
  const exiting = render.filter((entry) => entry.exiting);
  const hidden = Math.max(0, visibleFrames.length - MAX_VISIBLE_DEPTH);
  const shown = visibleFrames.slice(hidden);

  const exitingFrame = exiting[0]?.item ?? null;
  const build = (index: number): ReactNode => {
    const entry = shown[index];
    if (!entry) return null;
    const frame = entry.item;
    const isTop = frame.id === topId;
    const child =
      index + 1 < shown.length
        ? build(index + 1)
        : isTop && exitingFrame
          ? (
              <FrameBox
                scene={scene}
                plan={plan}
                frame={exitingFrame}
                depth={hidden + index + 1}
                isTop={false}
                exiting
                key={exitingFrame.id}
              />
            )
          : null;
    return (
      <FrameBox
        scene={scene}
        plan={plan}
        frame={frame}
        depth={hidden + index}
        isTop={isTop}
        key={frame.id}
      >
        {child}
      </FrameBox>
    );
  };

  return (
    <VizCard
      tone="call"
      title="调用栈"
      badge={`深度 ${stack.length}`}
      hint="最外层是第 1 次调用；往里每套一层，变量和执行位置都留在那一层"
    >
      <div className="viz-body">
        {hidden > 0 ? (
          <p className="rec-fold-note">
            更早的 {hidden} 层已折叠，只显示最里面 {MAX_VISIBLE_DEPTH} 层
          </p>
        ) : null}
        <div className="rec-nest-root">
          {build(0)}
          {shown.length === 0 && exitingFrame ? (
            <FrameBox
              scene={scene}
              plan={plan}
              frame={exitingFrame}
              depth={0}
              isTop={false}
              exiting
            />
          ) : null}
        </div>
      </div>
    </VizCard>
  );
}
