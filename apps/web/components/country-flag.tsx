import { Globe } from 'lucide-react';
import type { ReactElement } from 'react';

type Stripes = readonly ['v' | 'h', ...string[]];

/** Flags of the countries of the catalogue as stripes; anything else shows a globe. Never emoji (D128). */
const FLAGS: Record<string, Stripes> = {
  IT: ['v', '#009246', '#ffffff', '#ce2b37'],
  FR: ['v', '#0055a4', '#ffffff', '#ef4135'],
  DE: ['h', '#000000', '#dd0000', '#ffce00'],
  ES: ['h', '#aa151b', '#f1bf00', '#f1bf00', '#aa151b'],
  NL: ['h', '#ae1c28', '#ffffff', '#21468b'],
  AR: ['h', '#74acdf', '#ffffff', '#74acdf'],
  PT: ['v', '#006600', '#006600', '#ff0000', '#ff0000', '#ff0000'],
  BR: ['h', '#009c3b', '#ffdf00', '#009c3b'],
  GB: ['h', '#012169', '#ffffff', '#c8102e', '#ffffff', '#012169'],
};

/** Round inline flag for an ISO 3166 alpha-2 code; decorative, the country is always written next to it. */
export function CountryFlag({ code }: { code?: string | undefined }): ReactElement {
  const stripes = code === undefined ? undefined : FLAGS[code.toUpperCase()];
  if (!stripes) {
    return <Globe aria-hidden={true} className="size-4 shrink-0 text-muted-foreground" />;
  }
  const [direction, ...colors] = stripes;
  return (
    <svg
      aria-hidden={true}
      focusable="false"
      viewBox="0 0 24 24"
      className="size-4 shrink-0 rounded-full"
    >
      {colors.map((color, index) => {
        const size = 24 / colors.length;
        return direction === 'v' ? (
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
        );
      })}
    </svg>
  );
}
