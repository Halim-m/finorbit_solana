import { z } from "zod";

// Zod probes `Function("")` to compile faster validators. Pages run under a CSP without 'unsafe-eval' (and
// Hermes on mobile has no eval), so the probe only produces a violation report. Skip it: same results.
z.config({ jitless: true });
