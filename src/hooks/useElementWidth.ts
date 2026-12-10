import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** 监听容器宽度，让 SVG 坐标与像素保持 1:1，避免小屏幕文字被整体缩小。 */
export function useElementWidth<T extends HTMLElement>(): {
  ref: RefObject<T | null>;
  width: number;
} {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const update = () => {
      const next = Math.max(0, Math.round(element.clientWidth));
      setWidth((previous) => (previous === next ? previous : next));
    };

    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}
