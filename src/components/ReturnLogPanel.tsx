import type { Scene } from '../engine/types';
import { VizCard } from './VizCard';

/** 返回记录：每弹出一层就写一行，明确写出「第几次调用 → 返回值」。 */
export function ReturnLogPanel({ scene }: { readonly scene: Scene }) {
  if (scene.returnLog.length === 0) return null;

  return (
    <VizCard
      tone="call"
      title="返回记录"
      badge={`${scene.returnLog.length} 条`}
      hint="每返回一层就记一条，顺序就是实际出栈的顺序"
    >
      <div className="viz-body">
        <ol className="ret-log">
          {scene.returnLog.map((record, index) => (
            <li key={`${record.frameId}-${index}`}>
              <span className="ret-index">{index + 1}</span>
              <span className="ret-name">
                {record.ordinal === null ? record.fn : `第 ${record.ordinal} 次调用`}
              </span>
              <span className="ret-depth">深度 {record.depth}</span>
              <span className="ret-arrow" aria-hidden="true">
                →
              </span>
              <span className="ret-value">
                返回值 <strong>{record.value ?? '（无）'}</strong>
              </span>
              <span className="ret-reason">{record.reason}</span>
            </li>
          ))}
        </ol>
      </div>
    </VizCard>
  );
}
