import { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** Validates a request part against its contract: `@Body(new ZodPipe(SignInBody))`. */
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    return this.schema.parse(value);
  }
}
