import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Nest's DI reads decorator metadata, which only SWC emits here
const plugins = [
  swc.vite({
    module: { type: 'es6' },
    jsc: {
      target: 'es2023',
      parser: { syntax: 'typescript', decorators: true },
      transform: { legacyDecorator: true, decoratorMetadata: true },
    },
  }),
];

export default defineConfig({
  test: {
    // the integration files share one database (and some truncate it), so they run one after another
    fileParallelism: false,
    projects: [
      { plugins, test: { name: 'unit', include: ['src/**/*.test.ts'] } },
      {
        plugins,
        test: {
          name: 'integration',
          include: ['test/**/*.test.ts'],
          globalSetup: ['test/global-setup.ts'],
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
