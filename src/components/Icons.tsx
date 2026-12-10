import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function IconBase({
  size = 18,
  children,
  ...props
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

const strokeProps = {
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export function PlayIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M8 5.4v13.2L18.6 12 8 5.4Z" fill="currentColor" />
    </IconBase>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="6.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" />
      <rect x="13.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" />
    </IconBase>
  );
}

export function FirstIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6 5v14" {...strokeProps} />
      <path d="M18.5 5.5 8.2 12l10.3 6.5V5.5Z" fill="currentColor" />
    </IconBase>
  );
}

export function LastIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M18 5v14" {...strokeProps} />
      <path d="M5.5 5.5 15.8 12 5.5 18.5v-13Z" fill="currentColor" />
    </IconBase>
  );
}

export function PrevIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M15 5.5 8.2 12 15 18.5" {...strokeProps} />
    </IconBase>
  );
}

export function NextIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M9 5.5 15.8 12 9 18.5" {...strokeProps} />
    </IconBase>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M8.5 7.5 4 12l4.5 4.5" {...strokeProps} />
      <path d="M4 12h8.5a6 6 0 0 1 6 6" {...strokeProps} />
    </IconBase>
  );
}

export function RedoIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M15.5 7.5 20 12l-4.5 4.5" {...strokeProps} />
      <path d="M20 12h-8.5a6 6 0 0 0-6 6" {...strokeProps} />
    </IconBase>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 4v11" {...strokeProps} />
      <path d="m7 10.5 5 5 5-5" {...strokeProps} />
      <path d="M5 19.5h14" {...strokeProps} />
    </IconBase>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 20V9" {...strokeProps} />
      <path d="m7 13.5 5-5 5 5" {...strokeProps} />
      <path d="M5 4.5h14" {...strokeProps} />
    </IconBase>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3.5 13.7 9l5.5 1.7-5.5 1.7L12 18l-1.7-5.6L4.8 10.7 10.3 9 12 3.5Z" fill="currentColor" />
      <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" fill="currentColor" opacity="0.55" />
    </IconBase>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 7h15" {...strokeProps} />
      <path d="M9 7V4.8h6V7" {...strokeProps} />
      <path d="M6.5 7l.8 12.2h9.4L17.5 7" {...strokeProps} />
      <path d="M10 11v4.5M14 11v4.5" {...strokeProps} />
    </IconBase>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m6 6 12 12M18 6 6 18" {...strokeProps} />
    </IconBase>
  );
}

export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="48" height="48" rx="14" fill="url(#logo-gradient)" />
      <rect x="11" y="30" width="26" height="7" rx="3.5" fill="white" fillOpacity="0.92" />
      <rect x="11" y="20.5" width="26" height="7" rx="3.5" fill="white" fillOpacity="0.72" />
      <rect x="11" y="11" width="17" height="7" rx="3.5" fill="white" fillOpacity="0.55" />
      <path d="M31 13.5h3.5M33 11.5v4" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
      <defs>
        <linearGradient id="logo-gradient" x1="4" y1="4" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6366F1" />
          <stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
    </svg>
  );
}
