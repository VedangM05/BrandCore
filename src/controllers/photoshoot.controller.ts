import { Request, Response, NextFunction } from 'express';
import { createGenerationJob } from '../services/generationJob.service';

// These three routes used to run generatePhotoshootImage/generateCampaignPost/
// generateCarousel synchronously and return the finished result - real image
// generation plus Gemini vision Brand QA can take 60-300+s end to end,
// confirmed live as a 504 Gateway Timeout on Vercel (whose serverless
// functions have a hard duration ceiling this app has no control over). Each
// handler now just enqueues a generation_jobs row and returns its id
// immediately; src/worker.ts (a separate long-running process, not subject
// to that ceiling) does the actual work and the frontend polls
// GET /api/jobs/:id for the result - see generationJob.service.ts.

export async function handleGenerateImage(req: Request, res: Response, next: NextFunction) {
  const { brandDnaId, scenePrompt, style, aspect } = req.body;

  if (!brandDnaId || !scenePrompt) {
    return res.status(400).json({ error: 'Missing brandDnaId or scenePrompt parameter' });
  }
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const job = await createGenerationJob(req.user.userId, 'photoshoot_image', {
      brandDnaId,
      scenePrompt,
      style: style || 'Studio',
      aspect,
    });
    return res.status(202).json({ success: true, jobId: job.id, status: job.status });
  } catch (error: any) {
    next(error);
  }
}

export async function handleGeneratePost(req: Request, res: Response, next: NextFunction) {
  const { brandDnaId, prompt, channel, aspect } = req.body;

  if (!brandDnaId || !prompt) {
    return res.status(400).json({ error: 'Missing brandDnaId or prompt parameter' });
  }
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const job = await createGenerationJob(req.user.userId, 'photoshoot_post', {
      brandDnaId,
      prompt,
      channel,
      aspect,
    });
    return res.status(202).json({ success: true, jobId: job.id, status: job.status });
  } catch (error: any) {
    next(error);
  }
}

export async function handleGenerateCarousel(req: Request, res: Response, next: NextFunction) {
  const { brandDnaId, prompt, slideCount, aspect } = req.body;

  if (!brandDnaId || !prompt) {
    return res.status(400).json({ error: 'Missing brandDnaId or prompt parameter' });
  }
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const job = await createGenerationJob(req.user.userId, 'photoshoot_carousel', {
      brandDnaId,
      prompt,
      slideCount: slideCount ? parseInt(slideCount, 10) : undefined,
      aspect,
    });
    return res.status(202).json({ success: true, jobId: job.id, status: job.status });
  } catch (error: any) {
    next(error);
  }
}
