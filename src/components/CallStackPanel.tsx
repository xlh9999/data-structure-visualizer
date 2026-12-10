import { nextPendingIndex } from '../engine/recursionPlan';
import type { CallFrame, FrameStep } from '../engine/types';
import { useRenderList } from '../hooks/useRenderList';
import type { PanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

/** 一帧当前在做什么：给栈里的卡片写一句人话。 */
function statusOf(frame: CallFrame, isTop: boolean): string {
  if (!frame.steps) return '手动调用';
  if (frame.ended) return '已手动结束，等待返回';
  const index = nextPendingIndex(frame);
  const step: FrameStep | undefined = index >= 0 ? frame.steps[index] : undefined;
  if (!step) return '步骤做完了，等待返回';
  if (!isTop) return `等上面那层返回后，执行 ${step.label}`;
  return step.kind === 'call' ? `下一步：${step.label} 入栈` : `下一步：${step.label}`;
}

export function CallStackPanel({ scene, diff, phase }: PanelProps) {
  const render = useRenderList(scene.callStack, 420);
  const ordered = [...render].sort((a, b) => b.index - a.index);
  const topId = scene.callStack[scene.callStack.length - 1]?.id ?? null;
  const added = new Set(diff.calls.pushed);
  const highlightIds = new Set(scene.highlight?.area === 'call' ? scene.highlight.ids : []);
  const returnInfo = scene.callReturn;

  return (
    <VizCard
      tone="call"
      title="调用栈"
      badge={`深度 ${scene.callStack.length}`}
      hint="栈底在下、栈顶在上；栈顶那一层就是正在执行的函数"
    >
      <div className="viz-body">
        {scene.callStack.length === 0 && ordered.length === 0 ? (
          <EmptyState
            title="调用栈是空的"
            hint="在右侧点「开始递归」，第 1 次调用会压在这里；每递归一次就多一层。"
          />
        ) : (
          <div className="rec-stack">
            {ordered.map((entry) => {
              const frame = entry.item;
              const isTop = frame.id === topId && !entry.exiting;
              const returning = entry.exiting && returnInfo?.frameId === frame.id;
              const classes = ['rec-frame'];
              if (isTop) classes.push('is-top');
              if (added.has(frame.id) && !entry.exiting) classes.push('is-new');
              if (returning) classes.push('is-returning');
              if (highlightIds.has(frame.id) && !entry.exiting) classes.push('is-focus');
              if (entry.exiting) classes.push('is-exiting');
              if (phase?.hidden?.includes(frame.id)) classes.push('is-hidden');

              return (
                <div className={classes.join(' ')} key={frame.id}>
                  <div className="rec-frame-head">
                    <span className="rec-frame-name">
                      {frame.ordinal === undefined ? frame.fn : `第 ${frame.ordinal} 次调用`}
                      <span className="rec-frame-fn">{frame.fn}()</span>
                    </span>
                    <span className="rec-frame-depth">
                      {isTop ? `栈顶 · 深度 ${frame.depth}` : `深度 ${frame.depth}`}
                    </span>
                  </div>
                  <div className="rec-frame-body">
                    {returning ? (
                      <span className="rec-frame-return">
                        ↩ 返回 {returnInfo?.value ?? '（无）'}，出栈
                      </span>
                    ) : (
                      <span className="rec-frame-status">{statusOf(frame, isTop)}</span>
                    )}
                  </div>
                </div>
              );
            })}
            <div className="rec-stack-base">栈底 · 最早的那次调用</div>
          </div>
        )}
      </div>
    </VizCard>
  );
}
