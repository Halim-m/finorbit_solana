import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

export const POOL = Symbol('Pool');
export const DB = Symbol('Database');
export type Database = NodePgDatabase;
