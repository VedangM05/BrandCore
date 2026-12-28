import { checkUrlSafeToFetch } from './ssrf.service';
import { trace, SpanStatusCode, Span } from '@opentelemetry/api';
import { query } from '../db';
import { spawn } from 'child_process';
import * as path from 'path';
import { synthesizeBrandDna } from './intelligence.service';
import { upsertProject } from './project.service';
import { domainCrawlLimiter } from './domainRateLimiter.service';
import { enqueueKnowledgeIndexing } from './knowledgeBase.service';

const tracer = trace.getTracer('brandcore-dna-service');

// Runs the Python crawl agent locally via subprocess - only works where
// .venv/bin/python actually exists (Docker/local dev, see Dockerfile).
// Vercel's Node serverless functions have no Python runtime, so production
// there instead calls a separately-hosted copy of this same script over
// HTTP (see runRemoteCrawl below) - set CRAWLER_SERVICE_URL to switch.
async function runLocalPythonCrawl(url: string): Promise<any> {
  const pythonPath = path.join(process.cwd(), '.venv/bin/python');
  const scriptPath = path.join(process.cwd(), 'src/services/crawl_agent.py');

  const stdout = await new Promise<string>((resolve, reject) => {
    const pyProcess = spawn(pythonPath, [scriptPath, url]);
    let stdout = '';
    let stderr = '';

    pyProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    pyProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    pyProcess.on('close', (code) => {
      if (stderr) {
        console.log(`[Python stderr]\n${stderr}`);
      }
      if (code !== 0) {
        reject(new Error(`Python process exited with code ${code}. Stderr: ${stderr || 'No stderr output'}`));
      } else {
        resolve(stdout);
      }
    });

    pyProcess.on('error', (err) => {
      reject(err);
    });
  });

  // Locate output JSON payload (scan from bottom up to locate crawler result)
  const lines = stdout.trim().split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        const candidate = JSON.parse(line);
        if (candidate && typeof candidate.success !== 'undefined') {
          return candidate;
        }
      } catch {
        // Ignore non-JSON or partial log lines
      }
    }
  }
  throw new Error('No valid JSON output received from python crawler');
}

// Calls a standalone instance of the same crawl agent (see crawler/server.py)
// running wherever Python/Playwright can actually execute - a separate
// Railway/Render/Fly service, not this Node app. CRAWLER_SERVICE_TOKEN
// authenticates the request so this endpoint can't be used by randoms on
// the internet to make the crawler fetch arbitrary URLs at your expense.
async function runRemoteCrawl(url: string): Promise<any> {
  const baseUrl = process.env.CRAWLER_SERVICE_URL!.replace(/\/$/, '');
  const response = await fetch(`${baseUrl}/crawl`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.CRAWLER_SERVICE_TOKEN
        ? { Authorization: `Bearer ${process.env.CRAWLER_SERVICE_TOKEN}` }
        : {}),
    },
    body: JSON.stringify({ url }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error || `Crawler service returned ${response.status}`);
  }
  return body;
}

async function traceSpan<T>(name: string, fn: (span: Span) => Promise<T>): Promise<T> {
  return tracer.startActiveSpan(name, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error: any) {
      span.recordException(error);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error.message || 'An error occurred during service execution',
      });
      throw error;
    } finally {
      span.end();
    }
  });
}

export interface DnaScanResult {
  success: boolean;
  id: string;
  url: string;
  title: string;
  meta_description: string;
  markdown: string;
  links: string[];
  logo_url: string;
  site_images: { url: string; alt: string }[];
  colors: string[];
  font_pairings: string;
  tone: string;
  dom_hierarchy: any;
  tagline: string;
  mission: string;
  audience: string;
  value_proposition: string;
}

export async function runDnaScan(url: string, userId: string): Promise<DnaScanResult> {
  return traceSpan('runDnaScan', async (span) => {
    span.setAttribute('dna.url', url);

    // SECURITY: the SSRF guard lives here so every way of starting a scan gets
    // it. It used to be in the /api/dna/scan controller only, which left
    // /api/coordinator/run able to scan internal addresses.
    const check = await checkUrlSafeToFetch(url);
    if (!check.safe) {
      throw Object.assign(new Error(check.reason || 'This URL cannot be scanned'), { status: 400 });
    }
    const domain = new URL(url).hostname;
    span.setAttribute('dna.domain', domain);

    const jobRes = await query(
      "INSERT INTO crawl_jobs (domain, status, user_id) VALUES ($1, 'pending', $2) RETURNING id",
      [domain, userId]
    );
    const jobId = jobRes.rows[0].id;
    span.setAttribute('dna.job_id', jobId);

    try {
      await query("UPDATE crawl_jobs SET status = 'processing', updated_at = NOW() WHERE id = $1", [jobId]);

      // Per-domain concurrency cap (spec Fix #6) - queues rather than
      // rejects if this domain already has the max in-flight crawls, so
      // e.g. two users scanning the same site around the same time don't
      // hammer it with simultaneous requests. See domainRateLimiter.service.ts.
      const releaseCrawlSlot = await domainCrawlLimiter.acquire(domain);
      let parsed: any;
      try {
        parsed = process.env.CRAWLER_SERVICE_URL
          ? await runRemoteCrawl(url)
          : await runLocalPythonCrawl(url);
      } finally {
        releaseCrawlSlot();
      }

      if (!parsed.success) {
        throw new Error(parsed.error || 'Python crawler execution failed');
      }

      // Synthesize Brand DNA properties using single-call intelligence pipeline
      const synthesized = await synthesizeBrandDna(parsed);

      const upsertRes = await query(
        `INSERT INTO crawl_results
        (job_id, domain, url, title, meta_description, markdown_content, logo_url, site_images, colors, font_pairings, tone, dom_hierarchy, tagline, mission, audience, value_proposition, user_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        ON CONFLICT (user_id, url) DO UPDATE SET
          job_id = EXCLUDED.job_id,
          domain = EXCLUDED.domain,
          title = EXCLUDED.title,
          meta_description = EXCLUDED.meta_description,
          markdown_content = EXCLUDED.markdown_content,
          logo_url = EXCLUDED.logo_url,
          site_images = EXCLUDED.site_images,
          colors = EXCLUDED.colors,
          font_pairings = EXCLUDED.font_pairings,
          tone = EXCLUDED.tone,
          dom_hierarchy = EXCLUDED.dom_hierarchy,
          tagline = EXCLUDED.tagline,
          mission = EXCLUDED.mission,
          audience = EXCLUDED.audience,
          value_proposition = EXCLUDED.value_proposition
        RETURNING id`,
        [
          jobId,
          domain,
          url,
          parsed.title,
          parsed.meta_description,
          parsed.markdown,
          parsed.logo_url,
          JSON.stringify(parsed.site_images || []),
          synthesized.colors,
          synthesized.fontPairing,
          synthesized.tone,
          JSON.stringify(parsed.dom_hierarchy),
          synthesized.tagline,
          synthesized.mission,
          synthesized.audience,
          synthesized.valueProposition,
          userId
        ]
      );
      const brandDnaId = upsertRes.rows[0].id;

      // Additional same-domain pages beyond the one the user scanned (see
      // crawl_agent.py's discover_pages_to_crawl) - grounds the website
      // Q&A chatbot in the whole site, not just this one page. Replace
      // (not append) on every rescan, same "stale content shouldn't
      // linger" pattern knowledge_chunks re-indexing already uses.
      // Non-fatal: the primary Brand DNA row above is already committed,
      // so a failure here shouldn't fail a scan the user is waiting on.
      const additionalPages: { url: string; markdown: string }[] = parsed.additional_pages || [];
      try {
        await query('DELETE FROM crawl_pages WHERE crawl_result_id = $1', [brandDnaId]);
        for (const page of additionalPages) {
          await query(
            'INSERT INTO crawl_pages (crawl_result_id, url, markdown_content) VALUES ($1, $2, $3)',
            [brandDnaId, page.url, page.markdown]
          );
        }
      } catch (pagesErr: any) {
        console.error('[DNA] Additional page persistence failed (non-fatal):', pagesErr.message);
      }

      await query(
        "UPDATE crawl_jobs SET status = 'completed', pages_crawled = $2, updated_at = NOW() WHERE id = $1",
        [jobId, 1 + additionalPages.length]
      );

      // Sync the server-side project record so it survives across
      // browsers/devices instead of living only in frontend localStorage
      // (see project.service.ts). Deliberately non-fatal: the crawl_results
      // row above is the actual Brand DNA and is already committed, so a
      // failure here shouldn't fail a scan the user is waiting on.
      try {
        await upsertProject(userId, {
          url,
          domain,
          name: parsed.title || domain,
          brandDnaId,
        });
      } catch (projectErr: any) {
        console.error('[DNA] Project sync failed (non-fatal):', projectErr.message);
      }

      // Enqueue Knowledge Base indexing (spec Phase B) as a background job -
      // chunking + embedding a whole site is many vectoriser
      // calls (see embedding.service.ts) and shouldn't block the scan
      // response. Non-fatal for the same reason as the project sync above.
      try {
        await enqueueKnowledgeIndexing(brandDnaId);
      } catch (indexErr: any) {
        console.error('[DNA] Knowledge Base indexing enqueue failed (non-fatal):', indexErr.message);
      }

      return {
        success: true,
        id: brandDnaId,
        url: url,
        title: parsed.title,
        meta_description: parsed.meta_description,
        markdown: parsed.markdown,
        links: parsed.links,
        logo_url: parsed.logo_url,
        site_images: parsed.site_images || [],
        colors: synthesized.colors,
        font_pairings: synthesized.fontPairing,
        tone: synthesized.tone,
        dom_hierarchy: parsed.dom_hierarchy,
        tagline: synthesized.tagline,
        mission: synthesized.mission,
        audience: synthesized.audience,
        value_proposition: synthesized.valueProposition
      };
    } catch (err: any) {
      await query(
        "UPDATE crawl_jobs SET status = 'failed', error_reason = $1, updated_at = NOW() WHERE id = $2",
        [err.message || 'Unknown crawl error', jobId]
      );
      throw err;
    }
  });
}

export interface BrandDnaUpdate {
  title?: string;
  tagline?: string;
  tone?: string;
  colors?: string[];
  font_pairings?: string;
}

export interface BrandDnaRecord {
  id: string;
  title: string;
  tagline: string | null;
  tone: string | null;
  colors: string[];
  font_pairings: string | null;
}

/**
 * Fetches a previously-scanned brand's full DNA record, same shape as
 * runDnaScan's own response - added because there was previously no way to
 * re-fetch this after a scan; the frontend only ever had it in memory from
 * the scan response itself, so a page refresh (or opening a brand from the
 * project list without having just scanned it) showed an empty DNA view and
 * no chat panel, even though the data was sitting in crawl_results the
 * whole time. Ownership-scoped like updateBrandDna: a nonexistent id and
 * another user's id both just return null (controller 404s either way).
 */
export async function getBrandDnaById(id: string, userId: string): Promise<DnaScanResult | null> {
  const res = await query(
    `SELECT id, url, title, meta_description, markdown_content AS markdown, logo_url, site_images,
            colors, font_pairings, tone, dom_hierarchy, tagline, mission, audience, value_proposition
     FROM crawl_results WHERE id = $1 AND user_id = $2`,
    [id, userId]
  );
  if (res.rows.length === 0) return null;
  // links isn't persisted (crawl_results has no such column - it was only
  // ever used transiently during the scan itself), so it's always empty on
  // a re-fetch; nothing downstream (BusinessDnaView) reads it.
  return { success: true, links: [], ...res.rows[0] };
}

/**
 * Applies user corrections on top of the auto-extracted Business DNA
 * (colors/font/tone/name/tagline only - the deeper synthesized fields like
 * mission/audience/value_proposition aren't surfaced in the DNA editor UI,
 * so they're left untouched here). Reviewers of comparable tools (e.g.
 * Pomelli) consistently note the auto-extraction gets most brands ~80%
 * right and the tool is only trustworthy once a human can correct the rest -
 * this is that correction path. Every downstream generation call resolves
 * brand identity through this same row (see brandDna.service.ts), so an edit
 * here immediately changes what gets generated next, no re-scan required.
 *
 * `userId` is enforced as an ownership check, not just a filter: every query
 * below includes `AND user_id = $userId`, so a row belonging to another user
 * (or with no recorded owner) returns null exactly like a nonexistent id
 * would - the controller responds 404 either way, rather than a 403 that
 * would confirm the id exists for a non-owner.
 */
export async function updateBrandDna(id: string, updates: BrandDnaUpdate, userId: string): Promise<BrandDnaRecord | null> {
  return traceSpan('updateBrandDna', async (span) => {
    span.setAttribute('dna.id', id);

    const setClauses: string[] = [];
    const params: any[] = [];

    if (updates.title !== undefined) {
      params.push(updates.title);
      setClauses.push(`title = $${params.length}`);
    }
    if (updates.tagline !== undefined) {
      params.push(updates.tagline);
      setClauses.push(`tagline = $${params.length}`);
    }
    if (updates.tone !== undefined) {
      params.push(updates.tone);
      setClauses.push(`tone = $${params.length}`);
    }
    if (updates.colors !== undefined) {
      params.push(updates.colors);
      setClauses.push(`colors = $${params.length}`);
    }
    if (updates.font_pairings !== undefined) {
      params.push(updates.font_pairings);
      setClauses.push(`font_pairings = $${params.length}`);
    }

    if (setClauses.length === 0) {
      const existing = await query(
        'SELECT id, title, tagline, tone, colors, font_pairings FROM crawl_results WHERE id = $1 AND user_id = $2',
        [id, userId]
      );
      return existing.rows[0] || null;
    }

    params.push(id, userId);
    const res = await query(
      `UPDATE crawl_results SET ${setClauses.join(', ')} WHERE id = $${params.length - 1} AND user_id = $${params.length}
       RETURNING id, title, tagline, tone, colors, font_pairings`,
      params
    );

    return res.rows[0] || null;
  });
}
