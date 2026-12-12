import { z } from 'zod';

/** Every error response. `code` is stable and machine-readable; clients map it to their own text. */
export const ErrorResponse = z.object({
  code: z.string(),
  message: z.string().optional(),
  details: z.unknown().optional(),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;
