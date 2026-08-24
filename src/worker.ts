// Long-running generation worker - deployed separately from the main app
// (Railway, same pattern as crawler/), specifically because it isn't
// subject to Vercel serverless's function duration ceiling the way the main
// API is. Polls generation_jobs (generationJob.service.ts) for pending rows
// enqueued by photoshoot.controller.ts and runs the actual (potentially
// 60-300+s) image generation + Brand QA pipeline that used to run inline in
// the HTTP request and 504 on Vercel.
import * as dotenv from 'dotenv';
dotenv.config();

import { initializeDatabase } from './db';
import {
  claimNextPendingJob,
  completeGenerationJob,
  failGenerationJob,
  GenerationJob,
} from './services/generationJob.service';
import { generatePhotoshootImage, generateCampaignPost, generateCarousel } from './services/photoshoot.service';

const POLL_INTERVAL_MS = 3000;

// Exported so tests can simulate one worker cycle (claim -> runJob ->
// complete/fail) inline against the real app + real generation pipeline,
// without needing an actual second process running - see photoshoot.test.ts.
export async function runJob(job: GenerationJob): Promise<Record<string, any>> {
  const { userId } = job;
  switch (job.type) {
    case 'photoshoot_image': {
      const { brandDnaId, scenePrompt, style, aspect } = job.payload;
      const result = await generatePhotoshootImage(brandDnaId, scenePrompt, style, aspect, userId);
      return { asset: result.asset, prompt: result.prompt, brandDnaId: result.brandDnaId };
    }
    case 'photoshoot_post': {
      const { brandDnaId, prompt, channel, aspect } = job.payload;
      return await generateCampaignPost(brandDnaId, prompt, channel, aspect, userId);
    }
    case 'photoshoot_carousel': {
      const { brandDnaId, prompt, slideCount, aspect } = job.payload;
      return await generateCarousel(brandDnaId, prompt, slideCount, aspect, userId);
    }
    default:
      throw new Error(`Unknown generation job type: ${job.type}`);
  }
}

async function processOneJob(job: GenerationJob): Promise<void> {
  console.log(`[Worker] Processing job ${job.id} (${job.type})`);
  try {
    const result = await runJob(job);
    await completeGenerationJob(job.id, result);
    console.log(`[Worker] Completed job ${job.id}`);
  } catch (err: any) {
    console.error(`[Worker] Job ${job.id} failed:`, err.message);
    await failGenerationJob(job.id, err.message || 'Generation failed');
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loop(): Promise<void> {
  for (;;) {
    let job: GenerationJob | null = null;
    try {
      job = await claimNextPendingJob();
    } catch (err: any) {
      console.error('[Worker] Failed to claim next job:', err.message);
    }

    if (job) {
      await processOneJob(job);
    } else {
      await sleep(POLL_INTERVAL_MS);
    }
  }
}

async function start(): Promise<void> {
  await initializeDatabase();
  console.log('[Worker] Started, polling generation_jobs every', POLL_INTERVAL_MS, 'ms');
  await loop();
}

// Guarded so importing runJob from tests (photoshoot.test.ts) doesn't also
// kick off the real polling loop as an import side effect - only runs when
// this file is actually executed directly (`tsx src/worker.ts`, what
// worker/Dockerfile's CMD does).
if (require.main === module) {
  start().catch((err) => {
    console.error('[Worker] Fatal startup error:', err);
    process.exit(1);
  });
}
