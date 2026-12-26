import * as http from 'http';
import { AddressInfo } from 'net';

it('waits as long as the image provider asks when its free limit is hit', async () => {
  let calls = 0;
  const server = http.createServer((_req, res) => {
    calls++;
    if (calls === 1) res.writeHead(402, { 'Retry-After': '3', Connection: 'close' }).end('{}');
    else res.writeHead(200, { 'Content-Type': 'image/jpeg', Connection: 'close' }).end('image');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.POLLINATIONS_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const { generateImage } = await import('../src/services/image.service'); // reads the URL when loaded
    const start = Date.now();
    expect((await generateImage({ prompt: 'x' })).buffer.toString()).toBe('image');
    expect(calls).toBe(2);
    expect(Date.now() - start).toBeGreaterThanOrEqual(3000);
  } finally {
    delete process.env.POLLINATIONS_BASE_URL;
    await new Promise((r) => server.close(r));
  }
}, 15000);
