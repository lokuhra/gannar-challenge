import type { ReactElement, ReactNode } from 'react';
import type { Locale } from 'i18n';

/**
 * Round inline SVG flags (never emoji flags: Windows renders those as letters, D128). Decorative:
 * the language name always sits next to them or in the control's accessible name.
 */
function Frame({ id, children }: { id: string; children: ReactNode }): ReactElement {
  return (
    <svg
      aria-hidden={true}
      focusable="false"
      viewBox="0 0 24 24"
      className="size-5 shrink-0 rounded-full"
    >
      <clipPath id={id}>
        <circle cx="12" cy="12" r="12" />
      </clipPath>
      <g clipPath={`url(#${id})`}>{children}</g>
    </svg>
  );
}

function UnitedStates(): ReactElement {
  return (
    <Frame id="flag-us">
      <rect width="24" height="24" fill="#ffffff" />
      {[0, 2, 4, 6, 8, 10, 12].map((row) => (
        <rect key={row} y={row * (24 / 13)} width="24" height={24 / 13} fill="#b22234" />
      ))}
      <rect width="11" height={(24 / 13) * 7} fill="#3c3b6e" />
      {[2.5, 5.5, 8.5].flatMap((x) =>
        [2.2, 5.2, 8.2, 11.2].map((y) => (
          <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="0.6" fill="#ffffff" />
        )),
      )}
    </Frame>
  );
}

function Spain(): ReactElement {
  return (
    <Frame id="flag-es">
      <rect width="24" height="24" fill="#aa151b" />
      <rect y="6" width="24" height="12" fill="#f1bf00" />
    </Frame>
  );
}

function Brazil(): ReactElement {
  return (
    <Frame id="flag-br">
      <rect width="24" height="24" fill="#009b3a" />
      <path d="M12 3.5 22 12 12 20.5 2 12Z" fill="#fedf00" />
      <circle cx="12" cy="12" r="4.6" fill="#002776" />
      <path d="M7.7 11.2c3-.9 6.6-.3 8.7 1.6" stroke="#ffffff" strokeWidth="0.9" fill="none" />
    </Frame>
  );
}

const FLAGS: Record<Locale, () => ReactElement> = { en: UnitedStates, es: Spain, pt: Brazil };

/** en = United States, es = Spain, pt = Brazil. */
export function Flag({ locale }: { locale: Locale }): ReactElement {
  const Component = FLAGS[locale];
  return <Component />;
}
