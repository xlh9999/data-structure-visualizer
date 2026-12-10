import { describe, expect, it } from 'vitest';
import {
  describeGraphEdge,
  describeGraphNode,
  findEdge,
  graphNodeOptions,
  GRAPH_NODE_H,
  GRAPH_NODE_W,
  GRAPH_PAD,
  assignCells,
  cellPoint,
  layoutFromCells,
  resolvePoints,
  layoutGraph,
  MAX_GRAPH_EDGES,
  MAX_GRAPH_NODES,
} from '../graph';
import type { GraphEdge, GraphNode } from '../types';

const NODES: readonly GraphNode[] = [
  { id: 'g1', value: 'S' },
  { id: 'g2', value: 'A' },
  { id: 'g3', value: 'B' },
];

const EDGES: readonly GraphEdge[] = [
  { id: 'e1', from: 'g1', to: 'g2', directed: true },
  { id: 'e2', from: 'g2', to: 'g3', directed: false },
];

describe('查找边', () => {
  it('有向边区分方向，无向边不区分方向', () => {
    expect(findEdge(EDGES, 'g1', 'g2', true)?.id).toBe('e1');
    expect(findEdge(EDGES, 'g2', 'g1', true)).toBeNull();
    expect(findEdge(EDGES, 'g2', 'g3', false)?.id).toBe('e2');
    expect(findEdge(EDGES, 'g3', 'g2', false)?.id).toBe('e2');
  });

  it('类型不同或顶点不同都找不到', () => {
    expect(findEdge(EDGES, 'g1', 'g2', false)).toBeNull();
    expect(findEdge(EDGES, 'g2', 'g3', true)).toBeNull();
    expect(findEdge(EDGES, 'g1', 'g3', false)).toBeNull();
    expect(findEdge([], 'g1', 'g2', true)).toBeNull();
  });
});

describe('图布局', () => {
  it('顶点按加入顺序排在网格上，位置不重叠', () => {
    const layout = layoutGraph(NODES);
    expect(layout.positions.size).toBe(NODES.length);
    expect(layout.width).toBeGreaterThanOrEqual(GRAPH_NODE_W + GRAPH_PAD * 2);
    expect(layout.height).toBeGreaterThanOrEqual(GRAPH_NODE_H + GRAPH_PAD * 2);

    const points = [...layout.positions.values()];
    expect(new Set(points.map((point) => `${point.cx},${point.cy}`)).size).toBe(points.length);
  });

  it('新增顶点不会挪动已有顶点', () => {
    const three = layoutGraph(NODES);
    const four = layoutGraph([...NODES, { id: 'g4', value: 'v4' }]);

    for (const node of NODES) {
      expect(four.positions.get(node.id)).toEqual(three.positions.get(node.id));
    }
    expect(four.positions.get('g4')).toBeDefined();
  });

  it('删除一个顶点后，其余顶点留在原来的格子里，新顶点补进空位', () => {
    const five = Array.from({ length: 5 }, (_, index) => ({ id: `g${index}`, value: `v${index}` }));
    const before = assignCells(five);

    const afterDelete = assignCells(five.filter((node) => node.id !== 'g1'), before);
    expect(afterDelete.get('g0')).toBe(before.get('g0'));
    expect(afterDelete.get('g2')).toBe(before.get('g2'));
    expect(afterDelete.get('g3')).toBe(before.get('g3'));
    expect(afterDelete.get('g4')).toBe(before.get('g4'));

    const added = assignCells(
      [...five.filter((node) => node.id !== 'g1'), { id: 'g9', value: 'v9' }],
      afterDelete,
    );
    expect(added.get('g9')).toBe(before.get('g1'));
  });

  it('新顶点的格子会避开被拖动占据的位置', () => {
    const nodes = [{ id: 'g1', value: 'A' }, { id: 'g2', value: 'B' }];
    const cells = assignCells(nodes, new Map(), [cellPoint(0)]);
    expect(cells.get('g1')).toBe(1);
    expect(cells.get('g2')).toBe(2);
  });

  it('手动位置压到别的顶点上时，退回自己的格子，绝不会叠在一起', () => {
    const nodes = [
      { id: 'g1', value: 'A' },
      { id: 'g2', value: 'B' },
      { id: 'g3', value: 'C' },
    ];
    const cells = assignCells(nodes);
    const homes = layoutFromCells(cells, nodes).positions;

    // 把 g2 拖到 g1 的位置上
    const points = resolvePoints(nodes, { g2: homes.get('g1')! }, homes);
    const unique = new Set(
      [...points.values()].map((point) => `${Math.round(point.cx)},${Math.round(point.cy)}`),
    );
    expect(unique.size).toBe(3);
    expect(points.get('g2')).toEqual(homes.get('g2'));

    // 正常放在空地上的手动位置会被保留
    const free = { cx: homes.get('g1')!.cx + 40, cy: homes.get('g1')!.cy + 160 };
    const kept = resolvePoints(nodes, { g2: free }, homes);
    expect(kept.get('g2')).toEqual(free);
  });

  it('顶点越多画布越大', () => {
    const small = layoutGraph(NODES);
    const large = layoutGraph(
      Array.from({ length: 9 }, (_, index) => ({ id: `g${index}`, value: `v${index}` })),
    );
    expect(large.width).toBeGreaterThan(small.width);
    expect(large.height).toBeGreaterThan(small.height);
    expect(large.positions.size).toBe(9);
  });

  it('单个顶点与空图', () => {
    const single = layoutGraph([NODES[0]!]);
    expect(single.width).toBe(260);
    expect(single.height).toBe(156);
    expect(single.positions.get(NODES[0]!.id)).toEqual({
      cx: GRAPH_PAD + GRAPH_NODE_W / 2,
      cy: GRAPH_PAD + GRAPH_NODE_H / 2,
    });

    const empty = layoutGraph([]);
    expect(empty.positions.size).toBe(0);
    expect(empty.width).toBe(260);
  });
});

describe('图的中文描述', () => {
  it('顶点、边与选项', () => {
    expect(describeGraphNode(NODES[0]!)).toContain('顶点');
    expect(describeGraphNode(NODES[0]!)).toContain('S');
    expect(describeGraphEdge(NODES, EDGES[0]!)).toContain('→');
    expect(describeGraphEdge(NODES, EDGES[1]!)).toContain('—');
    expect(describeGraphEdge([], EDGES[0]!)).toContain('?');

    const options = graphNodeOptions(NODES);
    expect(options).toHaveLength(3);
    expect(options[0]?.label).toBe('1. S');
    expect(options[2]?.id).toBe('g3');
  });

  it('规模上限', () => {
    expect(MAX_GRAPH_NODES).toBeGreaterThan(0);
    expect(MAX_GRAPH_EDGES).toBeGreaterThan(0);
  });
});
