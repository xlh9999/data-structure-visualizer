import type { AnimPhase } from '../engine/animation';
import type { InstanceDiff } from '../engine/diff';
import type { Scene } from '../engine/types';

/** 调用栈面板用的属性（调用栈只有一条，不属于实例）。 */
export interface PanelProps {
  readonly scene: Scene;
  readonly phase: AnimPhase | null;
  /** 退场元素需要保留的时长（毫秒），覆盖整个阶段序列。 */
  readonly holdMs: number;
}

/** 实例面板共用的属性。 */
export interface InstancePanelProps<T> {
  readonly instance: T;
  /** 本实例在前后两帧之间的差异。 */
  readonly diff: InstanceDiff | undefined;
  /** 当前动画阶段；为 null 时显示最终状态。 */
  readonly phase: AnimPhase | null;
  /** 退场元素需要保留的时长（毫秒），覆盖整个阶段序列。 */
  readonly holdMs: number;
  /** 本实例上需要高亮的元素 id。 */
  readonly highlightIds: readonly string[];
}

export interface ElementPhase {
  /** 本阶段暂不可见（例如新元素还没放进去）。 */
  readonly hidden: boolean;
  /** 被抬出结构的层数：0 表示没有抬起，1、2 表示抬到第一、第二层。 */
  readonly lane: number;
  readonly focused: boolean;
  /** 本阶段显示的文本覆盖（修改时先显示旧值）。 */
  readonly text: string | undefined;
}

export function elementPhase(phase: AnimPhase | null, id: string): ElementPhase {
  return {
    hidden: phase?.hidden?.includes(id) ?? false,
    lane: phase?.lifted ? phase.lifted.indexOf(id) + 1 : 0,
    focused: phase?.focus?.includes(id) ?? false,
    text: phase?.texts?.get(id),
  };
}

/** 把阶段信息拼成元素上的 class 名。 */
export function phaseClasses(phase: AnimPhase | null, id: string, base: readonly string[]): string {
  const state = elementPhase(phase, id);
  const classes = [...base];
  if (state.hidden) classes.push('is-hidden');
  if (state.lane > 0) classes.push(`is-lifted-${state.lane}`);
  if (state.focused) classes.push('is-focus');
  return classes.join(' ');
}

/**
 * 进场 / 退场动画的 class。
 * 被当前阶段抬起或聚焦的退场元素（例如刚被取出的元素）先保持可见，
 * 等到阶段不再提到它时才播放淡出。
 */
export function fxClass(exiting: boolean, state: ElementPhase): string {
  const keepVisible = state.lane > 0 || state.focused;
  return `fx ${exiting && !keepVisible ? 'anim-out' : 'anim-in'}`;
}
