/**
 * Known-equation library. Each entry: a name, a plain-language meaning, and the meaning of
 * each variable. `patterns` are LaTeX spellings; matching (known.ts) normalises them and the
 * input (whitespace, \left/\right, \dfrac, braces, operand order, …), so ordinary variants match.
 *
 * Variable keys are the symbol as it appears, with subscripts after "_" (ε_0, q_1, Q_enc).
 * Font and vector arrows are ignored, so "E" covers E, bold E and E with an arrow.
 * Strings are spoken: plain words only, no LaTeX.
 */

export interface KnownPart {
  /** LaTeX of a named sub-expression, e.g. the discriminant. */
  latex: string;
  name: string;
  meaning: string;
}

export interface KnownEquation {
  id: string;
  name: string;
  /** One or two plain sentences: what the equation says. */
  meaning: string;
  patterns: string[];
  variables: Record<string, string>;
  parts?: KnownPart[];
}

export const KNOWN_EQUATIONS: KnownEquation[] = [
  {
    id: 'quadratic-formula',
    name: 'Quadratic formula',
    meaning:
      'It gives the solutions x of any quadratic equation a x squared plus b x plus c equals 0. The plus or minus sign gives two answers.',
    patterns: ['x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'],
    variables: {
      x: 'the unknown; the formula gives its possible values',
      a: 'the number multiplying x squared',
      b: 'the number multiplying x',
      c: 'the constant term',
    },
    parts: [
      {
        latex: 'b^2 - 4ac',
        name: 'Discriminant',
        meaning:
          'The discriminant decides how many real solutions there are: two if it is positive, one if it is zero, none if it is negative.',
      },
    ],
  },
  {
    id: 'pythagorean-theorem',
    name: 'Pythagorean theorem',
    meaning:
      'In a right-angled triangle, the square of the longest side equals the sum of the squares of the other two sides.',
    patterns: ['a^2 + b^2 = c^2'],
    variables: {
      a: 'the length of one short side',
      b: 'the length of the other short side',
      c: 'the length of the hypotenuse, the longest side',
    },
  },
  {
    id: 'newton-second-law',
    name: "Newton's second law",
    meaning: 'The net force on an object equals its mass times its acceleration.',
    patterns: ['F = ma', 'F_{net} = ma', 'F_{\\text{net}} = ma', '\\mathbf{F} = m\\mathbf{a}', '\\vec{F} = m\\vec{a}'],
    variables: {
      F: 'the net force, in newtons',
      F_net: 'the net force, in newtons',
      m: 'the mass, in kilograms',
      a: 'the acceleration, in metres per second squared',
    },
  },
  {
    id: 'newton-second-law-momentum',
    name: "Newton's second law, momentum form",
    meaning: 'The net force on an object equals how fast its momentum changes with time.',
    patterns: ['F = \\frac{dp}{dt}', '\\mathbf{F} = \\frac{d\\mathbf{p}}{dt}'],
    variables: { F: 'the net force', p: 'the momentum', t: 'time' },
  },
  {
    id: 'ohms-law',
    name: "Ohm's law",
    meaning: 'The voltage across a resistor equals the current through it times its resistance.',
    patterns: ['V = IR', 'I = \\frac{V}{R}', 'R = \\frac{V}{I}', 'U = RI'],
    variables: {
      V: 'the voltage, in volts',
      U: 'the voltage, in volts',
      I: 'the current, in amps',
      R: 'the resistance, in ohms',
    },
  },
  {
    id: 'gauss-law-integral',
    name: "Gauss's law, integral form",
    meaning:
      'The total electric flux out of a closed surface equals the electric charge inside it, divided by the permittivity of free space. It is the first of Maxwell’s equations.',
    patterns: [
      '\\oint_S \\mathbf{E} \\cdot d\\mathbf{A} = \\frac{Q_{\\text{enc}}}{\\varepsilon_0}',
      '\\oint_S \\mathbf{E} \\cdot d\\mathbf{A} = \\frac{Q}{\\varepsilon_0}',
      '\\oint \\mathbf{E} \\cdot d\\mathbf{A} = \\frac{Q_{\\text{enc}}}{\\varepsilon_0}',
      '\\oint \\mathbf{E} \\cdot d\\mathbf{A} = \\frac{Q}{\\varepsilon_0}',
      '\\oint_S \\vec{E} \\cdot d\\vec{A} = \\frac{Q_{\\text{enc}}}{\\varepsilon_0}',
      '\\oint_S \\vec{E} \\cdot d\\vec{A} = \\frac{Q}{\\varepsilon_0}',
      '\\oint \\vec{E} \\cdot d\\vec{A} = \\frac{Q}{\\varepsilon_0}',
    ],
    variables: {
      S: 'the closed surface',
      E: 'the electric field',
      A: 'the surface area element, pointing outwards',
      Q_enc: 'the total charge enclosed by the surface',
      Q: 'the total charge enclosed by the surface',
      ε_0: 'the permittivity of free space, a constant',
    },
  },
  {
    id: 'gauss-magnetism-integral',
    name: "Gauss's law for magnetism, integral form",
    meaning:
      'The total magnetic flux out of any closed surface is zero: there are no magnetic monopoles. It is one of Maxwell’s equations.',
    patterns: [
      '\\oint_S \\mathbf{B} \\cdot d\\mathbf{A} = 0',
      '\\oint \\mathbf{B} \\cdot d\\mathbf{A} = 0',
      '\\oint_S \\vec{B} \\cdot d\\vec{A} = 0',
    ],
    variables: { S: 'the closed surface', B: 'the magnetic field', A: 'the surface area element' },
  },
  {
    id: 'faraday-law-integral',
    name: "Faraday's law, integral form",
    meaning:
      'The voltage induced around a closed loop equals minus the rate of change of magnetic flux through the loop. It is one of Maxwell’s equations.',
    patterns: [
      '\\oint_C \\mathbf{E} \\cdot d\\mathbf{l} = -\\frac{d\\Phi_B}{dt}',
      '\\oint \\mathbf{E} \\cdot d\\mathbf{l} = -\\frac{d\\Phi_B}{dt}',
      '\\oint_C \\mathbf{E} \\cdot d\\mathbf{l} = -\\frac{d}{dt}\\int_S \\mathbf{B} \\cdot d\\mathbf{A}',
    ],
    variables: {
      C: 'the closed loop',
      E: 'the electric field',
      l: 'a small step along the loop',
      Φ_B: 'the magnetic flux through the loop',
      B: 'the magnetic field',
      A: 'the surface area element',
      S: 'a surface bounded by the loop',
      t: 'time',
    },
  },
  {
    id: 'ampere-maxwell-integral',
    name: 'Ampère–Maxwell law, integral form',
    meaning:
      'The magnetic field around a closed loop is produced by the current through the loop plus the changing electric flux. It is one of Maxwell’s equations.',
    patterns: [
      '\\oint_C \\mathbf{B} \\cdot d\\mathbf{l} = \\mu_0 I_{\\text{enc}} + \\mu_0 \\varepsilon_0 \\frac{d\\Phi_E}{dt}',
      '\\oint \\mathbf{B} \\cdot d\\mathbf{l} = \\mu_0 I + \\mu_0 \\varepsilon_0 \\frac{d\\Phi_E}{dt}',
      '\\oint_C \\mathbf{B} \\cdot d\\mathbf{l} = \\mu_0 I + \\mu_0 \\varepsilon_0 \\frac{d\\Phi_E}{dt}',
    ],
    variables: {
      C: 'the closed loop',
      B: 'the magnetic field',
      l: 'a small step along the loop',
      μ_0: 'the permeability of free space, a constant',
      I_enc: 'the current through the loop',
      I: 'the current through the loop',
      ε_0: 'the permittivity of free space, a constant',
      Φ_E: 'the electric flux through the loop',
      t: 'time',
    },
  },
  {
    id: 'gauss-law-differential',
    name: "Gauss's law, differential form",
    meaning:
      'The divergence of the electric field at a point equals the charge density there divided by the permittivity of free space. Charges are sources of electric field.',
    patterns: [
      '\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}',
      '\\nabla \\cdot \\vec{E} = \\frac{\\rho}{\\varepsilon_0}',
    ],
    variables: {
      '∇': 'del, the vector of partial derivatives; del dot means divergence',
      E: 'the electric field',
      ρ: 'the electric charge density',
      ε_0: 'the permittivity of free space, a constant',
    },
  },
  {
    id: 'gauss-magnetism-differential',
    name: "Gauss's law for magnetism, differential form",
    meaning: 'The divergence of the magnetic field is zero everywhere: magnetic field lines never start or end.',
    patterns: ['\\nabla \\cdot \\mathbf{B} = 0', '\\nabla \\cdot \\vec{B} = 0'],
    variables: { '∇': 'del, the vector of partial derivatives', B: 'the magnetic field' },
  },
  {
    id: 'faraday-law-differential',
    name: "Faraday's law, differential form",
    meaning: 'A magnetic field that changes in time creates a curling electric field.',
    patterns: [
      '\\nabla \\times \\mathbf{E} = -\\frac{\\partial \\mathbf{B}}{\\partial t}',
      '\\nabla \\times \\vec{E} = -\\frac{\\partial \\vec{B}}{\\partial t}',
    ],
    variables: {
      '∇': 'del, the vector of partial derivatives; del cross means curl',
      E: 'the electric field',
      B: 'the magnetic field',
      t: 'time',
    },
  },
  {
    id: 'ampere-maxwell-differential',
    name: 'Ampère–Maxwell law, differential form',
    meaning: 'Electric currents and changing electric fields create a curling magnetic field.',
    patterns: [
      '\\nabla \\times \\mathbf{B} = \\mu_0 \\mathbf{J} + \\mu_0 \\varepsilon_0 \\frac{\\partial \\mathbf{E}}{\\partial t}',
      '\\nabla \\times \\vec{B} = \\mu_0 \\vec{J} + \\mu_0 \\varepsilon_0 \\frac{\\partial \\vec{E}}{\\partial t}',
    ],
    variables: {
      '∇': 'del, the vector of partial derivatives; del cross means curl',
      B: 'the magnetic field',
      μ_0: 'the permeability of free space, a constant',
      J: 'the electric current density',
      ε_0: 'the permittivity of free space, a constant',
      E: 'the electric field',
      t: 'time',
    },
  },
  {
    id: 'schrodinger-time-dependent',
    name: 'Schrödinger equation',
    meaning:
      'It describes how the quantum state of a system changes over time: the energy operator acting on the wave function gives its rate of change.',
    patterns: [
      'i\\hbar \\frac{\\partial}{\\partial t} \\Psi = \\hat{H} \\Psi',
      'i\\hbar \\frac{\\partial \\Psi}{\\partial t} = \\hat{H} \\Psi',
      'i\\hbar \\frac{\\partial}{\\partial t} \\Psi(\\mathbf{r}, t) = \\hat{H} \\Psi(\\mathbf{r}, t)',
      'i\\hbar \\frac{\\partial \\psi}{\\partial t} = \\hat{H} \\psi',
    ],
    variables: {
      i: 'the imaginary unit, the square root of minus 1',
      ħ: 'the reduced Planck constant, h divided by 2 pi',
      t: 'time',
      Ψ: 'the wave function',
      ψ: 'the wave function',
      'H^': 'the Hamiltonian, the energy operator',
      r: 'the position',
    },
  },
  {
    id: 'schrodinger-time-independent',
    name: 'Time-independent Schrödinger equation',
    meaning: 'The energy operator acting on a stationary state gives the same state times its energy.',
    patterns: ['\\hat{H} \\psi = E \\psi', '\\hat{H} \\Psi = E \\Psi'],
    variables: { 'H^': 'the Hamiltonian, the energy operator', ψ: 'the wave function', Ψ: 'the wave function', E: 'the energy of the state' },
  },
  {
    id: 'euler-identity',
    name: "Euler's identity",
    meaning:
      'It links five fundamental constants, e, i, pi, 1 and 0, in one equation. It is often called the most beautiful equation in mathematics.',
    patterns: ['e^{i\\pi} + 1 = 0', 'e^{i\\pi} = -1'],
    variables: {
      e: "Euler's number, about 2.718",
      i: 'the imaginary unit, the square root of minus 1',
      π: 'the circle constant, about 3.14159',
    },
  },
  {
    id: 'euler-formula',
    name: "Euler's formula",
    meaning: 'It connects the exponential function with the trigonometric functions sine and cosine.',
    patterns: ['e^{i\\theta} = \\cos\\theta + i\\sin\\theta', 'e^{ix} = \\cos x + i\\sin x'],
    variables: {
      e: "Euler's number, about 2.718",
      i: 'the imaginary unit, the square root of minus 1',
      θ: 'an angle, in radians',
      x: 'an angle, in radians',
    },
  },
  {
    id: 'normal-distribution',
    name: 'Normal distribution, probability density',
    meaning:
      'It gives the bell-shaped curve of the normal distribution: values near the mean mu are most likely, and the spread is set by the standard deviation sigma.',
    patterns: [
      'f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}',
      'f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{1}{2}\\left(\\frac{x-\\mu}{\\sigma}\\right)^2}',
      'f(x) = \\frac{1}{\\sqrt{2\\pi\\sigma^2}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}',
      'p(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}',
    ],
    variables: {
      f: 'the probability density function',
      p: 'the probability density function',
      x: 'the value of the random variable',
      μ: 'the mean, where the curve peaks',
      σ: 'the standard deviation, how spread out the values are',
      π: 'the circle constant, about 3.14159',
      e: "Euler's number, about 2.718",
    },
  },
  {
    id: 'bayes-theorem',
    name: "Bayes' theorem",
    meaning:
      'It updates the probability of A after seeing evidence B: the probability of B given A, times the prior probability of A, divided by the probability of B.',
    patterns: [
      'P(A \\mid B) = \\frac{P(B \\mid A) P(A)}{P(B)}',
      'P(A|B) = \\frac{P(B|A) P(A)}{P(B)}',
      'P(A \\mid B) = \\frac{P(B \\mid A) \\, P(A)}{P(B)}',
    ],
    variables: {
      P: 'probability',
      A: 'the event or hypothesis we want to know about',
      B: 'the evidence that was observed',
    },
  },
  {
    id: 'fourier-transform',
    name: 'Fourier transform',
    meaning:
      'It breaks a signal into its frequencies: for each frequency it measures how much of that frequency the function contains.',
    patterns: [
      '\\hat{f}(\\xi) = \\int_{-\\infty}^{\\infty} f(x) e^{-2\\pi i x \\xi} \\, dx',
      'F(\\omega) = \\int_{-\\infty}^{\\infty} f(t) e^{-i\\omega t} \\, dt',
      '\\hat{f}(\\omega) = \\int_{-\\infty}^{\\infty} f(t) e^{-i\\omega t} \\, dt',
    ],
    variables: {
      'f^': 'the Fourier transform of f',
      F: 'the Fourier transform of f',
      f: 'the original function or signal',
      ξ: 'the frequency',
      ω: 'the angular frequency',
      x: 'the input variable, for example position',
      t: 'time',
      i: 'the imaginary unit',
      π: 'the circle constant, about 3.14159',
      e: "Euler's number, about 2.718",
    },
  },
  {
    id: 'mass-energy',
    name: 'Mass–energy equivalence',
    meaning: 'Mass and energy are equivalent: the energy of a mass at rest equals the mass times the speed of light squared.',
    patterns: ['E = mc^2'],
    variables: { E: 'the energy, in joules', m: 'the mass, in kilograms', c: 'the speed of light, about 300 million metres per second' },
  },
  {
    id: 'kinematics-velocity',
    name: 'Equation of motion, velocity',
    meaning: 'For constant acceleration, the final velocity equals the starting velocity plus acceleration times time.',
    patterns: ['v = u + at', 'v = v_0 + at'],
    variables: { v: 'the final velocity', u: 'the initial velocity', v_0: 'the initial velocity', a: 'the constant acceleration', t: 'the time taken' },
  },
  {
    id: 'kinematics-displacement',
    name: 'Equation of motion, displacement',
    meaning: 'For constant acceleration, the distance travelled equals starting velocity times time plus one half acceleration times time squared.',
    patterns: ['s = ut + \\frac{1}{2}at^2', 'x = x_0 + v_0 t + \\frac{1}{2} a t^2', 's = v_0 t + \\frac{1}{2} a t^2'],
    variables: {
      s: 'the displacement',
      x: 'the final position',
      x_0: 'the starting position',
      u: 'the initial velocity',
      v_0: 'the initial velocity',
      a: 'the constant acceleration',
      t: 'the time taken',
    },
  },
  {
    id: 'kinematics-timeless',
    name: 'Equation of motion, without time',
    meaning: 'For constant acceleration, it links final speed, starting speed, acceleration and distance without using time.',
    patterns: ['v^2 = u^2 + 2as', 'v^2 = v_0^2 + 2a\\Delta x', 'v^2 = v_0^2 + 2as'],
    variables: {
      v: 'the final velocity',
      u: 'the initial velocity',
      v_0: 'the initial velocity',
      a: 'the constant acceleration',
      s: 'the displacement',
      'Δ': 'meaning change in',
      x: 'the position',
    },
  },
  {
    id: 'ideal-gas-law',
    name: 'Ideal gas law',
    meaning: 'For an ideal gas, pressure times volume equals the amount of gas times the gas constant times the temperature.',
    patterns: ['PV = nRT', 'pV = nRT'],
    variables: {
      P: 'the pressure, in pascals',
      p: 'the pressure, in pascals',
      V: 'the volume, in cubic metres',
      n: 'the amount of gas, in moles',
      R: 'the ideal gas constant, about 8.314 joules per mole kelvin',
      T: 'the absolute temperature, in kelvin',
    },
  },
  {
    id: 'coulomb-law',
    name: "Coulomb's law",
    meaning:
      'The electric force between two charges is proportional to the product of the charges and inversely proportional to the square of the distance between them.',
    patterns: [
      'F = k\\frac{q_1 q_2}{r^2}',
      'F = k_e \\frac{q_1 q_2}{r^2}',
      'F = \\frac{1}{4\\pi\\varepsilon_0}\\frac{q_1 q_2}{r^2}',
      'F = \\frac{q_1 q_2}{4\\pi\\varepsilon_0 r^2}',
    ],
    variables: {
      F: 'the electric force between the charges',
      k: "Coulomb's constant, about 9 billion newton metres squared per coulomb squared",
      k_e: "Coulomb's constant",
      q_1: 'the first charge',
      q_2: 'the second charge',
      r: 'the distance between the charges',
      ε_0: 'the permittivity of free space',
      π: 'the circle constant, about 3.14159',
    },
  },
  {
    id: 'newton-gravitation',
    name: "Newton's law of universal gravitation",
    meaning: 'Two masses attract each other with a force proportional to both masses and inversely proportional to the square of the distance between them.',
    patterns: ['F = G\\frac{m_1 m_2}{r^2}', 'F = \\frac{G m_1 m_2}{r^2}'],
    variables: {
      F: 'the gravitational force',
      G: 'the gravitational constant',
      m_1: 'the first mass',
      m_2: 'the second mass',
      r: 'the distance between the centres of the masses',
    },
  },
  {
    id: 'kinetic-energy',
    name: 'Kinetic energy',
    meaning: 'The energy of a moving object equals one half of its mass times its speed squared.',
    patterns: ['E_k = \\frac{1}{2}mv^2', 'K = \\frac{1}{2}mv^2', 'E_{k} = \\frac{1}{2} m v^2', 'T = \\frac{1}{2}mv^2'],
    variables: { E_k: 'the kinetic energy', K: 'the kinetic energy', T: 'the kinetic energy', m: 'the mass', v: 'the speed' },
  },
  {
    id: 'potential-energy',
    name: 'Gravitational potential energy',
    meaning: 'The energy stored by lifting an object equals its mass times gravitational acceleration times its height.',
    patterns: ['U = mgh', 'E_p = mgh'],
    variables: { U: 'the potential energy', E_p: 'the potential energy', m: 'the mass', g: 'the acceleration due to gravity, about 9.8 metres per second squared', h: 'the height' },
  },
  {
    id: 'momentum',
    name: 'Momentum',
    meaning: 'The momentum of an object equals its mass times its velocity.',
    patterns: ['p = mv', '\\mathbf{p} = m\\mathbf{v}'],
    variables: { p: 'the momentum', m: 'the mass', v: 'the velocity' },
  },
  {
    id: 'work',
    name: 'Work done by a force',
    meaning: 'The work done equals the force times the distance moved in the direction of the force.',
    patterns: ['W = Fd', 'W = \\mathbf{F} \\cdot \\mathbf{d}', 'W = Fs'],
    variables: { W: 'the work done, in joules', F: 'the force', d: 'the distance moved', s: 'the distance moved' },
  },
  {
    id: 'electric-power',
    name: 'Electric power',
    meaning: 'The power used by a component equals the current through it times the voltage across it.',
    patterns: ['P = IV', 'P = VI'],
    variables: { P: 'the power, in watts', I: 'the current, in amps', V: 'the voltage, in volts' },
  },
  {
    id: 'hookes-law',
    name: "Hooke's law",
    meaning: 'The force of a spring is proportional to how far it is stretched, and pulls back the other way.',
    patterns: ['F = -kx', 'F_s = -kx'],
    variables: { F: 'the spring force', F_s: 'the spring force', k: 'the spring constant, its stiffness', x: 'the stretch from the rest position' },
  },
  {
    id: 'wave-speed',
    name: 'Wave equation, speed',
    meaning: 'The speed of a wave equals its frequency times its wavelength.',
    patterns: ['v = f\\lambda', 'c = f\\lambda', 'c = \\nu\\lambda'],
    variables: { v: 'the wave speed', c: 'the speed of light', f: 'the frequency', ν: 'the frequency', λ: 'the wavelength' },
  },
  {
    id: 'photon-energy',
    name: 'Planck relation, photon energy',
    meaning: 'The energy of a photon equals the Planck constant times its frequency.',
    patterns: ['E = hf', 'E = h\\nu'],
    variables: { E: 'the photon energy', h: 'the Planck constant', f: 'the frequency', ν: 'the frequency' },
  },
  {
    id: 'de-broglie',
    name: 'De Broglie wavelength',
    meaning: 'Every moving particle has a wavelength equal to the Planck constant divided by its momentum.',
    patterns: ['\\lambda = \\frac{h}{p}', '\\lambda = \\frac{h}{mv}'],
    variables: { λ: 'the wavelength', h: 'the Planck constant', p: 'the momentum', m: 'the mass', v: 'the velocity' },
  },
  {
    id: 'circle-area',
    name: 'Area of a circle',
    meaning: 'The area of a circle equals pi times the radius squared.',
    patterns: ['A = \\pi r^2'],
    variables: { A: 'the area', π: 'the circle constant, about 3.14159', r: 'the radius' },
  },
  {
    id: 'circle-circumference',
    name: 'Circumference of a circle',
    meaning: 'The distance around a circle equals 2 pi times the radius.',
    patterns: ['C = 2\\pi r', 'C = \\pi d'],
    variables: { C: 'the circumference', π: 'the circle constant, about 3.14159', r: 'the radius', d: 'the diameter' },
  },
  {
    id: 'sphere-volume',
    name: 'Volume of a sphere',
    meaning: 'The volume of a ball equals four thirds times pi times the radius cubed.',
    patterns: ['V = \\frac{4}{3}\\pi r^3'],
    variables: { V: 'the volume', π: 'the circle constant, about 3.14159', r: 'the radius' },
  },
  {
    id: 'slope-intercept',
    name: 'Equation of a straight line',
    meaning: 'A straight line: y goes up by m for every step of 1 in x. The number added at the end is where the line crosses the y axis.',
    patterns: ['y = mx + b', 'y = mx + c'],
    variables: { y: 'the vertical coordinate', m: 'the slope, how steep the line is', x: 'the horizontal coordinate', b: 'the y intercept, where the line crosses the y axis', c: 'the y intercept, where the line crosses the y axis' },
  },
  {
    id: 'distance-formula',
    name: 'Distance formula',
    meaning: 'The straight-line distance between two points, from the Pythagorean theorem.',
    patterns: ['d = \\sqrt{(x_2 - x_1)^2 + (y_2 - y_1)^2}'],
    variables: { d: 'the distance', x_1: 'x coordinate of the first point', y_1: 'y coordinate of the first point', x_2: 'x coordinate of the second point', y_2: 'y coordinate of the second point' },
  },
  {
    id: 'derivative-definition',
    name: 'Definition of the derivative',
    meaning: 'The derivative is the slope of a function at a point: the limit of the slope between two nearby points as they get closer.',
    patterns: ["f'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}"],
    variables: { f: 'the function', x: 'the point where the slope is taken', h: 'a small step that shrinks to 0' },
  },
  {
    id: 'fundamental-theorem-calculus',
    name: 'Fundamental theorem of calculus',
    meaning: 'The integral of a function from a to b equals the change in its antiderivative between a and b.',
    patterns: ['\\int_a^b f(x)\\,dx = F(b) - F(a)'],
    variables: { f: 'the function being integrated', F: 'an antiderivative of f', a: 'the lower limit', b: 'the upper limit', x: 'the variable of integration' },
  },
  {
    id: 'pythagorean-identity',
    name: 'Pythagorean trigonometric identity',
    meaning: 'For any angle, the square of its sine plus the square of its cosine equals 1.',
    patterns: ['\\sin^2\\theta + \\cos^2\\theta = 1', '\\sin^2 x + \\cos^2 x = 1'],
    variables: { θ: 'any angle', x: 'any angle' },
  },
  {
    id: 'binomial-square',
    name: 'Square of a sum',
    meaning: 'The square of a plus b equals a squared plus twice a b plus b squared.',
    patterns: ['(a+b)^2 = a^2 + 2ab + b^2'],
    variables: { a: 'the first number', b: 'the second number' },
  },
  {
    id: 'determinant-2x2',
    name: 'Determinant of a 2 by 2 matrix',
    meaning: 'The determinant of a 2 by 2 matrix is the product of the main diagonal minus the product of the other diagonal. It is zero exactly when the matrix cannot be inverted.',
    patterns: [
      '\\det\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} = ad - bc',
      '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix} = ad - bc',
      '\\det\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix} = ad - bc',
    ],
    variables: { a: 'the top left entry', b: 'the top right entry', c: 'the bottom left entry', d: 'the bottom right entry' },
  },
  {
    id: 'sum-of-integers',
    name: 'Sum of the first n whole numbers',
    meaning: 'Adding 1 plus 2 plus and so on up to n gives n times n plus 1, divided by 2.',
    patterns: ['\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}', '\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}'],
    variables: { i: 'the counting index', k: 'the counting index', n: 'the last number in the sum' },
  },
  {
    id: 'boltzmann-entropy',
    name: 'Boltzmann entropy formula',
    meaning: 'Entropy measures disorder: it is the Boltzmann constant times the logarithm of the number of ways the system can be arranged.',
    patterns: ['S = k_B \\ln W', 'S = k \\ln W', 'S = k_B \\ln \\Omega'],
    variables: { S: 'the entropy', k_B: 'the Boltzmann constant', k: 'the Boltzmann constant', W: 'the number of possible microscopic arrangements', Ω: 'the number of possible microscopic arrangements' },
  },
  {
    id: 'snell-law',
    name: "Snell's law",
    meaning: 'When light passes from one material into another, it bends so that n times the sine of the angle stays the same on both sides.',
    patterns: ['n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2'],
    variables: { n_1: 'refractive index of the first material', θ_1: 'angle of incidence', n_2: 'refractive index of the second material', θ_2: 'angle of refraction' },
  },
  {
    id: 'centripetal-acceleration',
    name: 'Centripetal acceleration',
    meaning: 'An object moving in a circle accelerates towards the centre by its speed squared divided by the radius.',
    patterns: ['a = \\frac{v^2}{r}', 'a_c = \\frac{v^2}{r}'],
    variables: { a: 'the acceleration towards the centre', a_c: 'the acceleration towards the centre', v: 'the speed', r: 'the radius of the circle' },
  },
];
