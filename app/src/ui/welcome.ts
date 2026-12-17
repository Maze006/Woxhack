/** A built-in tour tree: teaches the keys by using them. Shown before anything is loaded. */
import { node, type NavNode } from '../core/navnode';

export const welcomeTree: NavNode = node({
  id: 'welcome',
  kind: 'tour',
  label: 'Welcome to STEMSense',
  speech: {
    brief: 'Welcome',
    normal: 'Welcome to STEMSense. Press right arrow to go inside and learn the keys.',
    verbose:
      'Welcome to STEMSense. It turns equations, plots, circuits and state machines into something you can explore by ear. Everything is a list of items inside items. Press right arrow to go inside, and down arrow to move to the next item.',
  },
  summary: 'This is a short tour. Each item explains one key. Try each key as you go.',
  children: [
    node({
      id: 'w-move',
      kind: 'tour-section',
      label: 'Moving around',
      speech: {
        brief: 'Moving around',
        normal: 'Moving around: 4 tips. Press right arrow to hear them.',
        verbose: 'Moving around. Four tips about the arrow keys, Home and End. Press right arrow to hear them.',
      },
      summary: 'Arrow keys move you. Right goes in, left comes back out, up and down move along.',
      children: [
        node({
          id: 'w-down',
          kind: 'tip',
          label: 'Down and up arrows',
          speech: 'Down and up arrows move to the next and previous item at the same level. You just did that.',
          summary: 'Down arrow: next. Up arrow: previous.',
        }),
        node({
          id: 'w-right',
          kind: 'tip',
          label: 'Right arrow or Enter',
          speech: {
            brief: 'Right arrow goes in',
            normal: 'Right arrow or Enter goes inside an item to its parts. This item has one part inside. Try it now.',
            verbose:
              'Right arrow or Enter goes inside an item to its parts, like opening a folder. This item has one part inside. Press right arrow now.',
          },
          summary: 'Right arrow opens an item.',
          children: [
            node({
              id: 'w-inside',
              kind: 'tip',
              label: 'You are inside',
              speech: 'You went inside. Now press left arrow or Escape to come back out.',
              summary: 'Left arrow or Escape takes you back out.',
            }),
          ],
        }),
        node({
          id: 'w-home',
          kind: 'tip',
          label: 'Home and End',
          speech: 'Home jumps to the first item at this level, End to the last.',
          summary: 'Home: first item. End: last item.',
        }),
        node({
          id: 'w-sounds',
          kind: 'tip',
          label: 'Sounds',
          speech:
            'A rising sound means you went inside. A falling sound means you came out. A soft click means there is nothing further that way.',
          summary: 'Short sounds tell you which way you moved.',
        }),
      ],
    }),
    node({
      id: 'w-listen',
      kind: 'tour-section',
      label: 'Listening',
      speech: 'Listening: 3 tips about how much you hear.',
      summary: 'You choose how much detail you hear.',
      children: [
        node({
          id: 'w-detail',
          kind: 'tip',
          label: 'Detail levels',
          speech: {
            brief: 'Press 1, 2 or 3.',
            normal: 'Press 1 for a brief reading, 2 for normal, 3 for everything. Try 1 and 3 now.',
            verbose:
              'This is the full reading, which you get with 3. Press 1 for a brief reading, 2 for normal, and 3 for everything. Space repeats the current item.',
          },
          summary: 'Numbers 1 to 3 choose how much you hear. Space repeats.',
        }),
        node({
          id: 'w-summary',
          kind: 'tip',
          label: 'Summaries',
          speech: 'Press S for a plain-language summary of the current item. Try it.',
          summary: 'This is a summary. Summaries explain what something means, in everyday words.',
        }),
        node({
          id: 'w-speed',
          kind: 'tip',
          label: 'Speed and stopping',
          speech: 'Plus and minus change how fast I speak. Press Control to stop speaking at any time.',
          summary: 'Plus: faster. Minus: slower. Control: stop.',
        }),
      ],
    }),
    node({
      id: 'w-links',
      kind: 'tour-section',
      label: 'Jumping along links',
      speech: {
        brief: 'Jumping along links',
        normal: 'Jumping along links. In circuits and state machines, items connect to each other. This item has 2 links. Press L to list them.',
        verbose:
          'Jumping along links. In circuits and state machines, items connect to each other, like wires or arrows. This item has 2 links. Press L to list them, Tab to move between them, and Enter to jump. Then press B to come back.',
      },
      summary: 'Links let you follow a wire or an arrow to whatever it connects to.',
      links: [
        { label: 'jump to Detail levels', targetId: 'w-detail' },
        { label: 'jump to What you can open', targetId: 'w-open' },
      ],
    }),
    node({
      id: 'w-open',
      kind: 'tour-section',
      label: 'What you can open',
      speech:
        'What you can open: equations in LaTeX or MathML, plots from CSV or JSON, state machines from Graphviz or JFLAP, and circuits from SPICE netlists. Use the input area above, or pick a sample.',
      summary: 'Paste or open an equation, plot, state machine or circuit to explore it.',
      links: [{ label: 'back to Jumping along links', targetId: 'w-links' }],
    }),
    node({
      id: 'w-help',
      kind: 'tip',
      label: 'Help',
      speech: 'Press question mark at any time to hear and see every key.',
      summary: 'Question mark shows all the keys.',
    }),
  ],
});
