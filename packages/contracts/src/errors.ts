import { z } from 'zod';
import { ErrorCodeSchema } from './enums';

export const ErrorSchema = z.object({
  code: ErrorCodeSchema,
  /** English, for developers; the UI translates by code. */
  message: z.string(),
  requestId: z.string(),
  details: z.array(z.object({ path: z.string(), issue: z.string() })).optional(),
});
export type ApiError = z.infer<typeof ErrorSchema>;
