import { Request, Response, NextFunction } from 'express';
import { getGenerationJob } from '../services/generationJob.service';

/**
 * Polling endpoint for async generation jobs (see photoshoot.controller.ts /
 * generationJob.service.ts). Returns the same {status, result/error} shape
 * regardless of whether the job is still pending/processing or already
 * finished - callers just keep polling until status is 'completed' or
 * 'failed'.
 */
export async function handleGetJob(req: Request, res: Response, next: NextFunction) {
  const { id } = req.params;
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const job = await getGenerationJob(id, req.user.userId);
    if (!job) {
      // Same "doesn't exist or isn't yours" 404 as every other owned-resource
      // lookup in this app (asset.service.ts, dna.controller.ts).
      return res.status(404).json({ error: `Job not found with ID: ${id}` });
    }
    return res.status(200).json({
      success: true,
      jobId: job.id,
      status: job.status,
      result: job.result,
      error: job.error,
    });
  } catch (error: any) {
    next(error);
  }
}
