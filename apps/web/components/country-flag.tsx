import { Globe } from 'lucide-react';
import type { ReactElement } from 'react';

type Stripes = readonly [direction: 'v' | 'h', ...colors: string[]];

function stripes([direction, ...colors]: Stripes): ReactElement[] {
  const size = 24 / colors.length;
  return colors.map((color, index) =>
    direction === 'v' ? (
      <rect
        key={`${color}-${String(index)}`}
        x={index * size}
        width={size}
        height="24"
        fill={color}
      />
    ) : (
      <rect
        key={`${color}-${String(index)}`}
        y={index * size}
        width="24"
        height={size}
        fill={color}
      />
    ),
  );
}

function England(): ReactElement[] {
  return [
    <rect key="field" width="24" height="24" fill="#ffffff" />,
    <rect key="v" x="10" width="4" height="24" fill="#ce1124" />,
    <rect key="h" y="10" width="24" height="4" fill="#ce1124" />,
  ];
}

function UnitedStates(): ReactElement[] {
  return [
    <rect key="field" width="24" height="24" fill="#ffffff" />,
    ...[0, 2, 4, 6, 8, 10, 12].map((row) => (
      <rect key={row} y={row * (24 / 13)} width="24" height={24 / 13} fill="#b22234" />
    )),
    <rect key="canton" width="11" height={(24 / 13) * 7} fill="#3c3b6e" />,
  ];
}

function Brazil(): ReactElement[] {
  return [
    <rect key="field" width="24" height="24" fill="#009b3a" />,
    <path key="diamond" d="M12 3.5 22 12 12 20.5 2 12Z" fill="#fedf00" />,
    <circle key="globe" cx="12" cy="12" r="4.6" fill="#002776" />,
  ];
}

function Portugal(): ReactElement[] {
  return [
    <rect key="green" width="9.6" height="24" fill="#006600" />,
    <rect key="red" x="9.6" width="14.4" height="24" fill="#ff0000" />,
    <circle key="shield" cx="9.6" cy="12" r="3.4" fill="#ffcc00" />,
  ];
}

function Mexico(): ReactElement[] {
  return [
    ...stripes(['v', '#006847', '#ffffff', '#ce1126']),
    <circle key="emblem" cx="12" cy="12" r="2.6" fill="#8c5a2b" />,
  ];
}

/**
 * Flags of the countries of the catalogue, drawn as SVG (never emoji, D128). `GB` is the Premier League
 * in the catalogue and is shown as England, like GANNAR does; anything else (CONMEBOL...) shows a globe.
 */
const FLAGS: Record<string, () => ReactElement[]> = {
  IT: () => stripes(['v', '#009246', '#ffffff', '#ce2b37']),
  FR: () => stripes(['v', '#0055a4', '#ffffff', '#ef4135']),
  DE: () => stripes(['h', '#000000', '#dd0000', '#ffce00']),
  ES: () => stripes(['h', '#aa151b', '#f1bf00', '#f1bf00', '#aa151b']),
  NL: () => stripes(['h', '#ae1c28', '#ffffff', '#21468b']),
  AR: () => stripes(['h', '#74acdf', '#ffffff', '#74acdf']),
  CO: () => stripes(['h', '#fcd116', '#fcd116', '#003893', '#ce1126']),
  BO: () => stripes(['h', '#d52b1e', '#f9e300', '#007934']),
  MX: Mexico,
  GB: England,
  'GB-ENG': England,
  US: UnitedStates,
  BR: Brazil,
  PT: Portugal,
};

/** Round inline flag for an ISO 3166 alpha-2 code (or `GB-ENG`); decorative, the country is always written next to it. */
export function CountryFlag({
  code,
  className = 'size-4',
}: {
  code?: string | undefined;
  className?: string;
}): ReactElement {
  const key = code?.toUpperCase();
  const draw = key === undefined || !Object.hasOwn(FLAGS, key) ? undefined : FLAGS[key];
  if (draw === undefined) {
    return <Globe aria-hidden={true} className="size-4 shrink-0 text-muted-foreground" />;
  }
  return (
    <svg
      aria-hidden={true}
      focusable="false"
      data-flag={key}
      viewBox="0 0 24 24"
      className={`${className} shrink-0 rounded-full`}
    >
      {draw()}
    </svg>
  );
}
