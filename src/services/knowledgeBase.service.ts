import { trace, SpanStatusCode } from '@opentelemetry/api';
import { query } from '../db';
import { chunkText, embedText } from './embedding.service';
import { defaultQueueManager } from './queue.service';

const tracer = trace.getTracer('brandcore-knowledge-base-service');

const INDEX_KNOWLEDGE_JOB = 'index_brand_knowledge';

export interface IndexKnowledgeJobPayload {
  brandDnaId: string;
}

export interface KnowledgeResult {
  type: string;
  text: string;
  score: number;
}

// Our Lambda takes ~2s per chunk and the AWS account allows 10 at once;
// the rest is left for chat questions.
const EMBED_CONCURRENCY = 5;

/**
 * Chunks a scanned brand's crawled content and indexes it into the
 * knowledge_chunks table (spec Phase B: "Knowledge Base Creation").
 * Re-indexing (a rescan of the same URL) replaces the brand's prior chunks
 * so stale content from an old version of the site doesn't linger.
 *
 * All text is saved first and vectors are filled in afterwards: without
 * Redis this runs inside the scan request (see queue.service.ts), and if the
 * host cuts that off, whatever got a vector is searchable.
 * ponytail: chunks left without a vector are skipped by vector search until a
 * rescan - move indexing to src/worker.ts if scans get cut off in practice.
 */
export async function indexBrandKnowledge(brandDnaId: string): Promise<{ chunksIndexed: number }> {
  return tracer.startActiveSpan('index_brand_knowledge', async (span) => {
    try {
      span.setAttribute('knowledge.brand_dna_id', brandDnaId);

      const res = await query('SELECT markdown_content, title, tagline, mission, audience, value_proposition FROM crawl_results WHERE id = $1', [
        brandDnaId,
      ]);
      if (res.rows.length === 0) return { chunksIndexed: 0 };
      const row = res.rows[0];

      // The synthesized brand summary fields are indexed as their own
      // high-signal chunk (type 'brand_memory') alongside the raw crawled
      // page content (type 'website_page') - a question like "what's your
      // mission?" should retrieve the synthesized answer directly rather
      // than relying on it being findable somewhere in raw markdown.
      const chunks: Array<{ text: string; type: 'website_page' | 'brand_memory'; sourceUrl?: string }> = [];
      const summary = [row.title, row.tagline, row.mission, row.audience, row.value_proposition].filter(Boolean).join('\n');
      if (summary) chunks.push({ text: summary, type: 'brand_memory' });
      for (const text of chunkText(row.markdown_content || '')) chunks.push({ text, type: 'website_page' });

      // Additional same-domain pages crawled beyond the one the user scanned
      // (crawl_pages, populated by dna.service.ts from crawl_agent.py's
      // discover_pages_to_crawl) - without this, the chatbot could only ever
      // answer questions grounded in that one page, not the rest of the site.
      const pagesRes = await query('SELECT url, markdown_content FROM crawl_pages WHERE crawl_result_id = $1', [brandDnaId]);
      for (const page of pagesRes.rows) {
        for (const text of chunkText(page.markdown_content || '')) chunks.push({ text, type: 'website_page', sourceUrl: page.url });
      }

      // One statement, so a failure can't leave the brand with nothing.
      const inserted = await query(
        `WITH removed AS (DELETE FROM knowledge_chunks WHERE brand_dna_id = $1)
         INSERT INTO knowledge_chunks (brand_dna_id, type, text, source_url)
         SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[])
         RETURNING id, text`,
        [brandDnaId, chunks.map((c) => c.type), chunks.map((c) => c.text), chunks.map((c) => c.sourceUrl ?? null)]
      );

      const pending = [...inserted.rows];
      let failed = 0;
      await Promise.all(
        Array.from({ length: EMBED_CONCURRENCY }, async () => {
          for (let chunk = pending.shift(); chunk; chunk = pending.shift()) {
            const vector = await embedText(chunk.text);
            if (vector) await query('UPDATE knowledge_chunks SET embedding = $1 WHERE id = $2', [JSON.stringify(vector), chunk.id]);
            else failed++;
          }
        })
      );
      if (failed) console.warn(`[Knowledge] ${failed}/${chunks.length} chunks of ${brandDnaId} have no vector (keyword search only until re-indexed)`);

      span.setAttribute('knowledge.chunks_indexed', chunks.length);
      span.setStatus({ code: SpanStatusCode.OK });
      return { chunksIndexed: chunks.length };
    } finally {
      span.end();
    }
  });
}

/**
 * Finds the chunks of one brand most relevant to a question. Callers must
 * have checked the user owns the brand (resolveBrandDna). Falls back to
 * Postgres keyword search when the question can't be embedded, or when none
 * of the brand's chunks have vectors yet.
 */
export async function searchKnowledge(brandDnaId: string, question: string, limit: number = 5): Promise<KnowledgeResult[]> {
  return tracer.startActiveSpan('search_knowledge', async (span) => {
    try {
      span.setAttribute('knowledge.brand_dna_id', brandDnaId);
      const vector = await embedText(question);
      if (vector) {
        const res = await query(
          `SELECT type, text, 1 - (embedding <=> $2) AS score FROM knowledge_chunks
           WHERE brand_dna_id = $1 AND embedding IS NOT NULL ORDER BY embedding <=> $2 LIMIT $3`,
          [brandDnaId, JSON.stringify(vector), limit]
        );
        if (res.rows.length > 0) return res.rows;
      }

      // Any matching word counts; letters/digits only, so it's always valid tsquery syntax.
      const words = question.match(/[\p{L}\p{M}\p{N}]+/gu) || [];
      const res = await query(
        `SELECT type, text, ts_rank(to_tsvector('english', text), q) AS score
         FROM knowledge_chunks, to_tsquery('english', $2) q
         WHERE brand_dna_id = $1 AND to_tsvector('english', text) @@ q ORDER BY score DESC LIMIT $3`,
        [brandDnaId, words.join(' | '), limit]
      );
      return res.rows;
    } finally {
      span.end();
    }
  });
}

/** Whether a brand has any searchable content yet - lets the chat UI show "still indexing" (chat.controller.ts). */
export async function hasIndexedContent(brandDnaId: string): Promise<boolean> {
  const res = await query('SELECT 1 FROM knowledge_chunks WHERE brand_dna_id = $1 LIMIT 1', [brandDnaId]);
  return res.rows.length > 0;
}

// Registered once at module load - see queue.service.ts's registerHandler
// docstring for why real BullMQ needs this registered upfront rather than
// passed in per-call.
defaultQueueManager.registerHandler(INDEX_KNOWLEDGE_JOB, async (payload: IndexKnowledgeJobPayload) => {
  return indexBrandKnowledge(payload.brandDnaId);
});

/**
 * Enqueues the background indexing job - called from dna.service.ts after
 * a successful scan. Returns the BullMQ job id so tests (and any future
 * "indexing status" UI) can wait for/check on it via
 * `defaultQueueManager.waitForCompletion(jobId)`.
 */
export async function enqueueKnowledgeIndexing(brandDnaId: string): Promise<string> {
  const job = await defaultQueueManager.add(INDEX_KNOWLEDGE_JOB, { brandDnaId } as IndexKnowledgeJobPayload);
  return job.id;
}
