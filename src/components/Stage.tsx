import { useRef } from 'react';
import { EMPTY_PLAN, planAnimation } from '../engine/animation';
import type { AnimPhase, AnimPlan } from '../engine/animation';
import { diffScene } from '../engine/diff';
import type { InstanceDiff, SceneDiff } from '../engine/diff';
import type { StructureId } from '../engine/format';
import type { Scene } from '../engine/types';
import { usePhasePlayer } from '../hooks/usePhasePlayer';
import { useAppStore } from '../store/useAppStore';
import { ArrayPanel } from './ArrayPanel';
import { CallStackPanel } from './CallStackPanel';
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
  const transitionRef = useRef<Transition | null>(null);
  if (transitionRef.current === null) {
    const diff = diffScene(scene, scene);
    transitionRef.current = { diff, plan: planAnimation(scene, scene, diff) };
  }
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

interface InstanceProps {
  readonly diff: InstanceDiff | undefined;
  readonly phase: AnimPhase | null;
  readonly holdMs: number;
  readonly highlightIds: readonly string[];
}

export function Stage({ scene }: { readonly scene: Scene }) {
  const structure = useAppStore((state) => state.structure);
  const speed = useAppStore((state) => state.speed);
  const { diff, plan } = useDisplayedTransition(scene);
  const activePlan = planForStructure(plan, structure);
  const playback = usePhasePlayer(activePlan, speed);

  /** 每个实例只播放属于自己的动画阶段；其他实例直接显示最终状态。 */
  const propsFor = (instance: { readonly id: string }): InstanceProps => ({
    diff: diff.instances.get(instance.id),
    phase: activePlan.instanceId === instance.id ? playback.phase : null,
    holdMs: playback.holdMs,
    highlightIds:
      scene.highlight && scene.highlight.instanceId === instance.id ? scene.highlight.ids : [],
  });

  return (
    <div className="stage">
      <StructureNav />
      <PhaseCaption playback={playback} structure={structure} />

      {structure === 'array'
        ? scene.arrays.map((instance) => (
            <ArrayPanel key={instance.id} instance={instance} {...propsFor(instance)} />
          ))
        : null}
      {structure === 'matrix'
        ? scene.matrices.map((instance) => (
            <MatrixPanel key={instance.id} instance={instance} {...propsFor(instance)} />
          ))
        : null}
      {structure === 'stack'
        ? scene.stacks.map((instance) => (
            <StackPanel key={instance.id} instance={instance} {...propsFor(instance)} />
          ))
        : null}
      {structure === 'queue'
        ? scene.queues.map((instance) => (
            <QueuePanel key={instance.id} instance={instance} {...propsFor(instance)} />
          ))
        : null}
      {structure === 'tree'
        ? scene.trees.map((instance) => (
            <TreePanel key={instance.id} instance={instance} {...propsFor(instance)} />
          ))
        : null}
      {structure === 'graph'
        ? scene.graphs.map((instance) => (
            <GraphPanel key={instance.id} instance={instance} {...propsFor(instance)} />
          ))
        : null}
      {structure === 'recursion' ? (
        <>
          <CallStackPanel scene={scene} phase={playback.phase} holdMs={playback.holdMs} />
          <ReturnLogPanel scene={scene} />
        </>
      ) : null}
    </div>
  );
}
