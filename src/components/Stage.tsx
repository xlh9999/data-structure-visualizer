import { useRef } from 'react';
import { EMPTY_PLAN, planAnimation } from '../engine/animation';
import type { AnimPlan } from '../engine/animation';
import { diffScene } from '../engine/diff';
import type { SceneDiff } from '../engine/diff';
import type { StructureId } from '../engine/format';
import type { Scene } from '../engine/types';
import { usePhasePlayer } from '../hooks/usePhasePlayer';
import { useAppStore } from '../store/useAppStore';
import { ArrayPanel } from './ArrayPanel';
import { CallStackPanel } from './CallStackPanel';
import { FunctionBodyPanel } from './FunctionBodyPanel';
import { GraphPanel } from './GraphPanel';
import { MatrixPanel } from './MatrixPanel';
import { PhaseCaption } from './PhaseCaption';
import { QueuePanel } from './QueuePanel';
import { ReturnLogPanel } from './ReturnLogPanel';
import { StackPanel } from './StackPanel';
import { StructureNav } from './StructureNav';
import { TreePanel } from './TreePanel';

interface Transition {
  readonly diff: SceneDiff;
  readonly plan: AnimPlan;
}

/** 相对“屏幕上上一帧”计算差异与动画（拖动时间轴跨多步时也能正确动画）。 */
function useDisplayedTransition(scene: Scene): Transition {
  const previousRef = useRef(scene);
  const transitionRef = useRef<Transition>({
    diff: diffScene(scene, scene),
    plan: planAnimation(scene, scene),
  });
  if (previousRef.current !== scene) {
    const diff = diffScene(previousRef.current, scene);
    transitionRef.current = {
      diff,
      plan: planAnimation(previousRef.current, scene, diff),
    };
    previousRef.current = scene;
  }
  return transitionRef.current;
}

/** 只播放属于当前结构的动画；否则说明文字会描述一个没显示的结构。 */
function planForStructure(plan: AnimPlan, structure: StructureId): AnimPlan {
  if (plan.structure === null || plan.structure === structure) return plan;
  return EMPTY_PLAN;
}

export function Stage({ scene }: { readonly scene: Scene }) {
  const structure = useAppStore((state) => state.structure);
  const speed = useAppStore((state) => state.speed);
  const { diff, plan } = useDisplayedTransition(scene);
  const playback = usePhasePlayer(planForStructure(plan, structure), speed);
  const panelProps = {
    scene,
    diff,
    phase: playback.phase,
    holdMs: playback.holdMs,
  };

  return (
    <div className="stage">
      <StructureNav />
      <PhaseCaption playback={playback} structure={structure} />

      {structure === 'array' ? <ArrayPanel {...panelProps} /> : null}
      {structure === 'matrix' ? <MatrixPanel {...panelProps} /> : null}
      {structure === 'stack' ? <StackPanel {...panelProps} /> : null}
      {structure === 'queue' ? <QueuePanel {...panelProps} /> : null}
      {structure === 'tree' ? <TreePanel {...panelProps} /> : null}
      {structure === 'graph' ? <GraphPanel {...panelProps} /> : null}
      {structure === 'recursion' ? (
        <>
          <div className="rec-duo">
            <FunctionBodyPanel {...panelProps} />
            <CallStackPanel {...panelProps} />
          </div>
          <ReturnLogPanel scene={scene} />
        </>
      ) : null}
    </div>
  );
}
