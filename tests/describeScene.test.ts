import { describeScene } from '../src/services/creative.service';
import { callGroqJSON } from '../src/services/groq.service';
import { searchKnowledge } from '../src/services/knowledgeBase.service';

jest.mock('../src/services/groq.service', () => ({ GROQ_TEXT_MODELS: ['m'], callGroqJSON: jest.fn() }));
jest.mock('../src/services/knowledgeBase.service', () => ({ searchKnowledge: jest.fn() }));
const groq = callGroqJSON as jest.Mock;
const search = searchKnowledge as jest.Mock;

// Images used to be generated from little more than the brand's page title,
// so a hiring campaign for a data company came out as an empty display case.
describe('describeScene', () => {
  const brand = { id: 'b1', title: 'Acme Data', value_proposition: 'Live company data for recruiters', colors: ['#0099ff'], tone: 'Modern' };

  it("gives the art director the company profile and its website's relevant passages", async () => {
    search.mockResolvedValue([{ type: 'website_page', text: 'Track headcount by team', score: 0.8 }]);
    groq.mockImplementation(async (_prompt, options) => options.validate({ scene: ' Recruiters at a desk. ' }));

    expect(await describeScene('hiring posters', brand, 'studio light')).toBe('Recruiters at a desk.');
    expect(search).toHaveBeenCalledWith('b1', 'hiring posters', 4);
    const prompt = groq.mock.calls[0][0];
    for (const part of ['hiring posters', 'Live company data for recruiters', 'Track headcount by team', 'studio light']) {
      expect(prompt).toContain(part);
    }
  });

  it('still returns a usable prompt when search and the text model are both down', async () => {
    search.mockRejectedValue(new Error('down'));
    groq.mockResolvedValue(null);
    expect(await describeScene('hiring posters', brand, 'studio light')).toBe('hiring posters. studio light. for Acme Data, colors #0099ff, Modern.');
  });
});
