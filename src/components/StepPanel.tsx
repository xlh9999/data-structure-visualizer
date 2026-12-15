import { useEffect, useMemo, useRef, useState } from 'react';
import { diffScene } from '../engine/diff';
import { areaOfOperationType } from '../engine/format';
import { getCurrentFrame } from '../engine/history';
import type { Area } from '../engine/types';
import { useAppStore } from '../store/useAppStore';

function toneForArea(area: Area | null): string {
  return area ? `tone-${area}` : 'tone-neutral';
}

export function StepPanel() {
  const history = useAppStore((state) => state.history);
  const goTo = useAppStore((state) => state.goTo);
  const [listOpen, setListOpen] = useState(false);
  const currentRef = useRef<HTMLButtonElement>(null);

  const frame = getCurrentFrame(history);
  const previous = history.pointer > 0 ? history.frames[history.pointer - 1] : null;
  const diff = useMemo(
    () => diffScene(previous?.scene ?? frame.scene, frame.scene),
    [previous, frame],
  );
  const operation = frame.scene.operation;
  const area = operation ? areaOfOperationType(operation.type) : null;

  useEffect(() => {
    if (listOpen) {
      currentRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [listOpen, history.pointer]);

  return (
    <section className={`step-card ${toneForArea(area)}`} aria-label="步骤说明">
      <div className="step-main">
        <div className="step-topline">
          <span className="step-index">
            第 <strong>{history.pointer + 1}</strong> 步
            <span className="step-total"> / 共 {history.frames.length} 步</span>
          </span>
          <span className={`op-chip ${toneForArea(area)}`}>
            {operation?.label ?? '初始状态'}
          </span>
          <span className="frame-id">帧 #{frame.id}</span>
        </div>

        <p className="step-description">{frame.scene.description}</p>

        <div className="change-row">
          <span className="change-label">本步变化</span>
          {operation
            ? diff.summary.map((item) => (
                <span key={item} className={`change-chip${diff.hasChanges ? '' : ' is-muted'}`}>
                  {item}
                </span>
              ))
            : <span className="change-chip is-muted">等待第一条指令</span>}
          {frame.scene.highlight?.note ? (
            <span className="focus-chip">聚焦：{frame.scene.highlight.note}</span>
          ) : null}
        </div>
      </div>

      <div className="step-side">
        <button
          type="button"
          className="step-list-toggle"
          onClick={() => setListOpen((open) => !open)}
          aria-expanded={listOpen}
          aria-controls="step-history"
        >
          <span>步骤记录</span>
          <span className="count">{history.frames.length}</span>
          <span className={`chev${listOpen ? ' is-open' : ''}`} aria-hidden="true" />
        </button>
      </div>

      {listOpen ? (
        <div className="step-list" id="step-history">
          {history.frames.map((item, index) => {
            const itemOperation = item.scene.operation;
            const itemArea = itemOperation ? areaOfOperationType(itemOperation.type) : null;
            const current = index === history.pointer;
            return (
              <button
                key={item.id}
                ref={current ? currentRef : undefined}
                type="button"
                className={`step-item${current ? ' is-current' : ''}`}
                onClick={() => goTo(index)}
                aria-current={current ? 'step' : undefined}
              >
                <span className={`step-dot ${toneForArea(itemArea)}`} aria-hidden="true" />
                <span className="step-num">{index + 1}</span>
                <span className="step-item-main">
                  <span className="step-item-op">{itemOperation?.label ?? '初始状态'}</span>
                  <span className="step-item-desc">{item.scene.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
