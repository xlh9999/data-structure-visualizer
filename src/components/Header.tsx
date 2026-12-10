import { useRef } from 'react';
import type { ChangeEvent } from 'react';
import { useAppStore } from '../store/useAppStore';
import {
  DownloadIcon,
  LogoMark,
  SparklesIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';

function fileTimestamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours(),
  )}${pad(now.getMinutes())}`;
}

export function Header() {
  const history = useAppStore((state) => state.history);
  const loadDemo = useAppStore((state) => state.loadDemo);
  const resetHistory = useAppStore((state) => state.resetHistory);
  const importHistory = useAppStore((state) => state.importHistory);
  const exportHistory = useAppStore((state) => state.exportHistory);
  const showNotice = useAppStore((state) => state.showNotice);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasProgress = history.frames.length > 1;

  const handleDemo = () => {
    if (hasProgress && !window.confirm('载入示例会替换当前的全部步骤记录，确定继续吗？')) {
      return;
    }
    loadDemo();
  };

  const handleReset = () => {
    if (
      hasProgress &&
      !window.confirm('确定清空所有步骤和数据结构吗？此操作不可撤销。')
    ) {
      return;
    }
    resetHistory();
  };

  const handleExport = () => {
    const json = exportHistory();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ds-history-${fileTimestamp()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showNotice('info', `已导出 ${history.frames.length} 个步骤的 JSON 文件。`);
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      showNotice('error', '导入文件过大（最大 8 MB）。');
      return;
    }
    if (hasProgress && !window.confirm('导入会替换当前的全部步骤记录，确定继续吗？')) {
      return;
    }
    try {
      const text = await file.text();
      importHistory(text);
    } catch {
      showNotice('error', '读取文件失败，请重试。');
    }
  };

  return (
    <header className="app-header">
      <div className="brand">
        <LogoMark size={44} />
        <div className="brand-text">
          <h1>数据结构与调用栈可视化沙盒</h1>
          <p>手动下达指令 · 逐帧回放 · 递归调用可视化</p>
        </div>
      </div>

      <div className="header-actions">
        <button type="button" className="btn btn-soft" onClick={handleDemo}>
          <SparklesIcon size={17} />
          <span>载入示例</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => fileInputRef.current?.click()}
          title="从 JSON 文件导入历史"
        >
          <UploadIcon size={17} />
          <span className="btn-label">导入 JSON</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={handleExport}
          title="导出为 JSON 文件"
        >
          <DownloadIcon size={17} />
          <span className="btn-label">导出 JSON</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-danger"
          onClick={handleReset}
          title="清空全部步骤"
        >
          <TrashIcon size={17} />
          <span className="btn-label">清空</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImport}
          hidden
          aria-label="选择要导入的 JSON 文件"
        />
      </div>
    </header>
  );
}
