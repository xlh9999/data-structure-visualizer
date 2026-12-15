import { fitSvgLabel } from '../engine/format';
import type { StackInstance } from '../engine/types';
import { useElementWidth } from '../hooks/useElementWidth';
import { useRenderList } from '../hooks/useRenderList';
import { elementPhase, fxClass } from './panelTypes';
import type { InstancePanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

const MAX_VISIBLE = 8;
const CARD_H = 30;
const GAP = 7;
/** 顶部留出空间，让弹出的元素有地方可去。 */
const HEAD = 62;

export function StackPanel({
  instance,
  diff,
  phase,
  holdMs,
  highlightIds,
}: InstancePanelProps<StackInstance>) {
  const render = useRenderList(instance.items, holdMs);
  const { ref, width } = useElementWidth<HTMLDivElement>();

  const ordered = [...render].sort((a, b) => a.index - b.index);
  const visible = ordered.slice(-MAX_VISIBLE);
  const hidden = Math.max(0, ordered.length - visible.length);
  const w = Math.max(width || 360, 280);
  const cardW = Math.min(230, w - 100);
  const height = HEAD + 34 + Math.max(visible.length, 1) * (CARD_H + GAP);
  const baseY = height - 34;
  const cardX = (w - cardW) / 2;

  const added = new Set(diff?.list.added ?? []);
  const changed = new Set(diff?.list.changed ?? []);
  const highlighted = new Set(highlightIds);
  const currentTopId = instance.items[instance.items.length - 1]?.id;
  const isEmpty = instance.items.length === 0 && ordered.length === 0;

  return (
    <VizCard
      tone="stack"
      title={instance.name}
      badge={`深度 ${instance.items.length}`}
      hint="后进先出 · 栈顶在上方"
    >
      <div className="viz-body" ref={ref}>
        {isEmpty ? (
          <EmptyState
            title={`${instance.name} 是空的`}
            hint="输入元素并点击「push 压栈」，新元素会出现在栈顶。"
          />
        ) : (
          <svg
            width={w}
            height={height}
            viewBox={`0 0 ${w} ${height}`}
            role="img"
            aria-label={`${instance.name}，深度 ${instance.items.length}`}
          >
            {hidden > 0 ? (
              <text className="fold-note" x={12} y={18}>
                更早的 {hidden} 个元素已折叠
              </text>
            ) : null}
            <line
              x1={cardX - 18}
              y1={baseY + 8}
              x2={cardX + cardW + 18}
              y2={baseY + 8}
              className="axis-line"
            />
            <text
              className="axis-label stack-base-label"
              x={w / 2}
              y={height - 8}
              textAnchor="middle"
            >
              栈底
            </text>
            {visible.map((entry, visibleIndex) => {
              const id = entry.item.id;
              const state = elementPhase(phase, id);
              const classes = ['stack-cell'];
              if (!entry.exiting && added.has(id)) classes.push('is-added');
              if (!entry.exiting && changed.has(id)) classes.push('is-changed');
              if (!entry.exiting && highlighted.has(id)) classes.push('is-highlighted');
              if (state.hidden) classes.push('is-hidden');
              if (state.lane > 0) classes.push(`is-lifted-${state.lane}`);
              if (state.focused) classes.push('is-focus');
              const y = baseY - CARD_H - visibleIndex * (CARD_H + GAP);
              return (
                <g
                  key={id}
                  className={`pos${entry.exiting ? ' is-exiting' : ''}`}
                  style={{ transform: `translate(${cardX}px, ${y}px)` }}
                >
                  <g className={fxClass(entry.exiting, state)}>
                    <g className={classes.join(' ')}>
                      <rect className="stack-box" width={cardW} height={CARD_H} rx={10} />
                      <text
                        className="stack-value"
                        x={14}
                        y={CARD_H / 2}
                        dominantBaseline="middle"
                      >
                        {fitSvgLabel(state.text ?? entry.item.value, 6, 11)}
                      </text>
                      <text
                        className="stack-depth"
                        x={cardW - 12}
                        y={CARD_H / 2}
                        textAnchor="end"
                        dominantBaseline="middle"
                      >
                        #{entry.index + 1}
                      </text>
                      <title>{`栈元素 ${entry.item.value}，深度 ${entry.index + 1}`}</title>
                    </g>
                  </g>
                </g>
              );
            })}
            {currentTopId &&
            visible.some((entry) => entry.item.id === currentTopId && !entry.exiting) ? (
              <g
                className="pos"
                style={{
                  transform: `translate(${cardX + cardW + 10}px, ${
                    baseY - CARD_H / 2 - (CARD_H + GAP) * (visible.length - 1) - 10
                  }px)`,
                }}
              >
                <rect className="tag-bg tag-stack" width={42} height={20} rx={10} />
                <text
                  className="tag-text tag-text-stack"
                  x={21}
                  y={10}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  栈顶
                </text>
              </g>
            ) : null}
          </svg>
        )}
      </div>
    </VizCard>
  );
}
