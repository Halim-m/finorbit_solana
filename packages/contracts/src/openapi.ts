import { z } from 'zod';
import { ErrorResponse } from './errors.js';
import { routes, type RouteDefinition } from './routes.js';

const schema = (type: z.ZodType) => ({ 'application/json': { schema: z.toJSONSchema(type) } });

function parameters(query: z.ZodObject) {
  return Object.entries(query.shape).map(([name, type]) => ({
    name,
    in: 'query',
    required: !(type as z.ZodType).safeParse(undefined).success,
    schema: z.toJSONSchema(type as z.ZodType),
  }));
}

function operation(id: string, route: RouteDefinition) {
  const responses: Record<string, unknown> = {};
  for (const [status, type] of Object.entries(route.responses)) {
    responses[status] = type
      ? { description: `HTTP ${status}`, content: schema(type) }
      : { description: `HTTP ${status}` };
  }
  responses.default = { description: 'Error', content: schema(ErrorResponse) };
  return {
    operationId: id,
    summary: route.summary,
    ...(route.auth ? { security: [{ bearer: [] }] } : {}),
    ...(route.query ? { parameters: parameters(route.query) } : {}),
    ...(route.body ? { requestBody: { required: true, content: schema(route.body) } } : {}),
    responses,
  };
}

export function buildOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [id, route] of Object.entries<RouteDefinition>(routes)) {
    (paths[route.path] ??= {})[route.method] = operation(id, route);
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Finorbit API', version: '1' },
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
    paths,
  };
}
