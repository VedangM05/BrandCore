import { Request, Response } from 'express';
import { askBrandQuestion, getChatHistory, ChatMessage } from '../services/chat.service';
import { resolveBrandDna } from '../services/brandDna.service';
import { hasIndexedContent } from '../services/knowledgeBase.service';

const MAX_HISTORY_MESSAGES = 20;

export async function handleAskBrandQuestion(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { question, history } = req.body;

  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const safeHistory: ChatMessage[] = (history || []).slice(-MAX_HISTORY_MESSAGES);

  try {
    const result = await askBrandQuestion(id, req.user.userId, question.trim(), safeHistory);
    res.status(200).json(result);
  } catch (error: any) {
    console.error('[Chat] Failed to answer brand question:', error.message);
    res.status(500).json({ error: error.message || 'Internal server error answering question' });
  }
}

/** Loads prior conversation turns so the chat panel survives a page refresh - see chat.service.ts's getChatHistory. */
export async function handleGetChatHistory(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
  const offset = req.query.offset !== undefined ? Number(req.query.offset) : undefined;

  try {
    const page = await getChatHistory(id, req.user.userId, { limit, offset });
    res.status(200).json({ history: page.messages, total: page.total, limit: page.limit, offset: page.offset });
  } catch (error: any) {
    console.error('[Chat] Failed to load chat history:', error.message);
    res.status(500).json({ error: error.message || 'Internal server error loading chat history' });
  }
}

/**
 * Reports whether the Knowledge Base indexing job (enqueued right after a
 * scan - see knowledgeBase.service.ts) has produced anything queryable yet,
 * so the chat UI can show "still indexing" instead of only finding out via
 * an ungrounded answer to the user's first question.
 */
export async function handleKnowledgeStatus(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const { validDnaId } = await resolveBrandDna(id, req.user.userId);
    if (!validDnaId) {
      res.status(404).json({ error: `Brand DNA not found with ID: ${id}` });
      return;
    }
    const ready = await hasIndexedContent(validDnaId);
    res.status(200).json({ ready });
  } catch (error: any) {
    console.error('[Chat] Failed to check knowledge status:', error.message);
    res.status(500).json({ error: error.message || 'Internal server error checking knowledge status' });
  }
}
