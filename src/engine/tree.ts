import { quote } from './format';
import type { TreeNode } from './types';

export const MAX_TREE_NODES = 31;
export const MAX_TREE_DEPTH = 6;

export const TREE_NODE_W = 54;
export const TREE_NODE_H = 38;
export const TREE_COL = 78;
export const TREE_ROW = 80;
export const TREE_PAD = 30;

const EMPTY_TOKENS: ReadonlySet<string> = new Set([
  'null',
  'nil',
  'none',
  '空',
  '_',
  '-',
  '×',
]);

export type LevelOrderParse =
  | { readonly ok: true; readonly slots: readonly (string | null)[] }
  | { readonly ok: false; readonly error: string };

/** 解析层序序列：支持 null / 空 / _ / - 表示空位。 */
export function parseLevelOrder(raw: string): LevelOrderParse {
  const tokens = raw
    .split(/[\s,，、]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return { ok: false, error: '请输入至少一个节点值' };

  const slots = tokens.map((token) =>
    EMPTY_TOKENS.has(token.toLowerCase()) ? null : token,
  );
  let end = slots.length;
  while (end > 0 && slots[end - 1] === null) end -= 1;
  const trimmed = slots.slice(0, end);

  for (let index = 1; index < trimmed.length; index += 1) {
    const parentIndex = Math.floor((index - 1) / 2);
    if (trimmed[index] !== null && trimmed[parentIndex] === null) {
      return {
        ok: false,
        error: `第 ${index + 1} 个位置没有父节点（第 ${parentIndex + 1} 个位置为空）`,
      };
    }
  }

  const count = trimmed.filter((slot) => slot !== null).length;
  if (count > MAX_TREE_NODES) {
    return { ok: false, error: `树最多支持 ${MAX_TREE_NODES} 个节点` };
  }

  let depth = 1;
  let capacity = 1;
  while (capacity < trimmed.length) {
    depth += 1;
    capacity = capacity * 2 + 1;
  }
  if (depth > MAX_TREE_DEPTH) {
    return { ok: false, error: `树的最大深度为 ${MAX_TREE_DEPTH} 层` };
  }

  return { ok: true, slots: trimmed };
}

interface MutableTreeNode {
  id: string;
  value: string;
  parentId: string | null;
  leftId: string | null;
  rightId: string | null;
}

export function buildTreeFromLevelOrder(
  slots: readonly (string | null)[],
  startSeq: number,
): { readonly nodes: readonly TreeNode[]; readonly nextSeq: number } {
  const nodes: MutableTreeNode[] = [];
  const ids: (string | null)[] = [];
  let seq = startSeq;

  for (const slot of slots) {
    if (slot === null) {
      ids.push(null);
      continue;
    }
    const id = `t${seq}`;
    seq += 1;
    ids.push(id);
    nodes.push({ id, value: slot, parentId: null, leftId: null, rightId: null });
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    if (typeof id !== 'string') continue;
    const node = byId.get(id);
    if (!node) continue;
    const leftId = ids[index * 2 + 1] ?? null;
    const rightId = ids[index * 2 + 2] ?? null;
    node.leftId = leftId;
    node.rightId = rightId;
    if (leftId) {
      const left = byId.get(leftId);
      if (left) left.parentId = node.id;
    }
    if (rightId) {
      const right = byId.get(rightId);
      if (right) right.parentId = node.id;
    }
  }

  return { nodes: nodes as TreeNode[], nextSeq: seq };
}

/** 插入节点时没填值的默认名字：第 2 层叫 L / R，第 3 层起在后面加层数，如 L1、R2。 */
export function defaultNodeName(side: 'left' | 'right', depth: number): string {
  const letter = side === 'left' ? 'L' : 'R';
  const level = depth - 2;
  return level > 0 ? `${letter}${level}` : letter;
}

export function treeMap(nodes: readonly TreeNode[]): Map<string, TreeNode> {
  return new Map(nodes.map((node) => [node.id, node]));
}

export function findRoot(nodes: readonly TreeNode[]): TreeNode | null {
  return nodes.find((node) => node.parentId === null) ?? null;
}

/** 节点所在层数，根节点为 1。 */
export function depthOf(nodes: readonly TreeNode[], nodeId: string): number {
  const byId = treeMap(nodes);
  const guard = new Set<string>();
  let depth = 0;
  let current = byId.get(nodeId);
  while (current && !guard.has(current.id)) {
    guard.add(current.id);
    depth += 1;
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return depth;
}

export function describeTreeNode(nodes: readonly TreeNode[], node: TreeNode): string {
  if (node.parentId === null) return `根节点 ${quote(node.value)}`;
  const parent = treeMap(nodes).get(node.parentId);
  const side = parent?.leftId === node.id ? '左子' : '右子';
  return `${quote(parent?.value ?? '?')} 的${side} ${quote(node.value)}`;
}

export interface TreeOption {
  readonly id: string;
  readonly label: string;
}

export function treeOptions(nodes: readonly TreeNode[]): TreeOption[] {
  return nodes.map((node, index) => ({
    id: node.id,
    label: `${index + 1}. ${describeTreeNode(nodes, node)}`,
  }));
}

/** 按层序找到第一个空子节点位置。 */
export function findFirstEmptySlot(
  nodes: readonly TreeNode[],
): { readonly parentId: string; readonly side: 'left' | 'right' } | null {
  const byId = treeMap(nodes);
  const root = findRoot(nodes);
  if (!root) return null;

  const queue: TreeNode[] = [root];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const node = queue.shift();
    if (!node || seen.has(node.id)) continue;
    seen.add(node.id);
    if (!node.leftId) return { parentId: node.id, side: 'left' };
    if (!node.rightId) return { parentId: node.id, side: 'right' };
    const left = node.leftId ? byId.get(node.leftId) : undefined;
    const right = node.rightId ? byId.get(node.rightId) : undefined;
    if (left) queue.push(left);
    if (right) queue.push(right);
  }
  return null;
}

export interface TreePoint {
  readonly cx: number;
  readonly cy: number;
  readonly depth: number;
}

export interface TreeLayout {
  readonly positions: ReadonlyMap<string, TreePoint>;
  readonly width: number;
  readonly height: number;
  readonly maxDepth: number;
}

const MAX_LAYOUT_DEPTH = 16;

/** 计算每个节点的中心坐标：父节点位于子树上方居中。 */
export function layoutTree(nodes: readonly TreeNode[]): TreeLayout {
  const byId = treeMap(nodes);
  const points = new Map<string, { cx: number; depth: number }>();
  let maxDepth = 0;

  const visit = (id: string, left: number, depth: number): number => {
    const node = byId.get(id);
    if (!node || depth > MAX_LAYOUT_DEPTH) return 0;
    maxDepth = Math.max(maxDepth, depth);
    const leftWidth = node.leftId ? visit(node.leftId, left, depth + 1) : 0;
    const rightWidth = node.rightId ? visit(node.rightId, left + leftWidth, depth + 1) : 0;
    const width = Math.max(1, leftWidth + rightWidth);
    const leftPoint = node.leftId ? points.get(node.leftId) : undefined;
    const rightPoint = node.rightId ? points.get(node.rightId) : undefined;
    let cx: number;
    if (leftPoint && rightPoint) cx = (leftPoint.cx + rightPoint.cx) / 2;
    else if (leftPoint) cx = leftPoint.cx;
    else if (rightPoint) cx = rightPoint.cx;
    else cx = left + width / 2;
    points.set(id, { cx, depth });
    return width;
  };

  const root = findRoot(nodes);
  const units = root ? visit(root.id, 0, 1) : 0;

  const positions = new Map<string, TreePoint>();
  for (const [id, point] of points) {
    positions.set(id, {
      cx: TREE_PAD + point.cx * TREE_COL,
      cy: TREE_PAD + TREE_NODE_H / 2 + (point.depth - 1) * TREE_ROW,
      depth: point.depth,
    });
  }

  return {
    positions,
    width: TREE_PAD * 2 + Math.max(units, 1) * TREE_COL,
    height: TREE_PAD * 2 + Math.max(maxDepth - 1, 0) * TREE_ROW + TREE_NODE_H,
    maxDepth,
  };
}
