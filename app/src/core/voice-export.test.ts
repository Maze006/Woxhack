import { describe, expect, it } from 'vitest';
import { fileSlug, toAccessibleHtml, toBrf, toTranscript, unicodeBrailleToAscii } from './export';
import { node } from './navnode';
import { matchLabel, parseCommand } from './voice-commands';

describe('parseCommand', () => {
  const key = (t: string) => {
    const c = parseCommand(t);
    return c.type === 'key' ? c.key : c.type;
  };
  it('maps navigation phrases to keys, longest phrase first', () => {
    expect(key('next')).toBe('ArrowDown');
    expect(key('Previous.')).toBe('ArrowUp');
    expect(key('go inside')).toBe('ArrowRight');
    expect(key('back')).toBe('ArrowLeft');
    expect(key('go back')).toBe('b');
    expect(key('more detail please')).toBe('3');
    expect(key('less detail')).toBe('1');
    expect(key('what does this mean')).toBe('s');
    expect(key('list links')).toBe('l');
    expect(key('follow link')).toBe('Enter');
    expect(key('repeat')).toBe(' ');
    expect(key('play')).toBe('p');
    expect(key('help')).toBe('?');
    expect(key('last one')).toBe('ArrowUp');
    expect(key('last')).toBe('End');
  });
  it('recognises stop, go to, and simulate', () => {
    expect(parseCommand('stop').type).toBe('stop');
    expect(parseCommand('please be quiet').type).toBe('stop');
    expect(parseCommand('go to q2')).toEqual({ type: 'goto', target: 'q2' });
    expect(parseCommand('jump to resistor one')).toEqual({ type: 'goto', target: 'resistor one' });
    expect(parseCommand('simulate 1 0 1')).toEqual({ type: 'simulate', input: '101' });
    expect(parseCommand('simulate one zero one')).toEqual({ type: 'simulate', input: '101' });
    expect(parseCommand('banana').type).toBe('unknown');
    expect(parseCommand('').type).toBe('unknown');
  });
});

describe('matchLabel', () => {
  const labels = [
    { id: 'q0', label: 'State q0' },
    { id: 'q2', label: 'q2' },
    { id: 'r1', label: 'R1' },
    { id: 'c1', label: 'C1' },
    { id: 'gnd', label: 'Ground' },
  ];
  it('matches recogniser spellings', () => {
    expect(matchLabel('q2', labels)).toBe('q2');
    expect(matchLabel('queue two', labels)).toBe('q2');
    expect(matchLabel('Q 2', labels)).toBe('q2');
    expect(matchLabel('r one', labels)).toBe('r1');
    expect(matchLabel('ground', labels)).toBe('gnd');
    expect(matchLabel('grownd', labels)).toBe('gnd');
  });
  it('refuses poor matches', () => {
    expect(matchLabel('banana', labels)).toBeNull();
    expect(matchLabel('', labels)).toBeNull();
  });
});

describe('export', () => {
  const tree = node({
    id: 'root',
    kind: 'equation',
    label: 'Ohm\'s law',
    speech: { brief: 'equation', normal: 'V equals I R', verbose: 'V equals I times R' },
    summary: 'Voltage is current times resistance.',
    braille: '⠠⠧⠀⠨⠅⠀⠠⠊⠠⠗',
    meta: { mathml: '<math><mi>V</mi><mo>=</mo><mi>I</mi><mi>R</mi></math>' },
    children: [node({ id: 'v', kind: 'identifier', label: 'V', speech: 'V', braille: '⠠⠧' })],
    links: [{ label: 'see V', targetId: 'v' }],
  });

  it('writes an indented transcript', () => {
    expect(toTranscript(tree)).toBe(
      "- Ohm's law: V equals I times R\n  In plain words: Voltage is current times resistance.\n  Connects to: see V\n  - V: V\n",
    );
  });

  it('converts Unicode braille to Braille ASCII', () => {
    // ⠁ = dot 1 = A; ⠃ = dots 1-2 = B; ⠉ = dots 1-4 = C; ⠼ = dots 3-4-5-6 = #; blank = space
    expect(unicodeBrailleToAscii('⠁⠃⠉⠀⠼')).toBe('ABC #');
    expect(unicodeBrailleToAscii('⠁x⠃')).toBe('AB');
  });

  it('exports only the top-most braille per branch as .brf', () => {
    expect(toBrf(tree)).toBe(`${unicodeBrailleToAscii('⠠⠧⠀⠨⠅⠀⠠⠊⠠⠗')}\r\n`);
    expect(toBrf(node({ id: 'x', kind: 'x', label: 'X', speech: 'X' }))).toBeNull();
  });

  it('builds escaped accessible HTML with MathML and details', () => {
    const html = toAccessibleHtml(tree);
    expect(html).toContain('<figure role="group" aria-label="Ohm\'s law">');
    expect(html).toContain('<math><mi>V</mi>');
    expect(html).toContain('<details><summary>Full structured description');
    expect(html).toContain('Voltage is current times resistance.');
    const evil = toAccessibleHtml(node({ id: 'e', kind: 'x', label: '<script>', speech: 'a < b & c' }));
    expect(evil).not.toContain('<script>');
    expect(evil).toContain('&lt;script&gt;');
    expect(evil).toContain('a &lt; b &amp; c');
  });

  it('makes safe file names', () => {
    expect(fileSlug("Ohm's law: V = IR")).toBe('ohm-s-law-v-ir');
    expect(fileSlug('***')).toBe('stemsense');
  });
});
