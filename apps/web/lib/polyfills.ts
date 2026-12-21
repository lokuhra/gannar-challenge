// Replaces Next's `polyfill-module`, which every browser downloads (see next.config.ts, T182). The browsers
// Next 16 supports (Chrome, Edge and Firefox 111, Safari 16.4) have all of it natively except
// `URL.canParse` (Chrome 120, Firefox 115, Safari 17), so only that stays.
const url = URL as { canParse?: (input: string | URL, base?: string | URL) => boolean };

url.canParse ??= (input, base) => {
  try {
    new URL(input, base);
    return true;
  } catch {
    return false;
  }
};

export {};
