import { trace, SpanStatusCode } from '@opentelemetry/api';
import * as dotenv from 'dotenv';

// Self-sufficient regardless of import order (mirrors auth.service.ts) -
// this module can be imported standalone (e.g. by a test file that never
// pulls in app.ts) without silently seeing an unset VECTORIZER_URL just
// because nothing else in that import graph happened to load .env first.
dotenv.config();

const tracer = trace.getTracer('brandcore-embedding-service');

/**
 * Embeds a single piece of text (1024 dimensions) via our own vectoriser
 * (vectorizer/app.py). Returns null (never throws) when VECTORIZER_URL isn't
 * set or the call fails - knowledgeBase.service.ts then falls back to
 * keyword search, so an embedding failure degrades search quality rather
 * than crashing a scan or a chat reply.
 */
export async function embedText(text: string): Promise<number[] | null> {
  const url = process.env.VECTORIZER_URL;
  const trimmed = text.trim();
  if (!url || !trimmed) return null;

  return tracer.startActiveSpan('embed_text', async (span) => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.VECTORIZER_TOKEN || ''}`,
        },
        body: JSON.stringify({ text: trimmed }),
        signal: AbortSignal.timeout(30000), // leaves room for a Lambda cold start
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { vector } = await response.json();
      if (!Array.isArray(vector) || vector.length === 0) throw new Error('response missing vector');
      span.setStatus({ code: SpanStatusCode.OK });
      return vector;
    } catch (err: any) {
      console.warn(`[Embedding] Vectoriser call failed: ${err.message}`);
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      return null;
    } finally {
      span.end();
    }
  });
}

/**
 * Splits long text into overlapping chunks suitable for embedding + vector
 * search. Splits on paragraph boundaries where possible so chunks stay
 * semantically coherent, falling back to a hard character cut only when a
 * single paragraph itself exceeds maxChars.
 */
export function chunkText(text: string, maxChars: number = 1200, overlapChars: number = 150): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      flush();
      // Hard-split an oversized paragraph on its own.
      for (let i = 0; i < para.length; i += maxChars - overlapChars) {
        chunks.push(para.slice(i, i + maxChars));
      }
      continue;
    }

    if (current.length + para.length + 2 > maxChars) {
      flush();
    }
    current = current ? `${current}\n\n${para}` : para;
  }
  flush();

  return chunks;
}
