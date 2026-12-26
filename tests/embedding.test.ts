import * as http from 'http';
import { AddressInfo } from 'net';
import { chunkText, embedText } from '../src/services/embedding.service';

describe('embedding.service', () => {
  describe('chunkText', () => {
    it('returns an empty array for empty/whitespace-only input', () => {
      expect(chunkText('')).toEqual([]);
      expect(chunkText('   \n\n  ')).toEqual([]);
    });

    it('keeps a short single paragraph as one chunk', () => {
      const chunks = chunkText('This is a short paragraph about a brand.');
      expect(chunks).toHaveLength(1);
      expect(chunks[0]).toBe('This is a short paragraph about a brand.');
    });

    it('groups multiple short paragraphs into one chunk under the size limit', () => {
      const text = 'Paragraph one.\n\nParagraph two.\n\nParagraph three.';
      const chunks = chunkText(text, 1000);
      expect(chunks).toHaveLength(1);
      expect(chunks[0]).toContain('Paragraph one.');
      expect(chunks[0]).toContain('Paragraph three.');
    });

    it('splits once the accumulated size would exceed maxChars', () => {
      const para = 'x'.repeat(500);
      const text = [para, para, para].join('\n\n'); // 1500 chars of content across 3 paragraphs
      const chunks = chunkText(text, 900);
      expect(chunks.length).toBeGreaterThan(1);
      for (const c of chunks) {
        expect(c.length).toBeLessThanOrEqual(900 + 1); // allow the joining newline
      }
    });

    it('hard-splits a single paragraph that alone exceeds maxChars, with overlap', () => {
      const para = 'y'.repeat(2500);
      const chunks = chunkText(para, 1000, 100);
      expect(chunks.length).toBeGreaterThan(1);
      // Consecutive chunks overlap by roughly `overlapChars`.
      const firstTail = chunks[0].slice(-100);
      const secondHead = chunks[1].slice(0, 100);
      expect(firstTail).toBe(secondHead);
    });
  });

  describe('embedText', () => {
    const original = { VECTORIZER_URL: process.env.VECTORIZER_URL, VECTORIZER_TOKEN: process.env.VECTORIZER_TOKEN };
    afterEach(() => {
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });

    it('returns null for blank text or when no vectoriser is configured', async () => {
      expect(await embedText('   ')).toBeNull();
      delete process.env.VECTORIZER_URL;
      expect(await embedText('some text')).toBeNull();
    });

    it('sends the text with the token, and returns null (not throw) when the call fails', async () => {
      const seen: any[] = [];
      let status = 200;
      const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (d) => (body += d));
        req.on('end', () => {
          seen.push({ auth: req.headers.authorization, ...JSON.parse(body) });
          res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' });
          res.end(JSON.stringify({ vector: [0.6, 0.8] }));
        });
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      process.env.VECTORIZER_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      process.env.VECTORIZER_TOKEN = 'test-token';
      try {
        expect(await embedText(' refund policy? ')).toEqual([0.6, 0.8]);
        expect(seen).toEqual([{ auth: 'Bearer test-token', text: 'refund policy?' }]);
        status = 500;
        expect(await embedText('some page')).toBeNull();
      } finally {
        await new Promise((r) => server.close(r));
      }
      expect(await embedText('server is gone')).toBeNull();
    });
  });
});
