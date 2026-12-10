import type { ReactNode } from 'react';

export type VizTone =
  | 'array'
  | 'matrix'
  | 'stack'
  | 'queue'
  | 'call'
  | 'tree'
  | 'graph';

interface VizCardProps {
  readonly tone: VizTone;
  readonly title: string;
  readonly badge: string;
  readonly hint?: string;
  readonly children: ReactNode;
  readonly className?: string;
}

export function VizCard({ tone, title, badge, hint, children, className }: VizCardProps) {
  return (
    <section className={`viz-card tone-${tone}${className ? ` ${className}` : ''}`}>
      <header className="viz-head">
        <div className="viz-title-group">
          <span className="tone-dot" aria-hidden="true" />
          <h2>{title}</h2>
          <span className="viz-badge">{badge}</span>
        </div>
        {hint ? <span className="viz-hint">{hint}</span> : null}
      </header>
      {children}
    </section>
  );
}

interface EmptyStateProps {
  readonly title: string;
  readonly hint: string;
}

export function EmptyState({ title, hint }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <span className="empty-glyph" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <div>
        <p className="empty-title">{title}</p>
        <p className="empty-hint">{hint}</p>
      </div>
    </div>
  );
}
