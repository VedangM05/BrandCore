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

describe('with Cloudflare set up', () => {
  const load = () => import('../src/services/image.service');
  let fetchMock: jest.SpyInstance;
  beforeEach(() => {
    Object.assign(process.env, { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' });
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    fetchMock.mockRestore();
  });
  const cloudflare = (status: number, body: any) => new Response(JSON.stringify(body), { status });

  it('uses Cloudflare and never calls Pollinations', async () => {
    fetchMock.mockResolvedValueOnce(cloudflare(200, { result: { image: Buffer.from('real').toString('base64') } }));
    const image = await (await load()).generateImage({ prompt: 'a team', width: 1080, height: 1920, seed: 7 });
    expect(image).toMatchObject({ provider: 'cloudflare', mimeType: 'image/jpeg' });
    expect(image.buffer.toString()).toBe('real');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/accounts/acc/ai/run/@cf/black-forest-labs/flux-2-klein-4b');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(Object.fromEntries(init.body)).toEqual({ prompt: 'a team', width: '1080', height: '1920', seed: '7' });
  });

  it.each([[429, 2], [500, 3]])('falls back to Pollinations when Cloudflare answers %i', async (status, calls) => {
    fetchMock.mockImplementation(async (url: any) =>
      String(url).includes('cloudflare') ? cloudflare(status, { errors: [{ message: 'no' }] }) : new Response('backup', { status: 200 })
    );
    expect(await (await load()).generateImage({ prompt: 'x' })).toMatchObject({ provider: 'pollinations', model: 'sana' });
    expect(fetchMock).toHaveBeenCalledTimes(calls); // a daily limit isn't retried, a server error is once
  });
});
