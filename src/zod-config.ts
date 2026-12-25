import { z } from 'zod';
// The Content Security Policy forbids eval, so tell zod not to probe for it.
z.config({ jitless: true });
