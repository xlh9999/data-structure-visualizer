import { describe, expect, it } from 'vitest';
import {
  buildTreeFromLevelOrder,
  depthOf,
  describeTreeNode,
  findFirstEmptySlot,
  findRoot,
  layoutTree,
  MAX_TREE_DEPTH,
  MAX_TREE_NODES,
  parseLevelOrder,
  treeMap,
  treeOptions,
  TREE_COL,
  TREE_NODE_H,
  TREE_PAD,
  TREE_ROW,
} from '../tree';
import type { TreeNode } from '../types';

function mustParse(raw: string): readonly (string | null)[] {
  const parsed = parseLevelOrder(raw);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.slots;
}

function build(raw: string, startSeq = 1): readonly TreeNode[] {
  return buildTreeFromLevelOrder(mustParse(raw), startSeq).nodes;
}

describe('层序解析', () => {
  it('支持多种分隔符与空位写法', () => {
    expect(mustParse('A, B，C')).toEqual(['A', 'B', 'C']);
    expect(mustParse('A null C')).toEqual(['A', null, 'C']);
    expect(mustParse('A, B, null, D')).toEqual(['A', 'B', null, 'D']);
    // nil / 空 / _ / - / × 都表示空位，末尾的空位会被去掉
    expect(mustParse('A, nil, 空, _, -, ×')).toEqual(['A']);
  });

  it('去掉末尾多余的空位', () => {
    expect(mustParse('A, B, null, null')).toEqual(['A', 'B']);
  });

  it('空输入、孤儿节点、超限输入都会报错', () => {
    const empty = parseLevelOrder('   ');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain('至少一个节点');

    const orphan = parseLevelOrder('A, null, null, D');
    expect(orphan.ok).toBe(false);
    if (!orphan.ok) expect(orphan.error).toContain('没有父节点');

    const tooMany = parseLevelOrder(
      Array.from({ length: MAX_TREE_NODES + 1 }, (_, index) => `n${index}`).join(', '),
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain('最多支持');
  });

  it('超过最大深度时报错', () => {
    const slots = Array.from({ length: 64 }, () => 'null');
    let index = 0;
    for (let depth = 0; depth < MAX_TREE_DEPTH + 1; depth += 1) {
      slots[index] = `n${depth}`;
      index = index * 2 + 1;
    }
    const parsed = parseLevelOrder(slots.join(', '));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain('最大深度');
  });
});

describe('按层序建树', () => {
  it('生成稳定 id、父子关系与下一个序号', () => {
    const result = buildTreeFromLevelOrder(['A', 'B', null, 'D'], 5);
    expect(result.nextSeq).toBe(8);
    expect(result.nodes.map((node) => node.id)).toEqual(['t5', 't6', 't7']);
    expect(result.nodes.map((node) => node.value)).toEqual(['A', 'B', 'D']);

    const root = result.nodes[0]!;
    const left = result.nodes[1]!;
    const grand = result.nodes[2]!;
    expect(root.parentId).toBeNull();
    expect(root.leftId).toBe(left.id);
    expect(root.rightId).toBeNull();
    expect(left.parentId).toBe(root.id);
    expect(left.leftId).toBe(grand.id);
    expect(left.rightId).toBeNull();
    expect(grand.parentId).toBe(left.id);
  });

  it('空位不会占用序号', () => {
    const result = buildTreeFromLevelOrder([null, 'A'], 1);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]?.id).toBe('t1');
    expect(result.nextSeq).toBe(2);
  });

  it('辅助函数：根、深度、描述与选项', () => {
    const nodes = build('A, B, C, D');
    const root = findRoot(nodes);
    expect(root?.value).toBe('A');
    expect(findRoot([])).toBeNull();

    expect(depthOf(nodes, root!.id)).toBe(1);
    expect(depthOf(nodes, nodes[1]!.id)).toBe(2);
    expect(depthOf(nodes, nodes[3]!.id)).toBe(3);
    expect(depthOf(nodes, 'nope')).toBe(0);

    expect(describeTreeNode(nodes, root!)).toContain('根节点');
    expect(describeTreeNode(nodes, nodes[1]!)).toContain('左子');
    expect(describeTreeNode(nodes, nodes[2]!)).toContain('右子');
    expect(treeOptions(nodes)).toHaveLength(4);
    expect(treeOptions(nodes)[0]?.label).toContain('1.');
    expect(treeMap(nodes).size).toBe(4);
  });

  it('按层序找到第一个空位', () => {
    expect(findFirstEmptySlot([])).toBeNull();
    const nodes = build('A, B, C, D');
    const slot = findFirstEmptySlot(nodes);
    expect(slot?.parentId).toBe(nodes[1]!.id);
    expect(slot?.side).toBe('right');

    // 满三层的树也还有空位：第一个空位是最左叶子 D 的左子
    const full = build('A, B, C, D, E, F, G');
    const next = findFirstEmptySlot(full);
    expect(next?.parentId).toBe(full[3]!.id);
    expect(next?.side).toBe('left');
  });
});

describe('树布局', () => {
  it('每个节点都有坐标，父节点位于两个子节点之间', () => {
    const nodes = build('A, B, C, D, E, F, G');
    const layout = layoutTree(nodes);

    expect(layout.positions.size).toBe(nodes.length);
    expect(layout.maxDepth).toBe(3);
    expect(layout.width).toBe(TREE_PAD * 2 + 4 * TREE_COL);
    expect(layout.height).toBe(TREE_PAD * 2 + 2 * TREE_ROW + TREE_NODE_H);

    const root = layout.positions.get(nodes[0]!.id)!;
    const left = layout.positions.get(nodes[1]!.id)!;
    const right = layout.positions.get(nodes[2]!.id)!;
    expect(left.cx).toBeLessThan(root.cx);
    expect(root.cx).toBeLessThan(right.cx);
    expect(root.cx).toBeCloseTo((left.cx + right.cx) / 2, 5);
    expect(left.cy).toBeGreaterThan(root.cy);
    expect(left.cy - root.cy).toBe(TREE_ROW);
    expect(root.depth).toBe(1);
  });

  it('单节点与空树', () => {
    const single = layoutTree(build('A'));
    expect(single.positions.size).toBe(1);
    expect(single.width).toBeGreaterThan(0);
    expect(single.height).toBeGreaterThan(0);

    const empty = layoutTree([]);
    expect(empty.positions.size).toBe(0);
    expect(empty.maxDepth).toBe(0);
    expect(empty.width).toBeGreaterThan(0);
  });
});
