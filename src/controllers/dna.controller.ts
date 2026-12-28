import { Request, Response } from 'express';
import { runDnaScan, updateBrandDna, getBrandDnaById } from '../services/dna.service';

export async function handleDnaScan(req: Request, res: Response): Promise<void> {
  try {
    const { url } = req.body;

    // requireAuth guarantees req.user on this route; the check is defensive only.
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const result = await runDnaScan(url, req.user.userId);
    res.status(200).json(result);
  } catch (error: any) {
    console.error('[DNA] Scan failed:', error.message);
    res.status(error.status || 500).json({ error: error.message || 'Internal server error during website crawl/parse' });
  }
}

export async function handleGetBrandDna(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const brandDna = await getBrandDnaById(id, req.user.userId);
    if (!brandDna) {
      // Same response whether the id doesn't exist or belongs to another
      // user, matching handleUpdateBrandDna below.
      res.status(404).json({ error: `Brand DNA not found with ID: ${id}` });
      return;
    }
    res.status(200).json(brandDna);
  } catch (error: any) {
    console.error('[DNA] Fetch failed:', error.message);
    res.status(500).json({ error: error.message || 'Internal server error fetching brand DNA' });
  }
}

export async function handleUpdateBrandDna(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { title, tagline, tone, colors, font_pairings } = req.body;

  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const updated = await updateBrandDna(id, { title, tagline, tone, colors, font_pairings }, req.user.userId);
    if (!updated) {
      // Same response whether the id doesn't exist or belongs to another
      // user - distinguishing the two would confirm to a non-owner that the
      // id exists.
      res.status(404).json({ error: `Brand DNA not found with ID: ${id}` });
      return;
    }
    res.status(200).json({ success: true, brandDna: updated });
  } catch (error: any) {
    console.error('[DNA] Update failed:', error.message);
    res.status(500).json({ error: error.message || 'Internal server error updating brand DNA' });
  }
}
