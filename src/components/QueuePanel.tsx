import { fitSvgLabel, QUEUE_KIND_LABELS } from '../engine/format';
import { queueSlotItems, queueTailSlot } from '../engine/queue';
import type { QueueInstance } from '../engine/types';
import { useElementWidth } from '../hooks/useElementWidth';
import { usePositionMemory } from '../hooks/usePositionMemory';
import { useRenderList } from '../hooks/useRenderList';
import { elementPhase, fxClass } from './panelTypes';
import type { InstancePanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

const CELL_W = 56;
const CELL_H = 48;
const GAP = 10;
const PAD = 18;
/** 顶部留出空间，队首 / 队尾标签和被抬出的元素都放在这里。 */
const TOP = 52;
const LINEAR_HEIGHT = TOP + CELL_H + 44;

interface SlotPoint {
  readonly x: number;
  readonly y: number;
}

interface QueueLayout {
  readonly width: number;
  readonly height: number;
  readonly slots: readonly SlotPoint[];
  readonly centerX: number;
  readonly centerY: number;
}

function linearLayout(slotCount: number, containerWidth: number): QueueLayout {
  const contentWidth = PAD * 2 + slotCount * CELL_W + Math.max(slotCount - 1, 0) * GAP;
  const width = Math.max(containerWidth || 680, contentWidth, 260);
  return {
    width,
    height: LINEAR_HEIGHT,
    slots: Array.from({ length: slotCount }, (_, index) => ({
      x: PAD + index * (CELL_W + GAP),
      y: TOP,
    })),
    centerX: width / 2,
    centerY: TOP + CELL_H / 2,
  };
}

function ringLayout(slotCount: number): QueueLayout {
  const count = Math.max(slotCount, 2);
  const radius = Math.max(96, (CELL_W + 26) / (2 * Math.sin(Math.PI / count)) + 24);
  const size = Math.ceil(radius * 2 + Math.max(CELL_W, CELL_H) + PAD * 2 + 16);
  const center = size / 2;
  return {
    width: size,
    height: size,
    slots: Array.from({ length: count }, (_, index) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
      return {
        x: center + radius * Math.cos(angle) - CELL_W / 2,
        y: center + radius * Math.sin(angle) - CELL_H / 2,
      };
    }),
    centerX: center,
    centerY: center,
  };
}

export function QueuePanel({
  instance,
  diff,
  phase,
  holdMs,
  highlightIds,
}: InstancePanelProps<QueueInstance>) {
  const entries = useRenderList(instance.items, holdMs);
  const { ref, width } = useElementWidth<HTMLDivElement>();

  const circular = instance.kind === 'circular';
  const currentSlots = new Map<string, number>();
  queueSlotItems(instance).forEach((item, index) => {
    if (item) currentSlots.set(item.id, index);
  });
  const exitingIds = entries
    .filter((entry) => entry.exiting)
    .map((entry) => entry.item.id);
  const slotMemory = usePositionMemory(instance.items, exitingIds, () => currentSlots);

  const slotOf = (id: string, fallback: number): number =>
    phase?.slots?.get(id) ?? slotMemory.get(id) ?? fallback;

  const maxSlot = entries.reduce(
    (max, entry) => Math.max(max, slotOf(entry.item.id, entry.index)),
    0,
  );
  const slotCount = Math.max(circular ? instance.capacity : 0, maxSlot + 1, 1);
  const layout = circular ? ringLayout(slotCount) : linearLayout(slotCount, width);

  const added = new Set(diff?.list.added ?? []);
  const changed = new Set(diff?.list.changed ?? []);
  const highlighted = new Set(highlightIds);
  const firstId = instance.items[0]?.id;
  const lastId = instance.items[instance.items.length - 1]?.id;
  const single = instance.items.length === 1;
  const isEmpty = instance.items.length === 0 && entries.length === 0;
  const tailSlot = queueTailSlot(instance);

  const badge = circular
    ? `${instance.items.length} / ${instance.capacity}`
    : `${instance.items.length} 个元素`;
  const hint = circular
    ? `队首在槽位 ${instance.head}，队尾在槽位 ${tailSlot ?? '—'} · 满 ${instance.capacity} 个后需要先出队`
    : instance.kind === 'deque'
      ? '双向队列 · 队首队尾都可以入队、出队'
      : '先进先出 · 队首出队，队尾入队';

  return (
    <VizCard
      tone="queue"
      title={`${instance.name} · ${QUEUE_KIND_LABELS[instance.kind]}`}
      badge={badge}
      hint={hint}
    >
      <div className="viz-body" ref={ref}>
        {isEmpty ? (
          <EmptyState
            title={`${instance.name} 是空的`}
            hint="输入元素并点击「enqueue 入队」；可以在右侧切换单向 / 双向 / 循环队列。"
          />
        ) : (
          <div className="svg-scroll">
            <svg
              width={layout.width}
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              role="img"
              aria-label={`${instance.name}，${QUEUE_KIND_LABELS[instance.kind]}，共 ${instance.items.length} 个元素`}
            >
              {circular ? (
                <>
                  <circle
                    className="ring-guide"
                    cx={layout.centerX}
                    cy={layout.centerY}
                    r={
                      Math.hypot(
                        layout.slots[0]!.x + CELL_W / 2 - layout.centerX,
                        layout.slots[0]!.y + CELL_H / 2 - layout.centerY,
                      )
                    }
                  />
                  <text
                    className="ring-center-title"
                    x={layout.centerX}
                    y={layout.centerY - 6}
                    textAnchor="middle"
                  >
                    {instance.items.length} / {instance.capacity}
                  </text>
                  <text
                    className="ring-center-sub"
                    x={layout.centerX}
                    y={layout.centerY + 12}
                    textAnchor="middle"
                  >
                    队首 → 槽位 {instance.head}
                  </text>
                </>
              ) : (
                <line
                  x1={PAD - 2}
                  y1={LINEAR_HEIGHT - 8}
                  x2={layout.width - PAD + 2}
                  y2={LINEAR_HEIGHT - 8}
                  className="axis-line"
                />
              )}

              {layout.slots.map((point, index) => (
                <g
                  key={`slot-${index}`}
                  className="queue-slot"
                  transform={`translate(${point.x}, ${point.y})`}
                >
                  <rect className="slot-ghost" width={CELL_W} height={CELL_H} rx={12} />
                  <text
                    className="cell-index"
                    x={CELL_W / 2}
                    y={CELL_H + 18}
                    textAnchor="middle"
                  >
                    {circular ? `槽${index}` : index}
                  </text>
                </g>
              ))}

              {entries.map((entry) => {
                const id = entry.item.id;
                const state = elementPhase(phase, id);
                const slot = slotOf(id, entry.index);
                const point = layout.slots[slot] ?? layout.slots[0]!;
                const classes = ['q-cell'];
                if (!entry.exiting && added.has(id)) classes.push('is-added');
                if (!entry.exiting && changed.has(id)) classes.push('is-changed');
                if (!entry.exiting && highlighted.has(id)) classes.push('is-highlighted');
                if (state.hidden) classes.push('is-hidden');
                if (state.lane > 0) classes.push(`is-lifted-${state.lane}`);
                if (state.focused) classes.push('is-focus');

                const isFirst = !entry.exiting && id === firstId;
                const isLast = !entry.exiting && id === lastId;
                const label =
                  isFirst && isLast && single ? '队首 · 队尾' : isFirst ? '队首' : isLast ? '队尾' : null;
                const tagWidth = label === '队首 · 队尾' ? 82 : 46;

                return (
                  <g
                    key={id}
                    className={`pos${entry.exiting ? ' is-exiting' : ''}`}
                    style={{ transform: `translate(${point.x}px, ${point.y}px)` }}
                  >
                    <g className={fxClass(entry.exiting, state)}>
                      <g className={classes.join(' ')}>
                        {label ? (
                          <g
                            className="queue-tag-pos"
                            style={{
                              transform: `translate(${CELL_W / 2 - tagWidth / 2}px, -26px)`,
                            }}
                          >
                            <rect
                              className={`tag-bg ${isFirst ? 'tag-queue-front' : 'tag-queue-back'}`}
                              width={tagWidth}
                              height={20}
                              rx={10}
                            />
                            <text
                              className="tag-text tag-text-queue"
                              x={tagWidth / 2}
                              y={10}
                              textAnchor="middle"
                              dominantBaseline="middle"
                            >
                              {label}
                            </text>
                          </g>
                        ) : null}
                        <rect className="q-box" width={CELL_W} height={CELL_H} rx={12} />
                        <text
                          className="q-value"
                          x={CELL_W / 2}
                          y={CELL_H / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                        >
                          {fitSvgLabel(state.text ?? entry.item.value, 3, 6)}
                        </text>
                        <title>{`${circular ? '槽位' : '位置'} ${slot}：${entry.item.value}`}</title>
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
