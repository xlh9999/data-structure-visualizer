import { matrixAddress } from '../engine/operations';
import { fitSvgLabel } from '../engine/format';
import type { MatrixInstance } from '../engine/types';
import { usePositionMemory } from '../hooks/usePositionMemory';
import { useRenderList } from '../hooks/useRenderList';
import { elementPhase, fxClass } from './panelTypes';
import type { InstancePanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

const CELL_W = 58;
const CELL_H = 46;
const GAP = 6;
const PAD = 14;
const LEFT = 34;
const TOP = 24;

interface CellPoint {
  readonly x: number;
  readonly y: number;
}

export function MatrixPanel({
  instance,
  diff,
  phase,
  holdMs,
  highlightIds,
}: InstancePanelProps<MatrixInstance>) {
  const cols = Math.max(instance.cols, 1);
  const rows = instance.rows;
  const entries = useRenderList(instance.cells, holdMs);

  const exitingIds = entries.filter((entry) => entry.exiting).map((entry) => entry.item.id);
  const positions = usePositionMemory(instance.cells, exitingIds, (items) => {
    const map = new Map<string, CellPoint>();
    items.forEach((cell, index) => {
      const row = Math.floor(index / cols);
      const col = index % cols;
      map.set(cell.id, {
        x: PAD + LEFT + col * (CELL_W + GAP),
        y: PAD + TOP + row * (CELL_H + GAP),
      });
    });
    return map;
  });

  const width = PAD * 2 + LEFT + cols * CELL_W + Math.max(cols - 1, 0) * GAP;
  const height = PAD * 2 + TOP + Math.max(rows, 1) * CELL_H + Math.max(rows - 1, 0) * GAP;
  const added = new Set(diff?.list.added ?? []);
  const changed = new Set(diff?.list.changed ?? []);
  const highlighted = new Set(highlightIds);
  const isEmpty = rows === 0 && entries.length === 0;

  return (
    <VizCard
      tone="matrix"
      title={instance.name}
      badge={rows === 0 ? '0 行 × 0 列' : `${rows} 行 × ${cols} 列 · ${instance.cells.length} 格`}
      hint={`按行存储：a[i][j] 的地址 = 1000 + (i × ${cols} + j) × 4`}
    >
      <div className="viz-body">
        {isEmpty ? (
          <EmptyState
            title={`${instance.name} 还没有内容`}
            hint="在右侧填好行数、列数和初始值，点击「设置二维数组」。"
          />
        ) : (
          <div className="svg-scroll">
            <svg
              className="viz-svg-center"
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`${instance.name}，${rows} 行 ${cols} 列`}
            >
              {/* 列下标 */}
              {Array.from({ length: cols }, (_, col) => (
                <text
                  key={`col-${col}`}
                  className="matrix-axis"
                  x={PAD + LEFT + col * (CELL_W + GAP) + CELL_W / 2}
                  y={PAD + 12}
                  textAnchor="middle"
                >
                  {col}
                </text>
              ))}
              {/* 行下标 */}
              {Array.from({ length: rows }, (_, row) => (
                <text
                  key={`row-${row}`}
                  className="matrix-axis"
                  x={PAD + LEFT - 12}
                  y={PAD + TOP + row * (CELL_H + GAP) + CELL_H / 2}
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {row}
                </text>
              ))}
              <text className="matrix-corner" x={PAD} y={PAD + 12}>
                i \ j
              </text>

              {entries.map((entry) => {
                const cell = entry.item;
                const point = positions.get(cell.id);
                if (!point) return null;
                const index = entry.index;
                const row = Math.floor(index / cols);
                const col = index % cols;
                const state = elementPhase(phase, cell.id);
                const classes = ['cell'];
                if (!entry.exiting && added.has(cell.id)) classes.push('is-added');
                if (!entry.exiting && changed.has(cell.id)) classes.push('is-changed');
                if (!entry.exiting && highlighted.has(cell.id)) classes.push('is-highlighted');
                if (state.hidden) classes.push('is-hidden');
                if (state.lane > 0) classes.push(`is-lifted-${state.lane}`);
                if (state.focused) classes.push('is-focus');
                if (!cell.value) classes.push('is-empty');

                return (
                  <g
                    key={cell.id}
                    className={`pos${entry.exiting ? ' is-exiting' : ''}`}
                    style={{ transform: `translate(${point.x}px, ${point.y}px)` }}
                  >
                    <g className={fxClass(entry.exiting, state)}>
                      <g className={classes.join(' ')}>
                        <rect className="cell-box" width={CELL_W} height={CELL_H} rx={10} />
                        <text
                          className="cell-value"
                          x={CELL_W / 2}
                          y={CELL_H / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                        >
                          {fitSvgLabel(state.text ?? (cell.value || '·'), 4, 6)}
                        </text>
                        <title>{`a[${row}][${col}] = ${cell.value || '空'} · 地址 ${matrixAddress(
                          row,
                          col,
                          cols,
                        )}`}</title>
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
