import request from 'supertest';
import app from '../src/app';
import { closeDatabase } from '../src/db';
import { routes } from '../src/openapi';

afterAll(closeDatabase);

describe('OpenAPI document', () => {
  const registered = (app as any)._router.stack
    .filter((l: any) => l.route && l.route.path !== '*')
    .flatMap((l: any) => Object.keys(l.route.methods).map((m) => ({
      name: `${m.toUpperCase()} ${l.route.path}`,
      handlers: l.route.stack.map((h: any) => h.name) as string[],
    })));

  it('covers exactly the routes the app has', () => {
    expect(Object.keys(routes).sort()).toEqual(registered.map((r: any) => r.name).sort());
  });

  it('matches how each route behaves: request checks and sign-in', () => {
    for (const { name, handlers } of registered) {
      const doc = routes[name];
      expect([name, handlers.includes('validate')]).toEqual([name, Boolean(doc.body || doc.query)]);
      expect([name, handlers.includes('requireAuth')]).toEqual([name, !doc.public]);
    }
  });

  it('is served without signing in, with details from the Zod schemas', async () => {
    const res = await request(app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    const scan = res.body.paths['/api/dna/scan'].post;
    expect(scan.requestBody.content['application/json'].schema).toMatchObject({ required: ['url'], properties: { url: { type: 'string' } } });
    expect(res.body.paths['/api/usage/tier'].post.requestBody.content['application/json'].schema.properties.tier.enum).toEqual(['free', 'pro', 'enterprise']);
    expect(res.body.paths['/api/assets/{id}/versions/{versionId}/restore'].post.parameters.map((p: any) => p.name)).toEqual(['id', 'versionId']);
  });

  it('answers 400, not 500, when a field has the wrong type', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: { $ne: null }, password: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^email: /);
  });
});
