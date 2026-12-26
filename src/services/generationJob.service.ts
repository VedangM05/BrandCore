import { query } from '../db';

// ponytail: plain Postgres-polling job queue, not BullMQ/Redis - this app
// already has a real, always-on datastore (Supabase Postgres) that both the
// Vercel API and the image worker (src/worker.ts) can reach, so it's a
// smaller diff than standing up Redis just for this. No priority, no
// backoff, no delayed retry - a failed job is just surfaced as failed and
// the user regenerates. Fine at this app's current single-user-testing
// scale; move to BullMQ+Redis (queue.service.ts already has a real
// implementation) if job volume/throughput ever makes polling latency or
// missing-retry-sophistication a real problem.
export type GenerationJobType = 'photoshoot_image' | 'photoshoot_post' | 'photoshoot_carousel';
export type GenerationJobStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface GenerationJob {
  id: string;
  userId: string;
  type: GenerationJobType;
  status: GenerationJobStatus;
  payload: Record<string, any>;
  result: Record<string, any> | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function mapRow(row: any): GenerationJob {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    status: row.status,
    payload: row.payload,
    result: row.result,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createGenerationJob(
  userId: string,
  type: GenerationJobType,
  payload: Record<string, any>
): Promise<GenerationJob> {
  const res = await query(
    `INSERT INTO generation_jobs (user_id, type, payload) VALUES ($1, $2, $3)
     RETURNING id, user_id, type, status, payload, result, error, created_at, updated_at`,
    [userId, type, JSON.stringify(payload)]
  );
  const job = mapRow(res.rows[0]);
  await startWorker(job.id);
  return job;
}

/**
 * Tells the image worker on AWS there's a job. Without IMAGE_WORKER_URL
 * (local dev) the polling worker finds it instead. If the worker can't be
 * reached, the job is failed right away rather than left pending forever.
 */
async function startWorker(jobId: string): Promise<void> {
  const url = process.env.IMAGE_WORKER_URL;
  if (!url) return;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.IMAGE_WORKER_TOKEN || ''}` },
      signal: AbortSignal.timeout(30000), // leaves room for a Lambda cold start
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err: any) {
    console.error('[Jobs] Could not start the image worker:', err.message);
    await failGenerationJob(jobId, 'Image generation is temporarily unavailable. Please try again.');
    throw new Error('Image generation is temporarily unavailable. Please try again.');
  }
}

/**
 * Ownership-scoped fetch for the polling endpoint (GET /api/jobs/:id) -
 * same "nonexistent and not-yours both just 404" pattern used everywhere
 * else in this codebase (asset.service.ts, dna.service.ts).
 */
export async function getGenerationJob(id: string, userId: string): Promise<GenerationJob | null> {
  const res = await query(
    `SELECT id, user_id, type, status, payload, result, error, created_at, updated_at
     FROM generation_jobs WHERE id = $1 AND user_id = $2`,
    [id, userId]
  );
  return res.rows.length > 0 ? mapRow(res.rows[0]) : null;
}

/**
 * Atomically claims one pending job for the worker to process - the
 * UPDATE ... WHERE status = 'pending' ... RETURNING pattern means two
 * worker instances (if this ever scales beyond one) can't both claim the
 * same row, without needing a separate lock table.
 */
export async function claimNextPendingJob(): Promise<GenerationJob | null> {
  const res = await query(
    `UPDATE generation_jobs SET status = 'processing', updated_at = NOW()
     WHERE id = (
       SELECT id FROM generation_jobs WHERE status = 'pending' ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     RETURNING id, user_id, type, status, payload, result, error, created_at, updated_at`
  );
  return res.rows.length > 0 ? mapRow(res.rows[0]) : null;
}

export async function completeGenerationJob(id: string, result: Record<string, any>): Promise<void> {
  await query(
    `UPDATE generation_jobs SET status = 'completed', result = $2, updated_at = NOW() WHERE id = $1`,
    [id, JSON.stringify(result)]
  );
}

export async function failGenerationJob(id: string, errorMessage: string): Promise<void> {
  await query(
    `UPDATE generation_jobs SET status = 'failed', error = $2, updated_at = NOW() WHERE id = $1`,
    [id, errorMessage]
  );
}
