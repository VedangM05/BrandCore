import * as http from 'http';
import { AddressInfo } from 'net';
import { initializeDatabase, cleanDatabase, closeDatabase, query } from '../src/db';
import { createGenerationJob } from '../src/services/generationJob.service';
import { handler } from '../src/worker';

describe('starting the image worker', () => {
  let userId: string;
  const statuses = async () => (await query('SELECT status FROM generation_jobs ORDER BY created_at')).rows.map((r) => r.status);

  beforeAll(async () => {
    await initializeDatabase();
    await cleanDatabase();
    userId = (await query('SELECT id FROM users LIMIT 1')).rows[0].id;
  });
  afterAll(async () => {
    delete process.env.IMAGE_WORKER_URL;
    delete process.env.IMAGE_WORKER_TOKEN;
    await closeDatabase();
  });

  it('calls the worker with the token, and fails the job when it cannot be reached', async () => {
    let auth: string | undefined;
    let status = 202;
    const server = http.createServer((req, res) => {
      auth = req.headers.authorization;
      res.writeHead(status, { Connection: 'close' }).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    process.env.IMAGE_WORKER_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.IMAGE_WORKER_TOKEN = 'secret';
    try {
      await createGenerationJob(userId, 'photoshoot_image', {});
      expect(auth).toBe('Bearer secret');
      status = 500;
      await expect(createGenerationJob(userId, 'photoshoot_image', {})).rejects.toThrow('temporarily unavailable');
    } finally {
      await new Promise((r) => server.close(r));
    }
    expect(await statuses()).toEqual(['pending', 'failed']);
  });

  it('rejects outside calls without the token, including when none is configured', async () => {
    const context = { getRemainingTimeInMillis: () => 900_000 };
    const call = (authorization?: string) => handler({ requestContext: {}, headers: { authorization } }, context);
    process.env.IMAGE_WORKER_TOKEN = 'secret';
    expect(await call('Bearer wrong')).toEqual({ statusCode: 401 });
    delete process.env.IMAGE_WORKER_TOKEN;
    expect(await call('Bearer undefined')).toEqual({ statusCode: 401 });
    expect(await statuses()).toEqual(['pending', 'failed']); // no job was started
  });
});
