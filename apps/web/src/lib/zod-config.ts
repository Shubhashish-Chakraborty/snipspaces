import { z } from 'zod';

// Zod 4 compiles object parsers with `new Function`, and even its feature probe is reported as a
// violation under our CSP (no 'unsafe-eval'). Jitless mode parses without eval. Must run before
// the first parse, so main.tsx imports this module first (DECISIONS.md D-021).
z.config({ jitless: true });
