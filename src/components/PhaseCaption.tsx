import type { PhasePlayback } from '../hooks/usePhasePlayer';
import type { StructureId } from '../engine/format';

const IDLE_TEXT: Record<StructureId, string> = {
  array: '执行操作或播放步骤时，这里会逐步演示每个元素是怎么移动的。',
  matrix: '插入或删除行列时，后面的行列会整体挪动一格，注意每格地址的变化。',
  stack: '执行操作或播放步骤时，这里会逐步演示每个元素是怎么移动的。',
  queue: '执行操作或播放步骤时，这里会逐步演示每个元素是怎么移动的。',
  tree: '执行操作或播放步骤时，这里会逐步演示每个节点是怎么移动的。',
  graph: '执行操作或播放步骤时，这里会逐步演示顶点和边是怎么变化的。',
  recursion: '调用栈动画：入栈时新的一层从上方落下，返回时整层向上退出。',
};

/** 展示当前动画阶段：让「先检查容量、再逐个右移、最后放入」这类过程看得见。 */
export function PhaseCaption({
  playback,
  structure,
}: {
  readonly playback: PhasePlayback;
  readonly structure: StructureId;
}) {
  const { phase, index, total } = playback;

  if (!phase) {
    return (
      <div className="phase-strip is-idle" aria-live="polite">
        <span className="phase-tag">逐帧动画</span>
        <span className="phase-text">{IDLE_TEXT[structure]}</span>
      </div>
    );
  }

  return (
    <div className="phase-strip is-active" aria-live="polite">
      <span className="phase-tag">
        动画 {index + 1} / {total}
      </span>
      <span className="phase-text">{phase.label}</span>
      <span className="phase-dots" aria-hidden="true">
        {Array.from({ length: total }, (_, dot) => (
          <i key={dot} className={`phase-dot${dot <= index ? ' is-on' : ''}`} />
        ))}
      </span>
    </div>
  );
}
