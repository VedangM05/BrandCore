import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { TIERS } from './services/quota.service';

// One entry per API route: the Zod schemas here check incoming requests
// (`validate`, used in app.ts) and generate the OpenAPI document served at
// GET /api/openapi.json, so the two can't disagree. tests/openapi.test.ts
// fails if a route in app.ts has no entry here, or the reverse.

interface RouteDoc {
  summary: string;
  tag: string;
  public?: true;
  /** Success status, when not 200. */
  status?: number;
  body?: z.ZodObject;
  query?: z.ZodObject;
  /** Error text when a required field is absent or empty. */
  missing?: string;
  /** Success content type, when not JSON. */
  produces?: string;
}

const text = z.string().trim().min(1);
const password = z.string().min(1);
const email = text.describe('Email address');
const brandDnaId = text.describe('Brand ID, from a scan or GET /api/projects');
const aspect = z.string().optional().describe('square, portrait or story');
const slideCount = z.number().int().optional().describe('2 to 6; other values are moved into that range');
const campaign = z.object({ brandDnaId, prompt: text.describe('What the campaign is about') });
const metaData = z.record(z.string(), z.any());
const NO_BRIEF = 'Missing brandDnaId or prompt parameter';

export const routes: Record<string, RouteDoc> = {
  'POST /api/auth/register': { tag: 'Auth', summary: 'Create an account and sign in', public: true, status: 201, body: z.object({ email, password }), missing: 'Email and password are required' },
  'POST /api/auth/login': { tag: 'Auth', summary: 'Sign in', public: true, body: z.object({ email, password }), missing: 'Email and password are required' },
  'POST /api/auth/google': { tag: 'Auth', summary: 'Sign in with a Google access token', public: true, body: z.object({ accessToken: text }), missing: 'accessToken is required' },
  'POST /api/auth/refresh': { tag: 'Auth', summary: 'Swap a refresh token for a new pair', public: true, body: z.object({ refreshToken: text }), missing: 'Refresh token is required' },
  'POST /api/auth/logout': { tag: 'Auth', summary: 'Revoke a refresh token', public: true, body: z.object({ refreshToken: z.string().nullish() }) },
  'GET /api/auth/verify-email': { tag: 'Auth', summary: 'Confirm an email address', public: true, query: z.object({ token: text }), missing: 'Token is required' },
  'POST /api/auth/resend-verification': { tag: 'Auth', summary: 'Send the confirmation email again' },
  'POST /api/auth/forgot-password': { tag: 'Auth', summary: 'Email a password reset link', public: true, body: z.object({ email }), missing: 'Email is required' },
  'POST /api/auth/reset-password': { tag: 'Auth', summary: 'Set a new password with a reset token', public: true, body: z.object({ token: text, newPassword: password.describe('At least 8 characters') }), missing: 'Token and new password are required' },

  'POST /api/dna/scan': { tag: 'Brands', summary: 'Scan a website and build its brand profile', body: z.object({ url: text }), missing: 'URL is required' },
  'POST /api/coordinator/run': {
    tag: 'Brands', summary: 'Scan a website and, if given a prompt, generate content from it',
    body: z.object({
      url: text, prompt: z.string().optional(), channel: z.string().optional(),
      generationType: z.enum(['text', 'image', 'post', 'carousel']).optional(),
      scenePrompt: z.string().optional(), style: z.string().optional(), aspect, slideCount,
    }),
    missing: 'url is required',
  },
  'GET /api/dna/:id': { tag: 'Brands', summary: 'Read a brand profile' },
  'PATCH /api/dna/:id': {
    tag: 'Brands', summary: 'Edit a brand profile',
    body: z.object({
      title: z.string().nullish(), tagline: z.string().nullish(), tone: z.string().nullish(),
      colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a hex color such as #1F3B33')).min(1).optional(),
      font_pairings: z.string().nullish(),
    }),
  },
  'POST /api/dna/:id/chat': {
    tag: 'Brands', summary: 'Ask a question about the scanned website',
    body: z.object({
      question: text.max(2000),
      history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })).optional(),
    }),
    missing: 'question is required',
  },
  'GET /api/dna/:id/knowledge-status': { tag: 'Brands', summary: 'Whether the website is ready for questions' },
  'GET /api/dna/:id/chat/history': {
    tag: 'Brands', summary: 'Earlier questions and answers',
    query: z.object({ limit: z.coerce.number<string>().min(1).optional().describe('At most 100'), offset: z.coerce.number<string>().min(0).optional() }),
  },
  'GET /api/projects': { tag: 'Brands', summary: 'List your brands' },
  'DELETE /api/projects/:id': { tag: 'Brands', summary: 'Remove a brand from your list' },

  'POST /api/creative/generate': { tag: 'Content', summary: 'Write campaign copy', body: campaign.extend({ channel: z.string().optional() }), missing: NO_BRIEF },
  'GET /api/creative/ideas': { tag: 'Content', summary: 'Suggest campaign ideas', query: z.object({ brandDnaId }), missing: 'Missing brandDnaId query parameter' },
  'POST /api/photoshoot/image': {
    tag: 'Content', summary: 'Start an image job', status: 202,
    body: z.object({ brandDnaId, scenePrompt: text, style: z.string().optional().describe('Studio, Ingredient, In Use or Contextual'), aspect }),
    missing: 'Missing brandDnaId or scenePrompt parameter',
  },
  'POST /api/photoshoot/post': { tag: 'Content', summary: 'Start a campaign post job', status: 202, body: campaign.extend({ channel: z.string().optional(), aspect }), missing: NO_BRIEF },
  'POST /api/photoshoot/carousel': { tag: 'Content', summary: 'Start a carousel job', status: 202, body: campaign.extend({ slideCount, aspect }), missing: NO_BRIEF },
  'GET /api/jobs/:id': { tag: 'Content', summary: 'Check an image, post or carousel job' },

  'GET /api/assets': {
    tag: 'Assets', summary: 'List and search your images',
    query: z.object({
      brandDnaId: z.string().optional(), type: z.string().optional(), tag: z.string().optional(), searchQuery: z.string().optional(),
      limit: z.coerce.number<string>().int().min(1).optional(), offset: z.coerce.number<string>().int().min(0).optional(),
      sortBy: z.string().optional().describe('name, or the default of newest first'), sortOrder: z.enum(['ASC', 'DESC']).optional(),
    }),
  },
  'POST /api/assets': {
    tag: 'Assets', summary: 'Save an asset record', status: 201,
    body: z.object({
      brandDnaId, name: text, type: text, filePath: text, campaignId: z.string().nullish(), mimeType: z.string().optional(),
      fileSize: z.number().int().optional(), tags: z.array(z.string()).optional(), metaData: metaData.optional(),
    }),
    missing: 'Missing required parameters: brandDnaId, name, type, or filePath',
  },
  'GET /api/assets/:id': { tag: 'Assets', summary: 'Read an image record' },
  'PUT /api/assets/:id': {
    tag: 'Assets', summary: 'Replace an image, keeping the old version, or update its details',
    body: z.object({ imageDataUrl: z.string().optional().describe('PNG, JPEG or WebP as a base64 data URL, up to 15 MB'), metaData: metaData.optional() }),
  },
  'GET /api/assets/:id/download': { tag: 'Assets', summary: 'Download an image', produces: 'image/*' },
  'GET /api/assets/:id/raw-background': { tag: 'Assets', summary: 'Download the image without its headline', produces: 'image/*' },
  'GET /api/assets/:id/versions': { tag: 'Assets', summary: 'List earlier versions of an image' },
  'GET /api/assets/:id/versions/:versionId/image': { tag: 'Assets', summary: 'Download an earlier version', produces: 'image/*' },
  'POST /api/assets/:id/versions/:versionId/restore': { tag: 'Assets', summary: 'Bring back an earlier version; the current one is kept' },

  'GET /api/usage/stats': { tag: 'Usage', summary: 'Your plan and usage' },
  'POST /api/usage/tier': { tag: 'Usage', summary: "Change a user's plan (admins only)", body: z.object({ userId: z.uuid(), tier: z.enum(TIERS) }), missing: 'Missing userId or tier' },
  'POST /api/usage/reset': { tag: 'Usage', summary: "Reset one user's usage, or the shared cache if no user is given (admins only)", body: z.object({ userId: z.uuid().optional() }) },
  'POST /api/cache/check': { tag: 'Usage', summary: 'Look up a cached response', body: z.object({ key: z.string().optional(), prompt: z.string().optional() }) },
  'POST /api/cache/store': {
    tag: 'Usage', summary: 'Cache a response',
    body: z.object({ key: z.string().optional(), prompt: z.string().optional(), data: z.any().refine(Boolean, 'is required'), tokens: z.number().min(0).optional(), costUsd: z.number().min(0).optional() }),
  },

  'GET /api/observability/dashboard': { tag: 'Monitoring', summary: 'Dashboard figures' },
  'POST /api/observability/test-failure': { tag: 'Monitoring', summary: 'Make a test job fail (admins only)', body: z.object({ jobName: z.string().optional(), errorMessage: z.string().optional() }) },
  'GET /api/openapi.json': { tag: 'Monitoring', summary: 'This document', public: true },
  'GET /metrics': { tag: 'Monitoring', summary: 'Prometheus metrics', public: true, produces: 'text/plain' },
  'GET /health': { tag: 'Monitoring', summary: 'Health check', public: true },
};

/** Rejects a request that doesn't match its route's schemas. Put it after requireAuth. */
export function validate(req: Request, res: Response, next: NextFunction) {
  const doc = routes[`${req.method} ${req.route.path}`];
  for (const part of ['body', 'query'] as const) {
    const input = req[part] ?? {};
    const issue = doc?.[part]?.safeParse(input).error?.issues[0];
    if (!issue) continue;
    const value = issue.path.reduce((v: any, key) => v?.[key], input);
    const absent = value === undefined || value === null || (typeof value === 'string' && !value.trim());
    return res.status(400).json({ error: absent && doc.missing ? doc.missing : `${issue.path.join('.')}: ${issue.message}` });
  }
  next();
}

const toSchema = (schema: z.ZodObject): any => {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io: 'input' });
  return rest;
};

export function buildOpenApi() {
  const paths: Record<string, any> = {};
  for (const [route, doc] of Object.entries(routes)) {
    const [method, path] = route.split(' ');
    const params = [...path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
    const query = doc.query ? toSchema(doc.query) : { properties: {} };
    const error = (description: string) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });
    (paths[path.replace(/:(\w+)/g, '{$1}')] ??= {})[method.toLowerCase()] = {
      tags: [doc.tag],
      summary: doc.summary,
      ...(doc.public && { security: [] }),
      parameters: [
        ...params,
        ...Object.entries(query.properties).map(([name, schema]) => ({ name, in: 'query', required: !!query.required?.includes(name), schema })),
      ],
      ...(doc.body && {
        requestBody: { required: !!toSchema(doc.body).required, content: { 'application/json': { schema: toSchema(doc.body) } } },
      }),
      responses: {
        [doc.status ?? 200]: { description: 'Success', content: { [doc.produces ?? 'application/json']: {} } },
        ...((doc.body || doc.query) && { 400: error('A field is missing or invalid') }),
        ...(!doc.public && { 401: error('Not signed in') }),
        ...(params.length && { 404: error('Not found, or not yours') }),
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'BrandCore API', version: '1.0.0' },
    security: [{ bearerAuth: [] }],
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: { Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } } },
    },
  };
}
