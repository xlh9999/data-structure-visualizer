import { fitSvgLabel } from '../engine/format';
import { useElementWidth } from '../hooks/useElementWidth';
import { useRenderList } from '../hooks/useRenderList';
import { elementPhase, fxClass } from './panelTypes';
import type { PanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

const SLOT_W = 56;
const SLOT_H = 48;
const GAP = 8;
const PAD = 18;
/** 顶部留出空间，让被抬出的元素有地方可去。 */
const TOP = 78;
const HEIGHT = 170;

export function ArrayPanel({ scene, diff, phase, holdMs }: PanelProps) {
  const render = useRenderList(scene.array, holdMs);
  const { ref, width } = useElementWidth<HTMLDivElement>();

  const liftedIds = phase?.lifted ?? [];
  const ordered = [...render].sort((a, b) => {
    const aLifted = liftedIds.includes(a.item.id) ? 1 : 0;
    const bLifted = liftedIds.includes(b.item.id) ? 1 : 0;
    if (aLifted !== bLifted) return aLifted - bLifted;
    return a.index - b.index;
  });

  const slots = Math.max(scene.arrayCapacity, scene.array.length, 1);
  const contentWidth = PAD * 2 + slots * SLOT_W + Math.max(slots - 1, 0) * GAP;
  const svgWidth = Math.max(width || 640, contentWidth, 260);

  const added = new Set(diff.array.added);
  const changed = new Set(diff.array.changed);
  const highlightIds = new Set(scene.highlight?.area === 'array' ? scene.highlight.ids : []);
  const isEmpty = scene.array.length === 0 && ordered.length === 0;

  return (
    <VizCard
      tone="array"
      title="数组"
      badge={`长度 ${scene.array.length} / 容量 ${scene.arrayCapacity}`}
      hint="按下标访问 · 索引从 0 开始 · 虚线格是剩余容量"
    >
      <div className="viz-body" ref={ref}>
        {isEmpty ? (
          <EmptyState
            title="数组还是空的"
            hint="在右侧输入若干值，点击「设置数组」；之后可以直接「末尾追加」，直到数组装满。"
          />
        ) : (
          <div className="svg-scroll">
            <svg
              width={svgWidth}
              height={HEIGHT}
              viewBox={`0 0 ${svgWidth} ${HEIGHT}`}
              role="img"
              aria-label={`数组，${scene.array.length} 个元素，容量 ${scene.arrayCapacity}`}
            >
              <line
                x1={PAD - 2}
                y1={HEIGHT - 8}
                x2={svgWidth - PAD + 2}
                y2={HEIGHT - 8}
                className="axis-line"
              />
              {Array.from({ length: slots }, (_, index) => (
                <g
                  key={`slot-${index}`}
                  className="array-slot"
                  transform={`translate(${PAD + index * (SLOT_W + GAP)}, ${TOP})`}
                >
                  <rect className="slot-ghost" width={SLOT_W} height={SLOT_H} rx={12} />
                  <text
                    className="cell-index"
                    x={SLOT_W / 2}
                    y={SLOT_H + 18}
                    textAnchor="middle"
                  >
                    {index}
                  </text>
                </g>
              ))}
              {ordered.map((entry) => {
                const id = entry.item.id;
                const state = elementPhase(phase, id);
                const slot = phase?.slots?.get(id) ?? entry.index;
                const x = PAD + slot * (SLOT_W + GAP);
                const classes = ['cell'];
                if (!entry.exiting && added.has(id)) classes.push('is-added');
                if (!entry.exiting && changed.has(id)) classes.push('is-changed');
                if (!entry.exiting && highlightIds.has(id)) classes.push('is-highlighted');
                if (state.hidden) classes.push('is-hidden');
                if (state.lane > 0) classes.push(`is-lifted-${state.lane}`);
                if (state.focused) classes.push('is-focus');

                return (
                  <g
                    key={id}
                    className={`pos${entry.exiting ? ' is-exiting' : ''}`}
                    style={{ transform: `translate(${x}px, ${TOP}px)` }}
                  >
                    <g className={fxClass(entry.exiting, state)}>
                      <g className={classes.join(' ')}>
                        <rect className="cell-box" width={SLOT_W} height={SLOT_H} rx={12} />
                        <text
                          className="cell-value"
                          x={SLOT_W / 2}
                          y={SLOT_H / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                        >
                          {fitSvgLabel(state.text ?? entry.item.value, 3, 6)}
                        </text>
                        <title>{`索引 ${slot}：${entry.item.value}`}</title>
                      </g>
                    </g>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>
    </VizCard>
  );
}
