import { trace, SpanStatusCode } from '@opentelemetry/api';

const tracer = trace.getTracer('brandcore-image-service');

const POLLINATIONS_BASE_URL = process.env.POLLINATIONS_BASE_URL || 'https://image.pollinations.ai';
// What the free service actually runs, whatever model is asked for.
const POLLINATIONS_MODEL = 'sana';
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
const MAX_ATTEMPTS = 4;
const REQUEST_TIMEOUT_MS = 60000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * FLUX.2 klein on Cloudflare Workers AI: photographic, no watermark, seconds
 * per image. The free plan covers about 95 square or 48 story images a day,
 * shared by all users, and refuses requests after that rather than charging.
 * Returns null if it isn't set up or can't make the image.
 */
async function generateWithCloudflare(prompt: string, width: number, height: number, seed: number): Promise<Buffer | null> {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!account || !token) return null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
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
      console.warn(`[Image] Cloudflare returned HTTP ${response.status}: ${body?.errors?.[0]?.message || 'no image'}`);
      if (response.status < 500) return null; // bad key, daily limit, refused prompt: trying again won't help
    } catch (err: any) {
      console.warn('[Image] Cloudflare request failed:', err.message);
    }
  }
  return null;
}

/**
 * Generates an image with Cloudflare, or with Pollinations.ai when Cloudflare
 * isn't set up, is down or is out of free images for the day. Pollinations
 * needs no key, but its small model looks less real, is watermarked and allows
 * one image per 45s, so this waits and retries on its rate limit.
 */
export async function generateImage(options: GenerateImageOptions): Promise<GeneratedImage> {
  return tracer.startActiveSpan('generate_image', async (span) => {
    const width = options.width || DEFAULT_WIDTH;
    const height = options.height || DEFAULT_HEIGHT;
    const seed = options.seed ?? Math.floor(Math.random() * 1_000_000);

    span.setAttribute('image.width', width);
    span.setAttribute('image.height', height);

    const promptText = options.negativePrompt
      ? `${options.prompt}. Avoid: ${options.negativePrompt}`
      : options.prompt;

    const cloudflareImage = await generateWithCloudflare(promptText, width, height, seed);
    if (cloudflareImage) {
      span.setAttribute('image.provider', 'cloudflare');
      span.setAttribute('image.bytes', cloudflareImage.length);
      span.setStatus({ code: SpanStatusCode.OK });
      span.end();
      // Cloudflare doesn't say which format it used; PNG and JPEG are told apart by their first byte.
      const mimeType = cloudflareImage[0] === 0x89 ? 'image/png' : 'image/jpeg';
      return { buffer: cloudflareImage, mimeType, provider: 'cloudflare', model: CLOUDFLARE_MODEL, prompt: promptText, width, height };
    }
    span.setAttribute('image.provider', 'pollinations');

    const params = new URLSearchParams({
      width: String(width),
      height: String(height),
      model: POLLINATIONS_MODEL,
      nologo: 'true',
      safe: 'true',
      seed: String(seed),
    });

    const url = `${POLLINATIONS_BASE_URL}/prompt/${encodeURIComponent(promptText)}?${params.toString()}`;

    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(timeout);

        // The free tier answers 402 with Retry-After once its limit (1 image
        // per 45s per network, as of Dec 2026) is hit - waiting that long works.
        const retryAfterMs = Math.min(60, Number(response.headers.get('retry-after')) || 0) * 1000;
        if (response.status === 429 || response.status >= 500 || (response.status === 402 && retryAfterMs)) {
          const backoffMs = retryAfterMs ? retryAfterMs + 1000 : Math.min(16000, 2000 * 2 ** (attempt - 1));
          span.addEvent('image_generation_retry', { attempt, status: response.status, backoffMs });
          lastError = new Error(`Image provider returned ${response.status}`);
          if (attempt < MAX_ATTEMPTS) {
            await sleep(backoffMs);
            continue;
          }
          break;
        }

        if (!response.ok) {
          throw new Error(`Image provider returned ${response.status}`);
        }

        const arrayBuffer = await response.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const mimeType = response.headers.get('content-type') || 'image/jpeg';

        if (buffer.length === 0) {
          throw new Error('Image provider returned an empty response body');
        }

        span.setAttribute('image.bytes', buffer.length);
        span.setAttribute('image.attempts', attempt);
        span.setStatus({ code: SpanStatusCode.OK });

        return {
          buffer,
          mimeType,
          provider: 'pollinations',
          model: POLLINATIONS_MODEL,
          prompt: promptText,
          width,
          height,
        };
      } catch (err: any) {
        clearTimeout(timeout);
        lastError = err;
        if (err.name === 'AbortError') {
          lastError = new Error(`Image generation timed out after ${REQUEST_TIMEOUT_MS}ms`);
        }
        if (attempt < MAX_ATTEMPTS) {
          await sleep(Math.min(16000, 2000 * 2 ** (attempt - 1)));
        }
      }
    }

    const error = lastError || new Error('Image generation failed for an unknown reason');
    span.recordException(error);
    span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
    throw error;
  });
}

const SITE_IMAGE_TIMEOUT_MS = 15000;

/**
 * Downloads a real image already on the scanned brand's own site (captured
 * by crawl_agent.py's extract_site_images), shaped like a GeneratedImage so
 * photoshoot.service.ts's pipeline (QA, compositing, normalizeImage) can
 * treat it identically to a Pollinations render - see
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
