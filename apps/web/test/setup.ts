import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { resetClockSync } from '../features/sportsbook/clock-sync';

afterEach(() => {
  cleanup();
  resetClockSync(); // the live clock remembers states across mounts (T100)
});

// jsdom lacks the pointer-capture, scroll and resize APIs Radix Select relies on.
const NOOPS = ['hasPointerCapture', 'setPointerCapture', 'releasePointerCapture', 'scrollIntoView'];
if (typeof Element !== 'undefined') {
  for (const name of NOOPS) {
    if (!(name in Element.prototype)) {
      Object.defineProperty(Element.prototype, name, {
        value: () => (name === 'hasPointerCapture' ? false : undefined),
        configurable: true,
      });
    }
  }
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}
