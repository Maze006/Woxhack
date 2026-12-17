import { beforeAll, describe, expect, it } from 'vitest';
import equationModule from '.';
import { findById, validateTree, walk, type NavNode } from '../../core/navnode';
import { addDefinitions, findDefinitions } from './context';
import { installSreFetch } from './sre-test-setup';

const defs = (text: string, ...symbols: string[]) => Object.fromEntries(findDefinitions(text, symbols).map((d) => [d.symbol, d.meaning]));

describe('finding definitions', () => {
  it('reads lists after "where"', () => {
    expect(defs('where F is the force, m is the mass, and a is the acceleration.', 'F', 'm', 'a')).toEqual({ F: 'the force', m: 'the mass', a: 'the acceleration' });
    expect(defs('where F is force, m is mass and a is acceleration of the body.', 'F', 'm', 'a')).toEqual({ F: 'force', m: 'mass', a: 'acceleration of the body' });
    expect(defs('Here, with T the absolute temperature and V the volume.', 'T', 'V')).toEqual({ T: 'the absolute temperature', V: 'the volume' });
  });
  it.each([
    ['m denotes the mass of the object, in kilograms.', 'm', 'the mass of the object'],
    ['k stands for the spring constant.', 'k', 'the spring constant'],
    ['m = mass', 'm', 'mass'],
    ['v: speed of the car', 'v', 'speed of the car'],
    ['A ball of the mass m, falls.', 'm', 'the mass'],
    ['The speed of light c is the same everywhere.', 'c', 'the speed of light'],
    ['The symbol λ is the wavelength.', 'lambda', 'the wavelength'],
    ['where theta is the angle between them', 'θ', 'the angle between them'],
    ['where m₁ is the first-body mass', 'm_1', 'the first-body mass'],
    ['where Qenc is the enclosed charge', 'Q_enc', 'the enclosed charge'],
    ['where 𝑚 is the mass', 'm', 'the mass'],
  ])('%s', (text, sym, want) => expect(findDefinitions(text, [sym])[0]?.meaning ?? null).toBe(want));

  it.each([
    ['where x is 5', 'x'],
    ['where x is positive, the result holds', 'x'],
    ['where x is increasing', 'x'],
    ['x is not the mass', 'x'],
    ['Vitamin A is the best known.', 'A'],
    ['There is a force acting on a body.', 'a'],
    ['I think this is the answer.', 'I'],
    ['where M is the mass', 'm'],
    ['where max is the limit', 'm'],
    ['y = mx', 'y'],
    ['y = sine x', 'y'],
    ['where x is the same as before', 'x'],
    ['Find the value x, then stop.', 'x'],
    ['where m1 is the mass', 'm'],
    ['where x is the thing one two three four five six seven eight nine ten eleven twelve', 'x'],
    ['F and m are the masses', 'm'],
    ['the equation of motion x, as before', 'y'],
    ['where a and b represent the sides', 'b'],
  ])('finds nothing in: %s', (text, sym) => expect(findDefinitions(text, [sym])).toEqual([]));

  it('drops a symbol with two different meanings, keeps the fuller of two that agree', () => {
    expect(defs('where m is the mass. Later, where m is the slope.', 'm')).toEqual({});
    expect(defs('where m is the mass. Here m is the mass of the car.', 'm')).toEqual({ m: 'the mass of the car' });
  });

  it('handles conjunctions inside a meaning', () => {
    expect(defs('where C is the cost of parts and labour and n is the number of items.', 'C', 'n')).toEqual({ C: 'the cost of parts and labour', n: 'the number of items' });
    expect(defs('where n is sample size and the mean x̄ is known.', 'n')).toEqual({ n: 'sample size' });
    expect(defs('Here I represents the current, V the voltage measured across it, and R the resistance.', 'I', 'V', 'R')).toEqual({ I: 'the current', V: 'the voltage', R: 'the resistance' });
  });

  it('quotes the page', () => {
    const [d] = findDefinitions('Long ago. Here m is the mass.', ['m']);
    expect(d.quote).toBe('Here m is the mass.');
    expect(findDefinitions(`${'word '.repeat(60)}, where m is the mass.`, ['m'])[0].quote.length).toBeLessThanOrEqual(160);
  });
});

describe('adding them to an equation', () => {
  beforeAll(installSreFetch);
  const vars = (t: NavNode) => {
    const out: NavNode[] = [];
    walk(t, (n) => void (typeof n.meta?.variableKey === 'string' && out.push(n)));
    return out;
  };

  it('fills in unknown letters, says where it came from and leaves the input alone', async () => {
    const { tree } = await equationModule.parse({ text: 'W = k q_1 + r' });
    const before = JSON.stringify(tree);
    const r = addDefinitions(tree, 'where W is the total cost, q1 is the number of items and k is the price.');
    expect(JSON.stringify(tree)).toBe(before);
    expect(r.found.map((d) => d.symbol).sort()).toEqual(['W', 'k', 'q_1']);
    const w = vars(r.tree).find((v) => v.meta?.variableKey === 'W')!;
    expect(w.speech.normal).toBe('W: the total cost');
    expect(w.summary).toBe('W is the total cost. The page says this.');
    expect(w.speech.verbose).not.toContain('No meaning');
    expect(w.meta?.fromPage).toEqual({ quote: expect.stringContaining('W is the total cost') });
    expect(r.tree.meta?.glossary).toContain('W, the total cost;');
    expect(r.tree.meta?.glossary).toMatch(/r\.$/);
    expect(validateTree(r.tree)).toEqual([]);
    expect(findById(r.tree, w.id)).toBe(w);
  });

  it('never replaces a meaning from the library, and changes nothing when nothing is found', async () => {
    const { tree } = await equationModule.parse({ text: 'F = ma' });
    const r = addDefinitions(tree, 'where F is the frequency and m is the slope.');
    expect(r.found).toEqual([]);
    expect(r.tree).toBe(tree);
  });

  it('works inside a list of equations', async () => {
    const { tree } = await equationModule.parse({ text: 'First $W = k + 1$ then $W = 2 k^3$.' });
    const r = addDefinitions(tree, 'where W is the total cost.');
    expect(String(r.tree.meta?.glossary).match(/W, the total cost/g)).toHaveLength(2);
    expect(validateTree(r.tree)).toEqual([]);
  });
});
