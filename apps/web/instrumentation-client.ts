// Next runs this in the browser before the app's modules (T179).
import { config } from 'zod/v4/core';

// zod compiles parsers with `Function` when it can and probes for it while building schemas; the CSP
// forbids eval, so the probe is a console violation. Set before any client schema exists.
config({ jitless: true });
