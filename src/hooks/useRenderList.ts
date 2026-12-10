import { useEffect, useRef, useState } from 'react';

export interface RenderEntry<T> {
  readonly item: T;
  /** 该元素在本帧（或退场前那一帧）中的位置。 */
  readonly index: number;
  readonly exiting: boolean;
}

/**
 * 在帧切换时保留刚被删除的元素一小段时间，使其能够播放淡出动画。
 * 元素位置始终取自其所在的帧，防止退场元素跳到新位置。
 */
export function useRenderList<T extends { readonly id: string }>(
  items: readonly T[],
  duration = 460,
): RenderEntry<T>[] {
  const [render, setRender] = useState<RenderEntry<T>[]>(() =>
    items.map((item, index) => ({ item, index, exiting: false })),
  );
  const timer = useRef<number | null>(null);

  useEffect(() => {
    setRender((previous) => {
      const currentIds = new Set(items.map((item) => item.id));
      const exiting = previous
        .filter((entry) => !entry.exiting && !currentIds.has(entry.item.id))
        .map((entry) => ({ ...entry, exiting: true }));
      const next = items.map((item, index) => ({ item, index, exiting: false }));
      return [...next, ...exiting];
    });

    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setRender((previous) => previous.filter((entry) => !entry.exiting));
    }, duration);

    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [items, duration]);

  return render;
}
