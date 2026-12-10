import { quote } from './format';
import type { GraphEdge, GraphNode } from './types';

export const MAX_GRAPH_NODES = 12;
export const MAX_GRAPH_EDGES = 24;

export const GRAPH_NODE_W = 52;
export const GRAPH_NODE_H = 38;
export const GRAPH_PAD = 26;
/** 网格布局的格子尺寸：留出画边和箭头的空间。 */
export const GRAPH_CELL_W = 118;
export const GRAPH_CELL_H = 96;
const MIN_GRAPH_W = 260;
const MIN_GRAPH_H = 156;

/** 查找重复边：无向边不区分方向。 */
export function findEdge(
  edges: readonly GraphEdge[],
  from: string,
  to: string,
  directed: boolean,
): GraphEdge | null {
  return (
    edges.find((edge) => {
      if (edge.directed !== directed) return false;
      if (edge.from === from && edge.to === to) return true;
      return !directed && edge.from === to && edge.to === from;
    }) ?? null
  );
}

export function describeGraphNode(node: GraphNode): string {
  return `顶点 ${quote(node.value)}`;
}

export interface GraphOption {
  readonly id: string;
  readonly label: string;
}

export function graphNodeOptions(nodes: readonly GraphNode[]): GraphOption[] {
  return nodes.map((node, index) => ({ id: node.id, label: `${index + 1}. ${node.value}` }));
}

export function describeGraphEdge(
  nodes: readonly GraphNode[],
  edge: GraphEdge,
): string {
  const values = new Map(nodes.map((node) => [node.id, node.value]));
  const from = values.get(edge.from) ?? '?';
  const to = values.get(edge.to) ?? '?';
  return `${quote(from)} ${edge.directed ? '→' : '—'} ${quote(to)}`;
}

export interface GraphPoint {
  readonly cx: number;
  readonly cy: number;
}

export interface GraphLayout {
  readonly positions: ReadonlyMap<string, GraphPoint>;
  readonly width: number;
  readonly height: number;
}

/** 网格列数固定，格子编号 → 坐标的映射才不会因为节点数量变化而整体挪位。 */
export const GRAPH_COLS = 4;

/** 格子编号对应的节点中心坐标。 */
export function cellPoint(cell: number): GraphPoint {
  const col = cell % GRAPH_COLS;
  const row = Math.floor(cell / GRAPH_COLS);
  return {
    cx: GRAPH_PAD + GRAPH_NODE_W / 2 + col * GRAPH_CELL_W,
    cy: GRAPH_PAD + GRAPH_NODE_H / 2 + row * GRAPH_CELL_H,
  };
}

/** 顶点框外再留一点余量，两个框挨上了就算「贴在一起」。 */
export const GRAPH_OVERLAP_GAP = 10;

/** 两个顶点的方框是否相碰：按矩形判断，斜着放也不会压在一起。 */
export function pointsTooClose(a: GraphPoint, b: GraphPoint): boolean {
  return (
    Math.abs(a.cx - b.cx) < GRAPH_NODE_W + GRAPH_OVERLAP_GAP &&
    Math.abs(a.cy - b.cy) < GRAPH_NODE_H + GRAPH_OVERLAP_GAP
  );
}

/**
 * 给每个顶点分配一个「稳定的」格子编号：
 * - 已有顶点保留原来的格子，删除别的顶点不会让它挪位；
 * - 新顶点占用编号最小的空位，并避开被手动拖动占据的位置。
 */
export function assignCells(
  nodes: readonly GraphNode[],
  previous: ReadonlyMap<string, number> = new Map(),
  reserved: readonly GraphPoint[] = [],
): Map<string, number> {
  const cells = new Map<string, number>();
  const used = new Set<number>();

  for (const node of nodes) {
    const cell = previous.get(node.id);
    if (cell === undefined || used.has(cell)) continue;
    cells.set(node.id, cell);
    used.add(cell);
  }

  for (const node of nodes) {
    if (cells.has(node.id)) continue;
    let cell = 0;
    while (used.has(cell) || reserved.some((point) => pointsTooClose(point, cellPoint(cell)))) {
      cell += 1;
    }
    cells.set(node.id, cell);
    used.add(cell);
  }

  return cells;
}

/** 按格子编号算出位置，并按实际用到的最大行列决定画布尺寸。 */
export function layoutFromCells(
  cells: ReadonlyMap<string, number>,
  nodes: readonly GraphNode[],
): GraphLayout {
  const positions = new Map<string, GraphPoint>();
  let maxCol = 0;
  let maxRow = 0;

  for (const node of nodes) {
    const cell = cells.get(node.id);
    if (cell === undefined) continue;
    positions.set(node.id, cellPoint(cell));
    maxCol = Math.max(maxCol, cell % GRAPH_COLS);
    maxRow = Math.max(maxRow, Math.floor(cell / GRAPH_COLS));
  }

  return {
    positions,
    width: Math.max(MIN_GRAPH_W, GRAPH_PAD * 2 + GRAPH_NODE_W + maxCol * GRAPH_CELL_W),
    height: Math.max(MIN_GRAPH_H, GRAPH_PAD * 2 + GRAPH_NODE_H + maxRow * GRAPH_CELL_H),
  };
}

/** 一次性排版（无历史状态时使用）：等价于「所有顶点都重新分配格子」。 */
export function layoutGraph(nodes: readonly GraphNode[]): GraphLayout {
  return layoutFromCells(assignCells(nodes), nodes);
}


/**
 * 算出当前每个顶点的最终坐标，保证没有两个顶点叠在同一点：
 * 手动拖过的位置优先，但和别的顶点重合时退回它自己的格子；
 * 格子也被占了就找第一个空位。
 */
export function resolvePoints(
  nodes: readonly GraphNode[],
  manual: Readonly<Record<string, GraphPoint>>,
  homes: ReadonlyMap<string, GraphPoint>,
  keepId: string | null = null,
): Map<string, GraphPoint> {
  const result = new Map<string, GraphPoint>();
  const taken: GraphPoint[] = [];

  const isFree = (point: GraphPoint): boolean =>
    !taken.some((other) => pointsTooClose(other, point));

  const firstFreeCell = (): GraphPoint => {
    for (let cell = 0; cell < 256; cell += 1) {
      const point = cellPoint(cell);
      if (isFree(point)) return point;
    }
    return { cx: GRAPH_PAD, cy: GRAPH_PAD };
  };

  for (const node of nodes) {
    const home = homes.get(node.id);
    const dragged = manual[node.id];
    let point: GraphPoint | undefined;

    if (dragged && (node.id === keepId || isFree(dragged))) {
      point = dragged;
    } else {
      point = home && isFree(home) ? home : firstFreeCell();
    }

    result.set(node.id, point);
    taken.push(point);
  }
  return result;
}
