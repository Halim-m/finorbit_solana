import { pgSchema } from 'drizzle-orm/pg-core';

/** Everything this service owns lives here; analytics has its own schema and migrations. */
export const core = pgSchema('core');
