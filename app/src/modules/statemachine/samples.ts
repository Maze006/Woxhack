import type { Sample } from '../../core/module';

/** State qr = "the number read so far has remainder r when divided by 3". Reads the most significant bit first. */
export const DIV3_DOT = `// DFA accepting binary numbers divisible by 3 (most significant bit first).
// State qr means: the number read so far leaves remainder r when divided by 3.
digraph div_by_3 {
  rankdir=LR;
  node [shape=circle];
  __start [shape=point];
  q0 [shape=doublecircle];
  __start -> q0;
  q0 -> q0 [label="0"];
  q0 -> q1 [label="1"];
  q1 -> q2 [label="0"];
  q1 -> q0 [label="1"];
  q2 -> q1 [label="0"];
  q2 -> q2 [label="1"];
}
`;

/** The textbook ε-NFA for a*b*c*: q0 loops on a, q1 on b, q2 on c, joined by ε-moves. */
export const ABC_EPSILON_JFF = `<?xml version="1.0" encoding="UTF-8" standalone="no"?><!--Created with JFLAP 7.1.--><structure>
	<type>fa</type>
	<automaton>
		<!--The list of states.-->
		<state id="0" name="q0">
			<x>80.0</x>
			<y>120.0</y>
			<initial/>
		</state>
		<state id="1" name="q1">
			<x>220.0</x>
			<y>120.0</y>
		</state>
		<state id="2" name="q2">
			<x>360.0</x>
			<y>120.0</y>
			<final/>
		</state>
		<!--The list of transitions.-->
		<transition>
			<from>0</from>
			<to>0</to>
			<read>a</read>
		</transition>
		<transition>
			<from>0</from>
			<to>1</to>
			<read/>
		</transition>
		<transition>
			<from>1</from>
			<to>1</to>
			<read>b</read>
		</transition>
		<transition>
			<from>1</from>
			<to>2</to>
			<read/>
		</transition>
		<transition>
			<from>2</from>
			<to>2</to>
			<read>c</read>
		</transition>
	</automaton>
</structure>
`;

/** A student's draft: it forgets q2 --1--> q0, so "01101" is wrongly rejected. */
export const ENDS_01_TEXT = `# Draft DFA for binary strings that end in 01.
# The move from q2 on 1 has been forgotten: the analysis finds it.
start: q0
accept: q2
q0 --0--> q1
q0 --1--> q0
q1 --0--> q1
q1 --1--> q2
q2 --0--> q1
`;

export const samples: Sample[] = [
  {
    id: 'sm-div3',
    title: 'DFA: binary divisible by 3',
    description: 'A DOT DFA that accepts binary numbers divisible by 3; try simulating 110.',
    input: { text: DIV3_DOT, filename: 'div-by-3.dot' },
  },
  {
    id: 'sm-abc-epsilon',
    title: 'NFA with epsilon moves',
    description: 'A JFLAP NFA for a*b*c* that uses epsilon moves to pass from one loop to the next.',
    input: { text: ABC_EPSILON_JFF, filename: 'abc-epsilon.jff' },
  },
  {
    id: 'sm-ends-01',
    title: 'Draft DFA: ends in 01',
    description: 'A text-format DFA for strings ending in 01 with one transition missing, which the analysis reports.',
    input: { text: ENDS_01_TEXT, filename: 'ends-in-01.fsm' },
  },
];
