import { Request, Response } from 'express';
import { runCoordinatorAgent } from '../services/coordinator.service';

export async function handleRunCoordinator(req: Request, res: Response): Promise<void> {
  const { url, prompt, channel, generationType, scenePrompt, style, aspect, slideCount } = req.body;

  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const result = await runCoordinatorAgent({
      url,
      userId: req.user.userId,
      prompt,
      channel,
      generationType,
      scenePrompt,
      style,
      aspect,
      slideCount,
    });
    res.status(200).json(result);
  } catch (error: any) {
    console.error('[Coordinator] Run failed:', error.message);
    res.status(error.status || 500).json({ error: error.message || 'Internal server error running the coordinator agent' });
  }
}
