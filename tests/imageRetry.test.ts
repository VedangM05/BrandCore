import { generateBrandQaApprovedImage } from '../src/services/photoshoot.service';
import { generateImage } from '../src/services/image.service';
import { runImageBrandQaNode } from '../src/services/creative.service';

jest.mock('../src/services/image.service', () => ({ generateImage: jest.fn() }));
jest.mock('../src/services/creative.service', () => ({ runImageBrandQaNode: jest.fn() }));
const generate = generateImage as jest.Mock;
const qa = runImageBrandQaNode as jest.Mock;

// A hiring image that scored 20/100 used to be saved with no second try.
describe('second attempt for images that fail Brand QA', () => {
  const run = (maxAttempts?: number) => generateBrandQaApprovedImage('p', 10, 10, {}, 1, undefined, maxAttempts);
  const scores = (...list: number[]) => list.forEach((score) => qa.mockResolvedValueOnce({ score, isApproved: score >= 65, feedback: '' }));

  beforeEach(() => {
    jest.resetAllMocks();
    generate.mockImplementation(async ({ seed }) => ({ buffer: Buffer.from(String(seed)), mimeType: 'image/jpeg' }));
  });

  it('makes one image when the first passes', async () => {
    scores(90);
    expect(await run()).toMatchObject({ qa: { score: 90 }, attempts: 1 });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it.each([[20, 80, 80], [20, 40, 40], [50, 20, 50]])('tries again after %i, then keeps the better of it and %i', async (first, second, kept) => {
    scores(first, second);
    expect(await run()).toMatchObject({ qa: { score: kept }, attempts: 2 });
    expect(generate.mock.calls[1][0].seed).not.toBe(generate.mock.calls[0][0].seed); // same seed = same image
  });

  it('keeps the first image if the second attempt breaks', async () => {
    scores(20);
    generate.mockImplementationOnce(async () => ({ buffer: Buffer.from('1'), mimeType: 'image/jpeg' })).mockRejectedValueOnce(new Error('down'));
    expect(await run()).toMatchObject({ qa: { score: 20 }, attempts: 2 });
  });

  it('does not retry when told not to, and fails when there is no image at all', async () => {
    scores(20);
    expect(await run(1)).toMatchObject({ attempts: 1 });
    generate.mockRejectedValue(new Error('down'));
    await expect(run()).rejects.toThrow('down');
  });
});
