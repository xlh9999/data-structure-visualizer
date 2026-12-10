import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import { CloseIcon } from './Icons';

export function NoticeToast() {
  const notice = useAppStore((state) => state.notice);
  const dismiss = useAppStore((state) => state.dismissNotice);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(dismiss, 4600);
    return () => window.clearTimeout(timer);
  }, [notice, dismiss]);

  if (!notice) return null;

  return (
    <div
      className={`toast toast-${notice.kind}`}
      role={notice.kind === 'error' ? 'alert' : 'status'}
      key={notice.id}
    >
      <span className="toast-mark" aria-hidden="true" />
      <span className="toast-text">{notice.text}</span>
      <button type="button" className="toast-close" onClick={dismiss} aria-label="关闭提示">
        <CloseIcon size={14} />
      </button>
    </div>
  );
}
