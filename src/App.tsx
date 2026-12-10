import { useEffect } from 'react';
import { useAppStore, useCurrentScene } from './store/useAppStore';
import { Header } from './components/Header';
import { NoticeToast } from './components/NoticeToast';
import { OperationPanel } from './components/OperationPanel';
import { PlayerBar } from './components/PlayerBar';
import { Stage } from './components/Stage';
import { StepPanel } from './components/StepPanel';

function usePlayback(): void {
  const isPlaying = useAppStore((state) => state.isPlaying);
  const speed = useAppStore((state) => state.speed);
  const advanceAuto = useAppStore((state) => state.advanceAuto);
  const pause = useAppStore((state) => state.pause);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = Math.round(1500 / speed);
    const timer = window.setInterval(() => {
      if (!advanceAuto()) pause();
    }, interval);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, advanceAuto, pause]);
}

export default function App() {
  const scene = useCurrentScene();
  usePlayback();

  return (
    <div className="app-shell">
      <div className="bg-glow bg-glow-a" aria-hidden="true" />
      <div className="bg-glow bg-glow-b" aria-hidden="true" />
      <div className="app">
        <Header />
        <PlayerBar />
        <StepPanel />
        <div className="workspace">
          <Stage scene={scene} />
          <OperationPanel />
        </div>
        <footer className="app-footer">
          <p>顶部选择一种结构，舞台上只展示它；每个操作都会生成一帧不可变快照，在历史帧上继续操作会截断其后的步骤。</p>
          <p>递归：在「递归调用」里只写「先做什么、再做什么」，什么时候停止递归由你决定；代码块不占调用栈，只有递归调用才压入新的一层。</p>
          <p className="footer-meta">纯前端 · 数据自动保存在本机 localStorage · 支持导出 / 导入 JSON</p>
        </footer>
      </div>
      <NoticeToast />
    </div>
  );
}
