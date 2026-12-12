import 'reflect-metadata';
import { createApp } from './create-app.js';
import { loadEnv } from './shared/config/env.js';

const env = loadEnv();
const app = await createApp(env);
await app.listen({ host: '0.0.0.0', port: env.PORT });
