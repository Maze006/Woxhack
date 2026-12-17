/**
 * Voice commands for the web app (plan.md §6.8). Each command is executed by sending the same
 * key the keyboard would, to the focused tree item, so behaviour is identical by construction.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppContext, StemModule } from '../core/module';
import { walk, type NavNode } from '../core/navnode';
import type { NavController } from '../core/navigator/controller';
import type { CoreServices } from '../core/services';
import { isOwnVoice, matchLabel, voiceSupported, VoiceListener, type VoiceCommand } from '../core/voice-commands';

export interface VoiceTarget {
  ctx: AppContext;
  controller: NavController;
  tree: NavNode;
  module?: StemModule;
  /** Root element of the explorer section, to find the tree and the module controls. */
  root: HTMLElement | null;
  openHelp(): void;
}

export function useVoice(services: CoreServices, getTarget: () => VoiceTarget | null) {
  const [listening, setListening] = useState(false);
  /** Words heard last, and why listening stopped: shown on screen, as sound alone is easy to miss. */
  const [heard, setHeard] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const listener = useRef<VoiceListener | null>(null);

  const run = useCallback(
    (cmd: VoiceCommand) => {
      const t = getTarget();
      if (!t) return;
      const item = t.root?.querySelector<HTMLElement>('[role="tree"] [role="treeitem"][tabindex="0"]');
      const press = (key: string) => {
        if (!item) return services.speech.speak('Open something to explore first.');
        item.focus();
        item.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      };
      switch (cmd.type) {
        case 'stop':
          services.stopAll();
          return;
        case 'unknown':
          services.earcons.play('error');
          services.speech.speak(`I heard "${cmd.heard.trim()}" but did not understand. Say help for the list of commands.`);
          return;
        case 'goto': {
          const labels: Array<{ id: string; label: string }> = [];
          walk(t.tree, (n) => {
            labels.push({ id: n.id, label: n.label });
          });
          const id = matchLabel(cmd.target, labels);
          if (!id) {
            services.earcons.play('error');
            services.speech.speak(`I could not find ${cmd.target}.`);
            return;
          }
          // Record it like a link jump, so "go back" returns here.
          if (id !== t.controller.focusedId) t.controller.jumpHistory.push(t.controller.focusedId);
          services.earcons.play('jump');
          t.ctx.focus(id);
          return;
        }
        case 'simulate': {
          const input = t.root?.querySelector<HTMLInputElement>('.explorer-controls input[type="text"], .explorer-controls input:not([type])');
          if (t.module?.id !== 'statemachine' || !input) {
            services.speech.speak('Simulation works on state machines. Open one first.');
            return;
          }
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          setter?.call(input, cmd.input);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          const form = input.closest('form');
          if (form) form.requestSubmit();
          else input.parentElement?.querySelector<HTMLButtonElement>('button')?.click();
          return;
        }
        case 'key': {
          if (cmd.key === '?') return t.openHelp();
          if (cmd.key === 'p') {
            const focused = t.controller.focused;
            const action = t.module?.actions?.find((a) => a.key === 'p' && (!a.appliesTo || a.appliesTo(focused, t.tree)));
            if (!action) return services.speech.speak('There is nothing to play here.');
          }
          press(cmd.key);
          return;
        }
      }
    },
    [getTarget, services],
  );

  const toggle = useCallback(() => {
    if (!voiceSupported()) {
      services.speech.speak('Voice commands need Chrome or Edge.');
      return;
    }
    if (listener.current?.listening) {
      listener.current.stop();
      listener.current = null;
      services.speech.speak('Voice commands off.');
      return;
    }
    setHeard('');
    setProblem(null);
    // Say nothing long here: the user is about to talk. What to say is shown on screen.
    services.speech.stop();
    const l = new VoiceListener({
      onCommand: (cmd) => run(cmd),
      onState: (on, error) => {
        setListening(on);
        if (error) {
          setProblem(error);
          services.speech.speak(error);
        }
      },
      ignore: (text) => isOwnVoice(text, services.speech.recentlySaid(), services.speech.speaking),
      onHearing: setHeard,
    });
    if (l.start()) {
      listener.current = l;
      services.earcons.play('success');
      services.speech.speak('Listening.');
    } else {
      setProblem('Voice commands could not start. Try again, or open this page in Chrome or Edge.');
      services.speech.speak('Voice commands could not start.');
    }
  }, [run, services]);

  useEffect(() => () => listener.current?.stop(), []);

  return { listening, heard, problem, dismiss: () => setProblem(null), toggle, supported: voiceSupported() };
}
