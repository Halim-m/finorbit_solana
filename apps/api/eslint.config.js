import { base } from '@finscope/config/eslint';
import boundaries from 'eslint-plugin-boundaries';

const layer = (type) => ({
  type,
  pattern: `src/modules/*/${type}/**`,
  partialMatch: false,
  capture: ['module'],
});
const sameModule = (...types) => ({
  element: { type: types, captured: { module: '{{ from.element.captured.module }}' } },
});
const anyOf = (...types) => ({ element: { type: types } });
const DRIVERS = ['drizzle-orm', 'drizzle-orm/*', 'pg', 'fastify', 'bullmq'];
const forbid = (group, message) => ({
  'no-restricted-imports': ['error', { patterns: [{ group, message }] }],
});

// Mimari kurallar: bağımlılıklar içe doğru akar, modüller birbirine yalnızca index.ts üzerinden erişir.
export default [
  ...base,
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.test.ts'],
    plugins: { boundaries },
    settings: {
      'import/resolver': { typescript: { project: 'tsconfig.json' } },
      'boundaries/elements': [
        { type: 'public', pattern: 'src/modules/*/index.ts', partialMatch: false, capture: ['module'] },
        { type: 'root', pattern: 'src/modules/*/*.module.ts', partialMatch: false, capture: ['module', 'file'] },
        layer('domain'),
        layer('ports'),
        layer('application'),
        layer('infrastructure'),
        layer('http'),
        { type: 'kernel', pattern: 'src/shared/kernel/**', partialMatch: false },
        { type: 'config', pattern: 'src/shared/config/**', partialMatch: false },
        { type: 'shared', pattern: 'src/shared/**', partialMatch: false },
        { type: 'app', pattern: 'src/*.ts', partialMatch: false },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        2,
        {
          default: 'disallow',
          policies: [
            { allow: { to: { module: { origin: ['external', 'core'] } } } },
            { from: anyOf('kernel'), allow: { to: anyOf('kernel') } },
            { from: anyOf('shared'), allow: { to: anyOf('shared', 'kernel', 'config') } },
            { from: anyOf('config'), allow: { to: anyOf('config') } },
            {
              from: anyOf('domain'),
              allow: { to: [sameModule('domain'), anyOf('kernel')] },
            },
            { from: anyOf('ports'), allow: { to: [sameModule('domain', 'ports'), anyOf('kernel')] } },
            {
              from: anyOf('application'),
              allow: {
                to: [sameModule('domain', 'ports', 'application'), anyOf('kernel', 'config', 'public')],
              },
            },
            {
              from: anyOf('infrastructure'),
              allow: { to: [sameModule('domain', 'ports', 'infrastructure'), anyOf('kernel', 'config', 'shared', 'public')] },
            },
            {
              from: anyOf('http'),
              allow: { to: [sameModule('domain', 'application', 'http'), anyOf('kernel', 'config', 'shared', 'public')] },
            },
            {
              from: anyOf('root'),
              allow: {
                to: [
                  sameModule('domain', 'ports', 'application', 'infrastructure', 'http', 'root'),
                  anyOf('kernel', 'shared', 'public'),
                ],
              },
            },
            {
              from: anyOf('public'),
              allow: { to: [sameModule('domain', 'ports', 'application', 'http', 'infrastructure', 'root')] },
            },
            { from: anyOf('app'), allow: { to: anyOf('app', 'public', 'shared', 'kernel') } },
          ],
        },
      ],
    },
  },
  {
    files: ['src/modules/*/domain/**/*.ts'],
    rules: forbid(['@nestjs/*', ...DRIVERS], 'domain çerçeve ve sürücü bilmez'),
  },
  {
    files: ['src/modules/*/application/**/*.ts'],
    rules: forbid(DRIVERS, 'use case dış dünyaya yalnızca port üzerinden erişir'),
  },
];
