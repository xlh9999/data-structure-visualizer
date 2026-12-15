import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { fitSvgLabel } from '../engine/format';
import {
  assignCells,
  GRAPH_NODE_H,
  GRAPH_NODE_W,
  GRAPH_PAD,
  layoutFromCells,
  pointsTooClose,
  resolvePoints,
} from '../engine/graph';
import type { GraphPoint } from '../engine/graph';
import type { GraphInstance } from '../engine/types';
import { usePositionMemory } from '../hooks/usePositionMemory';
import { useAppStore } from '../store/useAppStore';
import { useRenderList } from '../hooks/useRenderList';
import { elementPhase, fxClass } from './panelTypes';
import type { InstancePanelProps } from './panelTypes';
import { EmptyState, VizCard } from './VizCard';

const NODE_PAD = 30;
const ARROW = 10;
/** 拖动的活动范围：比网格大一些，允许把顶点摆到网格外面。 */
const DRAG_MAX_W = 1200;
const DRAG_MAX_H = 800;
const POSITIONS_KEY = 'ds-visualizer.graph.positions.v1';

type PositionMap = Record<string, GraphPoint>;

function loadPositions(): PositionMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(POSITIONS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const result: PositionMap = {};
    for (const [id, point] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof point !== 'object' || point === null) continue;
      const { cx, cy } = point as { cx?: unknown; cy?: unknown };
      if (typeof cx !== 'number' || typeof cy !== 'number') continue;
      result[id] = { cx, cy };
    }
    return result;
  } catch {
    return {};
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function GraphPanel({
  instance,
  diff,
  phase,
  holdMs,
  highlightIds,
}: InstancePanelProps<GraphInstance>) {
  const execute = useAppStore((state) => state.execute);
  const directed = useAppStore((state) => state.directed);
  const setDirected = useAppStore((state) => state.setDirected);
  const nodes = instance.nodes;
  const edges = instance.edges;
  const nodeEntries = useRenderList(nodes, holdMs);
  const edgeEntries = useRenderList(edges, holdMs);
  const [manual, setManual] = useState<PositionMap>(loadPositions);
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  // 每个顶点记住自己占的格子：删掉别的顶点时剩下的不会重新排位、也就不会叠在一起
  const cellsRef = useRef<Map<string, number>>(new Map());
  const cells = useMemo(() => {
    const currentIds = new Set(nodes.map((node) => node.id));
    const reserved = Object.entries(manual)
      .filter(([id]) => currentIds.has(id))
      .map(([, point]) => point);
    const next = assignCells(nodes, cellsRef.current, reserved);
    cellsRef.current = next;
    return next;
  }, [nodes, manual, layoutEpoch]);
  const layout = useMemo(() => layoutFromCells(cells, nodes), [cells, nodes]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const downRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);

  // 顶点被删除后，清掉已经不存在的起点
  useEffect(() => {
    if (pendingFrom && !nodes.some((node) => node.id === pendingFrom)) {
      setPendingFrom(null);
    }
  }, [nodes, pendingFrom]);

  // 拖动后的位置单独保存，不做进历史帧；换设备或刷新后仍然有效
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(POSITIONS_KEY, JSON.stringify(manual));
      } catch {
        // 存储不可用时忽略，拖动本身仍然生效
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [manual]);

  const exitingNodeIds = nodeEntries
    .filter((entry) => entry.exiting)
    .map((entry) => entry.item.id);
  // 最终坐标：保证没有两个顶点叠在同一点（拖动中的那个保持跟手）
  const resolved = useMemo(
    () => resolvePoints(nodes, manual, layout.positions, draggingId),
    [nodes, manual, layout.positions, draggingId],
  );
  const points = usePositionMemory(nodes, exitingNodeIds, () => resolved);

  // 画布至少要装下所有顶点（包括拖到网格外面的那些），否则会被裁掉
  const canvas = useMemo(() => {
    let maxX = 0;
    let maxY = 0;
    for (const point of resolved.values()) {
      maxX = Math.max(maxX, point.cx);
      maxY = Math.max(maxY, point.cy);
    }
    return {
      width: Math.max(layout.width, maxX + GRAPH_PAD),
      height: Math.max(layout.height, maxY + GRAPH_PAD),
    };
  }, [resolved, layout]);

  const toSvg = (event: ReactPointerEvent): GraphPoint => {
    const svg = svgRef.current;
    if (!svg) return { cx: 0, cy: 0 };
    const rect = svg.getBoundingClientRect();
    const scaleX = rect.width === 0 ? 1 : canvas.width / rect.width;
    const scaleY = rect.height === 0 ? 1 : canvas.height / rect.height;
    return {
      cx: (event.clientX - rect.left) * scaleX,
      cy: (event.clientY - rect.top) * scaleY,
    };
  };

  const startDrag = (event: ReactPointerEvent<SVGGElement>, id: string, point: GraphPoint) => {
    event.preventDefault();
    event.stopPropagation();
    const current = toSvg(event);
    dragRef.current = { id, dx: current.cx - point.cx, dy: current.cy - point.cy };
    downRef.current = { x: event.clientX, y: event.clientY };
    movedRef.current = false;
    setDraggingId(id);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: ReactPointerEvent<SVGGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    if (downRef.current) {
      const moved = Math.hypot(
        event.clientX - downRef.current.x,
        event.clientY - downRef.current.y,
      );
      if (moved > 4) movedRef.current = true;
    }
    const current = toSvg(event);
    const cx = clamp(current.cx - drag.dx, GRAPH_PAD, DRAG_MAX_W - GRAPH_PAD);
    const cy = clamp(current.cy - drag.dy, GRAPH_PAD, DRAG_MAX_H - GRAPH_PAD);
    setManual((previous) => ({ ...previous, [drag.id]: { cx, cy } }));
  };

  const endDrag = (event: ReactPointerEvent<SVGGElement>, id: string) => {
    if (!dragRef.current) return;
    const wasDrag = movedRef.current;
    dragRef.current = null;
    downRef.current = null;
    movedRef.current = false;
    setDraggingId(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!wasDrag && linkMode) handleNodeClick(id);
    if (wasDrag) dropGuard(id);
  };

  /** 松手时如果正好压在别的顶点上，退回它自己的格子，避免两个顶点叠在一起看不出来。 */
  const dropGuard = (id: string) => {
    const own = manual[id];
    if (!own) return;
    const hit = nodes.some((node) => {
      if (node.id === id) return false;
      const point = resolved.get(node.id);
      return point ? pointsTooClose(point, own) : false;
    });
    if (!hit) return;
    setManual((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  };

  /** 连线模式：第一次点选起点，第二次点选终点并连边。 */
  const handleNodeClick = (id: string) => {
    if (!pendingFrom) {
      setPendingFrom(id);
      return;
    }
    if (pendingFrom === id) {
      setPendingFrom(null);
      return;
    }
    execute({
      type: 'graph:addEdge',
      target: instance.id,
      from: pendingFrom,
      to: id,
      directed,
    });
    setPendingFrom(null);
  };

  const pendingValue = pendingFrom
    ? (nodes.find((node) => node.id === pendingFrom)?.value ?? '')
    : '';

  const resetLayout = () => {
    // 只清掉本实例的手动位置，同时让它的顶点按顺序重新排一遍，顺手把删掉的空位收拢
    const ownIds = new Set(nodes.map((node) => node.id));
    const nextCells = new Map(cellsRef.current);
    for (const id of ownIds) nextCells.delete(id);
    cellsRef.current = nextCells;
    setManual((previous) => {
      const next = { ...previous };
      for (const id of ownIds) delete next[id];
      return next;
    });
    setLayoutEpoch((epoch) => epoch + 1);
  };

  const addedNodes = new Set(diff?.graph.nodesAdded ?? []);
  const addedEdges = new Set(diff?.graph.edgesAdded ?? []);
  const highlighted = new Set(highlightIds);
  const isEmpty = nodes.length === 0 && nodeEntries.length === 0;
  const hasManual = nodes.some((node) => manual[node.id] !== undefined);

  return (
    <VizCard
      tone="graph"
      title={instance.name}
      badge={`${nodes.length} 个顶点 · ${edges.length} 条边`}
      hint="按住顶点拖动位置 · 边会自动跟随 · 有向边带箭头"
    >
      <div className="viz-body">
        {isEmpty ? (
          <EmptyState
            title={`${instance.name} 还是空的`}
            hint="先在右侧「添加顶点」，再连接两个顶点「添加边」。"
          />
        ) : (
          <>
            <div className="graph-tools">
              <div className="graph-modes">
                <button
                  type="button"
                  className={`mode-chip${linkMode ? ' is-on' : ''}`}
                  onClick={() => {
                    setLinkMode((open) => !open);
                    setPendingFrom(null);
                  }}
                  aria-pressed={linkMode}
                >
                  {linkMode ? '连线模式：开' : '连线模式'}
                </button>
                <div className="mode-seg" role="group" aria-label="边的类型">
                  <button
                    type="button"
                    className={directed ? 'is-on' : ''}
                    onClick={() => setDirected(true)}
                    aria-pressed={directed}
                  >
                    有向边
                  </button>
                  <button
                    type="button"
                    className={directed ? '' : 'is-on'}
                    onClick={() => setDirected(false)}
                    aria-pressed={!directed}
                  >
                    无向边
                  </button>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={resetLayout}
                disabled={!hasManual}
              >
                重置布局
              </button>
            </div>
            <p className="graph-tip">
              {linkMode
                ? pendingFrom
                  ? `起点已选：${pendingValue} · 再点一个顶点作为终点（点它自己取消）`
                  : `点第一个顶点作为起点，再点第二个顶点作为终点，自动连一条${
                      directed ? '有向边' : '无向边'
                    }。`
                : '按住顶点可拖动位置（自动保存）；开启连线模式后，在图上点两下顶点就能连边。'}
            </p>
            <div className="svg-scroll">
              <svg
                ref={svgRef}
                className="viz-svg-center graph-canvas"
                onPointerDown={() => {
                  // 点空白处取消已经选好的起点
                  if (linkMode && pendingFrom) setPendingFrom(null);
                }}
                width={canvas.width}
                height={canvas.height}
                viewBox={`0 0 ${canvas.width} ${canvas.height}`}
                role="img"
                aria-label={`${instance.name}，${nodes.length} 个顶点，${edges.length} 条边`}
              >
                {edgeEntries.map((entry) => {
                  const edge = entry.item;
                  const from = points.get(edge.from);
                  const to = points.get(edge.to);
                  if (!from || !to) return null;
                  const dx = to.cx - from.cx;
                  const dy = to.cy - from.cy;
                  const length = Math.hypot(dx, dy) || 1;
                  const ux = dx / length;
                  const uy = dy / length;
                  const startX = from.cx + ux * NODE_PAD;
                  const startY = from.cy + uy * NODE_PAD;
                  const tipX = to.cx - ux * NODE_PAD;
                  const tipY = to.cy - uy * NODE_PAD;
                  const endX = edge.directed ? tipX - ux * ARROW : tipX;
                  const endY = edge.directed ? tipY - uy * ARROW : tipY;
                  const baseX = tipX - ux * ARROW;
                  const baseY = tipY - uy * ARROW;
                  const nx = -uy * (ARROW / 2);
                  const ny = ux * (ARROW / 2);

                  const hidden =
                    elementPhase(phase, edge.from).hidden || elementPhase(phase, edge.to).hidden;
                  const focused = phase?.focus?.includes(edge.id) ?? false;
                  const classes = ['graph-edge'];
                  if (!entry.exiting && addedEdges.has(edge.id)) classes.push('is-drawing');
                  if (hidden) classes.push('is-hidden');
                  if (focused) classes.push('is-focus');

                  return (
                    <g key={edge.id} className={`fx${entry.exiting ? ' anim-out' : ''}`}>
                      <g className={classes.join(' ')}>
                        <line
                          className="graph-edge-line"
                          pathLength={1}
                          x1={startX}
                          y1={startY}
                          x2={endX}
                          y2={endY}
                        />
                        {edge.directed ? (
                          <polygon
                            className="graph-arrow"
                            points={`${tipX},${tipY} ${baseX + nx},${baseY + ny} ${baseX - nx},${
                              baseY - ny
                            }`}
                          />
                        ) : null}
                      </g>
                    </g>
                  );
                })}

                {nodeEntries.map((entry) => {
                  const node = entry.item;
                  const point = points.get(node.id);
                  if (!point) return null;
                  const state = elementPhase(phase, node.id);
                  const classes = ['graph-node'];
                  if (!entry.exiting && addedNodes.has(node.id)) classes.push('is-added');
                  if (!entry.exiting && highlighted.has(node.id)) classes.push('is-highlighted');
                  if (state.hidden) classes.push('is-hidden');
                  if (state.lane > 0) classes.push(`is-lifted-${state.lane}`);
                  if (state.focused) classes.push('is-focus');
                  if (!entry.exiting) classes.push('is-draggable');
                  if (!entry.exiting && linkMode) classes.push('is-linkable');
                  if (draggingId === node.id) classes.push('is-dragging');
                  if (pendingFrom === node.id) classes.push('is-link-from');

                  return (
                    <g
                      key={node.id}
                      className={`pos${entry.exiting ? ' is-exiting' : ''}${
                        draggingId === node.id ? ' is-dragging' : ''
                      }`}
                      style={{
                        transform: `translate(${point.cx - GRAPH_NODE_W / 2}px, ${
                          point.cy - GRAPH_NODE_H / 2
                        }px)`,
                      }}
                    >
                      <g className={fxClass(entry.exiting, state)}>
                        <g
                          className={classes.join(' ')}
                          onPointerDown={
                            entry.exiting ? undefined : (event) => startDrag(event, node.id, point)
                          }
                          onPointerMove={entry.exiting ? undefined : moveDrag}
                          onPointerUp={
                            entry.exiting ? undefined : (event) => endDrag(event, node.id)
                          }
                          onPointerCancel={
                            entry.exiting ? undefined : (event) => endDrag(event, node.id)
                          }
                        >
                          <rect
                            className="graph-box"
                            width={GRAPH_NODE_W}
                            height={GRAPH_NODE_H}
                            rx={12}
                          />
                          <text
                            className="graph-value"
                            x={GRAPH_NODE_W / 2}
                            y={GRAPH_NODE_H / 2}
                            textAnchor="middle"
                            dominantBaseline="middle"
                          >
                            {fitSvgLabel(state.text ?? node.value, 3, 5)}
                          </text>
                          <title>{`顶点 ${node.value}（可拖动）`}</title>
                        </g>
                      </g>
                    </g>
                  );
                })}
              </svg>
            </div>
          </>
        )}
      </div>
    </VizCard>
  );
}
