import type { Sample } from '../../core/module';

export const QUADRATIC = 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}';
export const GAUSS = '\\oint_S \\mathbf{E} \\cdot d\\mathbf{A} = \\frac{Q_{\\text{enc}}}{\\varepsilon_0}';
export const DETERMINANT = '\\det\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} = ad - bc';
export const NORMAL_PDF = 'f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}';
export const DERIVATION = `\\begin{align}
3x + 5 &= 11 \\\\
3x &= 11 - 5 \\\\
3x &= 6 \\\\
x &= 2
\\end{align}`;
export const MARKDOWN = `# Notes: famous equations

The sides of a right triangle satisfy $a^2 + b^2 = c^2$, the Pythagorean theorem.

Euler's identity links five constants:

$$e^{i\\pi} + 1 = 0$$

Einstein's mass–energy relation is $E = mc^2$, where $c$ is the speed of light.
`;

export const samples: Sample[] = [
  { id: 'quadratic', title: 'Quadratic formula', description: 'The quadratic formula: explore the numerator, the denominator and the discriminant.', input: { text: QUADRATIC } },
  { id: 'gauss', title: "Gauss's law (integral form)", description: "Gauss's law with a contour integral and a fraction of charge over permittivity.", input: { text: GAUSS } },
  { id: 'determinant', title: '2×2 determinant', description: 'The determinant of a 2 by 2 matrix: rows, columns and the result.', input: { text: DETERMINANT } },
  { id: 'normal', title: 'Normal distribution', description: 'The bell curve’s density, with a fraction, a square root and an exponent.', input: { text: NORMAL_PDF } },
  { id: 'derivation', title: 'Solving 3x + 5 = 11', description: 'An align environment: a derivation read one step at a time.', input: { text: DERIVATION } },
  { id: 'markdown', title: 'Markdown notes, 3 equations', description: 'Markdown text with three equations between dollar signs, listed one by one.', input: { text: MARKDOWN, filename: 'notes.md' } },
];
