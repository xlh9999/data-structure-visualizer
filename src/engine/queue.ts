import type { QueueKind, Scene, ValueItem } from './types';

export const MIN_CIRCULAR_CAPACITY = 2;
export const MAX_CIRCULAR_CAPACITY = 12;

/** 队列元素所在的物理槽位：循环队列按 (队首槽位 + 逻辑下标) 取模，其余队列就是逻辑下标。 */
export function queueSlotOf(
  kind: QueueKind,
  capacity: number,
  head: number,
  index: number,
): number {
  if (kind !== 'circular') return index;
  const size = Math.max(capacity, 1);
  return (((head + index) % size) + size) % size;
}

/** 按物理槽位排列的队列元素，空槽位为 undefined。 */
export function queueSlotItems(scene: Scene): (ValueItem | undefined)[] {
  if (scene.queueKind !== 'circular') return [...scene.queue];
  const slots: (ValueItem | undefined)[] = Array.from(
    { length: Math.max(scene.queueCapacity, scene.queue.length) },
    () => undefined,
  );
  scene.queue.forEach((item, index) => {
    slots[queueSlotOf('circular', scene.queueCapacity, scene.queueHead, index)] = item;
  });
  return slots;
}

/** 队尾元素所在的槽位；队列为空时返回 null。 */
export function queueTailSlot(scene: Scene): number | null {
  if (scene.queue.length === 0) return null;
  return queueSlotOf(
    scene.queueKind,
    scene.queueCapacity,
    scene.queueHead,
    scene.queue.length - 1,
  );
}
