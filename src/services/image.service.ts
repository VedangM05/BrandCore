import { trace, SpanStatusCode } from '@opentelemetry/api';

const tracer = trace.getTracer('brandcore-image-service');

const CLOUDFLARE_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';

export interface GenerateImageOptions {
  prompt: string;
  width?: number;
  height?: number;
  seed?: number;
  negativePrompt?: string;
}

export interface GeneratedImage {
  buffer: Buffer;
  mimeType: string;
  provider: string;
  model: string;
  prompt: string;
  width: number;
  height: number;
}

const DEFAULT_WIDTH = 1024;
const DEFAULT_HEIGHT = 1024;
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 60000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One request to Cloudflare. `retry` on the error says whether trying again could help. */
async function requestImage(prompt: string, width: number, height: number, seed: number): Promise<Buffer> {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  const fail = (message: string, retry: boolean) => Object.assign(new Error(message), { retry });
  if (!account || !token) throw fail('Image generation is not set up.', false);

  const form = new FormData();
  for (const [key, value] of Object.entries({ prompt, width, height, seed })) form.append(key, String(value));
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${CLOUDFLARE_MODEL}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body: any = await response.json().catch(() => null);
  if (response.ok && body?.result?.image) return Buffer.from(body.result.image, 'base64');

  const { code, message } = body?.errors?.[0] || {};
  console.warn(`[Image] Cloudflare returned HTTP ${response.status}: ${message || 'no image'}`);
  if (code === 3036) throw fail("Today's free image limit has been reached. Please try again tomorrow.", false);
  if (response.status === 401 || response.status === 403) throw fail('Image generation is not set up correctly.', false);
  // A 400 is usually the content filter misjudging one picture, so a new seed can pass.
  throw fail('The image could not be generated. Please try again, or describe the scene differently.', true);
}

/**
 * Generates an image with FLUX.2 klein on Cloudflare Workers AI: photographic,
 * no watermark, seconds per image. The free plan covers about 95 square or 48
 * story images a day, shared by all users, and refuses requests after that
 * rather than charging. Error messages are shown to the user as they are.
 */
export async function generateImage(options: GenerateImageOptions): Promise<GeneratedImage> {
  return tracer.startActiveSpan('generate_image', async (span) => {
    const width = options.width || DEFAULT_WIDTH;
    const height = options.height || DEFAULT_HEIGHT;
    const seed = options.seed ?? Math.floor(Math.random() * 1_000_000);
    const prompt = options.negativePrompt ? `${options.prompt}. Avoid: ${options.negativePrompt}` : options.prompt;
    span.setAttributes({ 'image.provider': 'cloudflare', 'image.width': width, 'image.height': height });

    try {
      for (let attempt = 1; ; attempt++) {
        try {
          const buffer = await requestImage(prompt, width, height, seed + attempt - 1);
          span.setAttributes({ 'image.bytes': buffer.length, 'image.attempts': attempt });
          span.setStatus({ code: SpanStatusCode.OK });
          // Cloudflare doesn't say which format it used; PNG and JPEG are told apart by their first byte.
          const mimeType = buffer[0] === 0x89 ? 'image/png' : 'image/jpeg';
          return { buffer, mimeType, provider: 'cloudflare', model: CLOUDFLARE_MODEL, prompt, width, height };
        } catch (err: any) {
          if (err.retry === undefined) console.warn('[Image] Cloudflare request failed:', err.message); // network or timeout
          if (err.retry === false || attempt === MAX_ATTEMPTS) {
            throw err.retry === undefined ? new Error('The image service could not be reached. Please try again.') : err;
          }
          await sleep(1000 * attempt);
        }
      }
    } catch (err: any) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      throw err;
    } finally {
      span.end();
    }
  });
}

const SITE_IMAGE_TIMEOUT_MS = 15000;

/**
 * Downloads a real image already on the scanned brand's own site (captured
 * by crawl_agent.py's extract_site_images), shaped like a GeneratedImage so
 * photoshoot.service.ts's pipeline (QA, compositing, normalizeImage) can
 * treat it identically to a generated one - see
 * findMatchingSiteImage/generateBrandQaApprovedImage. `provider: 'site-asset'`
 * distinguishes it from a genuinely AI-generated image in asset metadata.
 */
export async function fetchSiteImage(url: string, width: number, height: number): Promise<GeneratedImage> {
  return tracer.startActiveSpan('fetch_site_image', async (span) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SITE_IMAGE_TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!response.ok) {
        throw new Error(`Site image fetch failed with status ${response.status}`);
      }
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.length === 0) {
        throw new Error('Site image fetch returned an empty response body');
      }
      const mimeType = response.headers.get('content-type') || 'image/jpeg';
      span.setAttribute('image.bytes', buffer.length);
      span.setStatus({ code: SpanStatusCode.OK });
      return { buffer, mimeType, provider: 'site-asset', model: 'existing-site-image', prompt: url, width, height };
    } catch (err: any) {
      clearTimeout(timeout);
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      throw err;
    } finally {
      span.end();
    }
  });
}
