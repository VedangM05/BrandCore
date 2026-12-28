import { runImageBrandQaNode } from '../src/services/creative.service';

// The checker used to pass images with an extra hand.
describe('anatomy mistakes in image checks', () => {
  const key = process.env.GEMINI_API_KEY;
  beforeAll(() => { process.env.GEMINI_API_KEY = 'test'; });
  afterAll(() => { if (key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = key; });

  const check = async (answer: object) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }))
    );
    return runImageBrandQaNode(Buffer.from('x'), {});
  };
  const person = { who: 'barista', hands: 2, arms: 2, legs: 0 };

  it('fails an image when it counts a third hand, whatever score it gave', async () => {
    expect(await check({ people: [person, { ...person, hands: 3 }], anatomy: [], score: 92, feedback: 'Nice' }))
      .toEqual({ isApproved: false, score: 50, feedback: 'Anatomy mistake: barista has 3 hands' });
  });

  it('fails an image with a listed mistake, and keeps a lower score', async () => {
    expect(await check({ people: [person], anatomy: ['hand with six fingers'], score: 90 })).toMatchObject({ isApproved: false, score: 50 });
    expect(await check({ people: [person], anatomy: ['hand with six fingers'], score: 20, feedback: 'Bad' })).toMatchObject({ score: 20, feedback: 'Bad' });
  });

  it('passes a sound image, with or without people', async () => {
    expect(await check({ people: [person, person], anatomy: [], score: 90, feedback: 'Good' })).toEqual({ isApproved: true, score: 90, feedback: 'Good' });
    expect(await check({ score: 90 })).toMatchObject({ isApproved: true, score: 90 });
  });
});
