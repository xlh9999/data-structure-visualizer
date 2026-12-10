import { useRef } from 'react';

/**
 * 记住每个元素最近一次出现时的位置，供退场动画使用。
 * 只保留「当前帧 + 退场中」的 id，避免无限增长；同一帧重复渲染结果一致。
 */
export function usePositionMemory<T extends { readonly id: string }, P>(
  items: readonly T[],
  exitingIds: readonly string[],
  compute: (items: readonly T[]) => ReadonlyMap<string, P>,
): ReadonlyMap<string, P> {
  const memory = useRef<Map<string, P>>(new Map());
  const current = compute(items);
  const keep = new Set<string>(items.map((item) => item.id));
  for (const id of exitingIds) keep.add(id);

  const points = new Map<string, P>();
  for (const [id, point] of current) points.set(id, point);
  for (const [id, point] of memory.current) {
    if (!current.has(id) && keep.has(id)) points.set(id, point);
  }
  memory.current = points;
  return points;
}
