import { generateImage } from '../src/services/image.service';

describe('generateImage', () => {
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

  it('makes the image with Cloudflare', async () => {
    fetchMock.mockResolvedValueOnce(cloudflare(200, { result: { image: Buffer.from('real').toString('base64') } }));
    const image = await generateImage({ prompt: 'a team', width: 1080, height: 1920, seed: 7 });
    expect(image).toMatchObject({ provider: 'cloudflare', mimeType: 'image/jpeg' });
    expect(image.buffer.toString()).toBe('real');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/accounts/acc/ai/run/@cf/black-forest-labs/flux-2-klein-4b');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(Object.fromEntries(init.body)).toEqual({ prompt: 'a team', width: '1080', height: '1920', seed: '7' });
  });

  it('tries another seed when the content filter blocks a picture', async () => {
    fetchMock
      .mockResolvedValueOnce(cloudflare(400, { errors: [{ message: 'Your output has been flagged' }] }))
      .mockResolvedValueOnce(cloudflare(200, { result: { image: 'cmVhbA==' } }));
    await generateImage({ prompt: 'x', seed: 7 });
    expect(fetchMock.mock.calls.map(([, init]) => init.body.get('seed'))).toEqual(['7', '8']);
  });

  it.each([
    ['the daily limit', 429, 3036, 1, 'free image limit'],
    ['a rejected key', 401, 10000, 1, 'not set up correctly'],
    ['a server error', 500, 1, 3, 'could not be generated'],
  ])('fails with a clear message on %s', async (_name, status, code, calls, message) => {
    fetchMock.mockImplementation(async () => cloudflare(status, { errors: [{ code, message: 'no' }] }));
    await expect(generateImage({ prompt: 'x' })).rejects.toThrow(message);
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });
});
