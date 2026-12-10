import { useMemo } from 'react';
import { fitSvgLabel } from '../engine/format';
import { describeTreeNode, layoutTree, TREE_NODE_H, TREE_NODE_W } from '../engine/tree';
import { usePositionMemory } from '../hooks/usePositionMemory';
import { useRenderList } from '../hooks/useRenderList';
import { elementPhase, fxClass } from './panelTypes';
import type { PanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

export function TreePanel({ scene, diff, phase, holdMs }: PanelProps) {
  const entries = useRenderList(scene.tree, holdMs);
  const layout = useMemo(() => layoutTree(scene.tree), [scene.tree]);
  const exitingIds = entries
    .filter((entry) => entry.exiting)
    .map((entry) => entry.item.id);
  const points = usePositionMemory(scene.tree, exitingIds, () => layout.positions);

  const added = new Set(diff.tree.added);
  const changed = new Set(diff.tree.changed);
  const highlightIds = new Set(scene.highlight?.area === 'tree' ? scene.highlight.ids : []);
  const isEmpty = scene.tree.length === 0 && entries.length === 0;

  const ghostIds =
    phase?.key === 'slot' ? (phase.hidden ?? []).filter((id) => points.has(id)) : [];

  const badge = `${scene.tree.length} 个节点`;

  return (
    <VizCard
      tone="tree"
      title="二叉树"
      badge={badge}
      hint="按层序书写 · null 表示空位 · 插入不填值时按位置命名 L / R"
    >
      <div className="viz-body">
        {isEmpty ? (
          <EmptyState
            title="树还是空的"
            hint="在右侧按层序输入，例如「A, B, C, null, E」，点击「设置树」。"
          />
        ) : (
          <div className="svg-scroll">
            <svg
              className="viz-svg-center"
              width={layout.width}
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              role="img"
              aria-label={`二叉树，共 ${scene.tree.length} 个节点`}
            >
              {entries.map((entry) => {
                const node = entry.item;
                if (!node.parentId) return null;
                const from = points.get(node.parentId);
                const to = points.get(node.id);
                if (!from || !to) return null;
                const state = elementPhase(phase, node.id);
                return (
                  <g key={`edge-${node.id}`}>
                    <g className={`fx ${entry.exiting ? 'anim-out' : 'anim-in'}`}>
                      <g className={`tree-edge${state.hidden ? ' is-hidden' : ''}`}>
                        <line
                          className="tree-edge-line"
                          x1={from.cx}
                          y1={from.cy}
                          x2={to.cx}
                          y2={to.cy}
                        />
                      </g>
                    </g>
                  </g>
                );
              })}

              {ghostIds.map((id) => {
                const point = points.get(id);
                if (!point) return null;
                return (
                  <rect
                    key={`ghost-${id}`}
                    className="slot-ghost is-pulsing"
                    x={point.cx - TREE_NODE_W / 2}
                    y={point.cy - TREE_NODE_H / 2}
                    width={TREE_NODE_W}
                    height={TREE_NODE_H}
                    rx={12}
                  />
                );
              })}

              {entries.map((entry) => {
                const node = entry.item;
                const point = points.get(node.id);
                if (!point) return null;
                const state = elementPhase(phase, node.id);
                const classes = ['tree-node'];
                if (!entry.exiting && added.has(node.id)) classes.push('is-added');
                if (!entry.exiting && changed.has(node.id)) classes.push('is-changed');
                if (!entry.exiting && highlightIds.has(node.id)) classes.push('is-highlighted');
                if (state.hidden) classes.push('is-hidden');
                if (state.lane > 0) classes.push(`is-lifted-${state.lane}`);
                if (state.focused) classes.push('is-focus');

                return (
                  <g
                    key={node.id}
                    className={`pos${entry.exiting ? ' is-exiting' : ''}`}
                    style={{
                      transform: `translate(${point.cx - TREE_NODE_W / 2}px, ${
                        point.cy - TREE_NODE_H / 2
                      }px)`,
                    }}
                  >
                    <g className={fxClass(entry.exiting, state)}>
                      <g className={classes.join(' ')}>
                        <rect
                          className="tree-box"
                          width={TREE_NODE_W}
                          height={TREE_NODE_H}
                          rx={12}
                        />
                        <text
                          className="tree-value"
                          x={TREE_NODE_W / 2}
                          y={TREE_NODE_H / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                        >
                          {fitSvgLabel(state.text ?? node.value, 3, 5)}
                        </text>
                        <title>{describeTreeNode(scene.tree, node)}</title>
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
