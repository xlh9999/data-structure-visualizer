import { SPEED_OPTIONS, useAppStore } from '../store/useAppStore';
import {
  FirstIcon,
  LastIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  RedoIcon,
  UndoIcon,
} from './Icons';

export function PlayerBar() {
  const history = useAppStore((state) => state.history);
  const isPlaying = useAppStore((state) => state.isPlaying);
  const speed = useAppStore((state) => state.speed);
  const goTo = useAppStore((state) => state.goTo);
  const undo = useAppStore((state) => state.undo);
  const redo = useAppStore((state) => state.redo);
  const togglePlay = useAppStore((state) => state.togglePlay);
  const setSpeed = useAppStore((state) => state.setSpeed);

  const total = history.frames.length;
  const pointer = history.pointer;
  const isFirst = pointer === 0;
  const isLast = pointer >= total - 1;
  const pct = total > 1 ? (pointer / (total - 1)) * 100 : 0;

  return (
    <section className="player-card" aria-label="步骤播放器">
      <div className="player-row">
        <div className="transport" role="group" aria-label="播放控制">
          <button
            type="button"
            className="icon-btn"
            onClick={() => goTo(0)}
            disabled={isFirst}
            title="回到首帧"
            aria-label="回到首帧"
          >
            <FirstIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => goTo(pointer - 1)}
            disabled={isFirst}
            title="上一步"
            aria-label="上一步"
          >
            <PrevIcon />
          </button>
          <button
            type="button"
            className="play-btn"
            onClick={togglePlay}
            title={isPlaying ? '暂停自动播放' : '自动播放'}
            aria-label={isPlaying ? '暂停自动播放' : '自动播放'}
          >
            {isPlaying ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => goTo(pointer + 1)}
            disabled={isLast}
            title="下一步"
            aria-label="下一步"
          >
            <NextIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => goTo(total - 1)}
            disabled={isLast}
            title="跳到末帧"
            aria-label="跳到末帧"
          >
            <LastIcon />
          </button>
        </div>

        <div className="player-divider" aria-hidden="true" />

        <div className="undo-group" role="group" aria-label="撤销重做">
          <button
            type="button"
            className="text-icon-btn"
            onClick={undo}
            disabled={isFirst}
            title="撤销（帧指针后退一步）"
          >
            <UndoIcon size={16} />
            <span>撤销</span>
          </button>
          <button
            type="button"
            className="text-icon-btn"
            onClick={redo}
            disabled={isLast}
            title="重做（帧指针前进一步）"
          >
            <RedoIcon size={16} />
            <span>重做</span>
          </button>
        </div>

        <div className="player-spacer" />

        <div className="speed-group" role="group" aria-label="播放速度">
          <span className="speed-label">速度</span>
          {SPEED_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              className={`speed-btn${speed === option ? ' is-active' : ''}`}
              onClick={() => setSpeed(option)}
              aria-pressed={speed === option}
            >
              {option}×
            </button>
          ))}
        </div>
      </div>

      <div className="timeline-row">
        <span className="timeline-label">时间轴</span>
        <input
          type="range"
          className="timeline"
          min={0}
          max={Math.max(total - 1, 0)}
          step={1}
          value={Math.min(pointer, total - 1)}
          onChange={(event) => goTo(Number(event.target.value))}
          disabled={total <= 1}
          aria-label="时间轴进度"
          style={{
            background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${pct}%, #e8ebf4 ${pct}%, #e8ebf4 100%)`,
          }}
        />
        <div className="step-count" aria-live="polite">
          <strong>{pointer + 1}</strong>
          <span>/ {total}</span>
        </div>
      </div>
    </section>
  );
}
