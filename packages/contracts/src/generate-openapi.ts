import { writeFileSync } from 'node:fs';
import { buildOpenApi } from './openapi.js';

const target = new URL('../openapi.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(buildOpenApi(), null, 2)}\n`);
