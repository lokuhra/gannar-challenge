import type { OperationsView } from 'contracts';
import type { ReactElement } from 'react';

const WIDTH = 600;
const HEIGHT = 120;
const PAD = 4;

/** The request rate over the window as a line; the text alternative states the peak and the latest value. */
export function RateChart({
  points,
  label,
  description,
}: {
  points: OperationsView['requestsPerSecond'];
  label: string;
  description: string;
}): ReactElement {
  const peak = Math.max(1, ...points.map((point) => point.perSecond));
  const step = points.length > 1 ? (WIDTH - PAD * 2) / (points.length - 1) : 0;
  const path = points
    .map((point, index) => {
      const x = PAD + index * step;
      const y = HEIGHT - PAD - (point.perSecond / peak) * (HEIGHT - PAD * 2);
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg
      role="img"
      aria-label={label}
      aria-description={description}
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
      className="h-32 w-full text-primary"
      preserveAspectRatio="none"
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
