import { Ban, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { ComponentType, ReactElement } from 'react';
import { cn } from './lib/cn';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'BLOCKED';

const LEVELS: Record<
  RiskLevel,
  { icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>; color: string }
> = {
  LOW: { icon: ShieldCheck, color: 'text-risk-low border-risk-low' },
  MEDIUM: { icon: ShieldAlert, color: 'text-risk-medium border-risk-medium' },
  HIGH: { icon: TriangleAlert, color: 'text-risk-high border-risk-high' },
  BLOCKED: { icon: Ban, color: 'text-risk-blocked border-risk-blocked' },
};

/** Level = text label + icon + color token, never color alone (conventions/07). The label is localized by the caller. */
export function RiskLevelBadge({
  level,
  label,
  className,
}: {
  level: RiskLevel;
  label: string;
  className?: string;
}): ReactElement {
  const { icon: Icon, color } = LEVELS[level];
  return (
    <span
      data-level={level}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border bg-transparent px-2.5 py-0.5 text-xs font-semibold',
        color,
        className,
      )}
    >
      <Icon aria-hidden={true} className="size-3.5" />
      {label}
    </span>
  );
}
