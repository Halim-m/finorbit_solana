import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/**/*.schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  // the database also holds the analytics schema; this service owns only `core`
  schemaFilter: ['core'],
});
