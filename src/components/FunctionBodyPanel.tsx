import { nextPendingIndex } from '../engine/recursionPlan';
import type { CallFrame, FrameStep, Scene } from '../engine/types';
import type { PanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

function stateText(step: FrameStep): string {
  if (step.kind === 'block') {
    return step.status === 'done' ? '已执行 · 不入栈' : '待执行';
  }
  if (step.status === 'done') {
    return step.returnValue === null || step.returnValue === undefined
      ? '已返回'
      : `已返回 ${step.returnValue}`;
  }
  return step.status === 'active' ? '等待返回' : '待调用';
}

/** 这一层接下来会发生什么，用一句人话写出来。 */
function nextHint(scene: Scene, frame: CallFrame): string {
  if (frame.ended) return '这一层已经被手动结束：下一步执行返回，把值交给上一层。';
  const index = nextPendingIndex(frame);
  const step = index >= 0 ? frame.steps?.[index] : undefined;
  if (!step) return '这一层的步骤都做完了：下一步执行返回，把值交给上一层。';
  if (step.kind === 'block') {
    return `下一步：执行 ${step.label}。代码块执行完就结束，不占调用栈。`;
  }
  const next = (scene.callStack[scene.callStack.length - 1]?.ordinal ?? scene.callStack.length) + 1;
  return `下一步：执行 ${step.label}，第 ${next} 次调用会压入调用栈。`;
}

function FrameSteps({ scene, frame }: { readonly scene: Scene; readonly frame: CallFrame }) {
  const steps = frame.steps ?? [];
  const current = nextPendingIndex(frame);

  return (
    <div className="fn-list">
      {steps.map((step, index) => {
        const isCurrent = index === current;
        return (
          <div
            key={`${step.id}-${step.status}`}
            className={`fn-row is-${step.kind} is-${step.status}${isCurrent ? ' is-current' : ''}`}
          >
            <span className="fn-index">{index + 1}</span>
            <span className="fn-main">
              <span className="fn-label">{step.label}</span>
              {step.note ? <span className="fn-note">{step.note}</span> : null}
            </span>
            <span className="fn-state">{stateText(step)}</span>
          </div>
        );
      })}
      <p className="fn-foot">{nextHint(scene, frame)}</p>
    </div>
  );
}

export function FunctionBodyPanel({ scene }: PanelProps) {
  const plan = scene.recursionPlan;
  const top = scene.callStack[scene.callStack.length - 1];
  const frame = top?.steps ? top : undefined;
  const finished = !frame && scene.returnLog.length > 0;

  return (
    <VizCard
      tone="call"
      title="函数体"
      badge={
        frame
          ? `第 ${frame.ordinal ?? frame.depth} 次调用 · 深度 ${frame.depth}`
          : finished
            ? '递归已结束'
            : plan
              ? plan.fn
              : '未定义'
      }
      hint="这一层自己的执行顺序：代码块执行完就结束，只有递归调用才会压栈"
    >
      <div className="viz-body">
        {!plan ? (
          <EmptyState
            title="还没有递归函数"
            hint="在右侧填一个函数名，按顺序添加代码块和递归调用，再点「保存定义」。"
          />
        ) : frame ? (
          <FrameSteps scene={scene} frame={frame} />
        ) : (
          <div className="fn-preview">
            {finished ? (
              <p className="fn-done">
                递归已结束：一共发生了 {scene.callCount} 次调用，全部返回，返回值见下方「返回记录」。
              </p>
            ) : null}
            <p className="fn-preview-title">
              {finished
                ? '函数定义（再点「开始递归」可以重来一次）：'
                : `${plan.fn}() 进入后按这个顺序执行：`}
            </p>
            <div className="fn-list">
              {plan.items.map((item, index) => (
                <div className={`fn-row is-${item.kind} is-pending is-static`} key={item.id}>
                  <span className="fn-index">{index + 1}</span>
                  <span className="fn-main">
                    <span className="fn-label">{item.label}</span>
                    {item.kind === 'block' && item.note ? (
                      <span className="fn-note">{item.note}</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
            <p className="fn-foot">点「开始递归」后，这里会实时显示当前这一层执行到哪一步。</p>
          </div>
        )}
      </div>
    </VizCard>
  );
}
