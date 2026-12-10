import { useEffect, useState } from 'react';
import type { AnimPhase, AnimPlan } from '../engine/animation';

/** 每个动画阶段默认停留的时长（毫秒）。 */
export const PHASE_DURATION = 620;

export interface PhasePlayback {
  /** 当前阶段；全部阶段播放完后为 null，此时面板显示最终状态。 */
  readonly phase: AnimPhase | null;
  /** 当前阶段序号（从 0 开始），播放完后等于 total。 */
  readonly index: number;
  readonly total: number;
  /** 退场元素需要保留多久才能播完整个阶段序列。 */
  readonly holdMs: number;
}

interface Progress {
  readonly plan: AnimPlan;
  readonly index: number;
}

function phaseDuration(phase: AnimPhase | undefined, speed: number): number {
  const base = phase?.duration ?? PHASE_DURATION;
  return Math.max(140, Math.round(base / Math.max(speed, 0.25)));
}

/**
 * 把一次操作拆成的若干阶段依次播放。
 * 计划变化时在渲染期间就切换到第一个阶段，避免先闪出最终状态再倒回去。
 */
export function usePhasePlayer(plan: AnimPlan, speed: number): PhasePlayback {
  const [progress, setProgress] = useState<Progress>({ plan, index: 0 });
  const current = progress.plan === plan ? progress : { plan, index: 0 };
  const total = plan.phases.length;

  useEffect(() => {
    const phase = plan.phases[current.index];
    if (!phase) return;
    const timer = window.setTimeout(
      () => setProgress({ plan, index: current.index + 1 }),
      phaseDuration(phase, speed),
    );
    return () => window.clearTimeout(timer);
  }, [plan, current.index, speed]);

  const index = Math.min(current.index, total);
  const holdMs = plan.phases.reduce(
    (sum, phase) => sum + phaseDuration(phase, speed),
    0,
  );

  return {
    phase: index < total ? (plan.phases[index] ?? null) : null,
    index,
    total,
    holdMs: Math.max(460, holdMs + 420),
  };
}
