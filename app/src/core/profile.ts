/**
 * Learning profiles: the one choice made on the start page. A profile is a bundle of ordinary
 * settings plus a name, so the web app and the extension show the same thing for it.
 */
import type { Settings } from './settings';

export type Profile = 'listen' | 'reading' | 'steps';

export interface ProfileInfo {
  id: Profile;
  title: string;
  text: string;
  madeFor: string;
  question: string;
  yes: string;
  no: string;
}

/** Wording is deliberately short and plain: this page is read by everyone. */
export const PROFILES: ProfileInfo[] = [
  {
    id: 'listen',
    title: 'Listen',
    text: 'Hear each part. Move with the keyboard.',
    madeFor: 'Made for blind and low vision',
    question: 'Do you want our voice?',
    yes: 'Yes, read to me',
    no: 'No, I use a screen reader',
  },
  {
    id: 'reading',
    title: 'Easy reading',
    text: 'Short sentences. Clear letters. Soft colours.',
    madeFor: 'Made for dyslexia',
    question: 'Do you want voice?',
    yes: 'Yes, with voice',
    no: 'No voice',
  },
  {
    id: 'steps',
    title: 'One step at a time',
    text: 'See one part. The rest fades away.',
    madeFor: 'Made for ADHD',
    question: 'Do you want voice?',
    yes: 'Yes, with voice',
    no: 'No voice',
  },
];

/**
 * Settings for a choice. Without voice the app stays silent and only updates the live region,
 * which is also exactly what someone running their own screen reader needs.
 */
export function profileSettings(profile: Profile, voice: boolean): Partial<Settings> {
  const visual = profile !== 'listen';
  return {
    profile,
    outputMode: voice ? 'voice' : 'screenreader',
    ndMode: visual,
    ndFont: 'atkinson',
    ndCream: profile === 'reading',
    // The cream background is a light palette; a dark accent colour on it would be unreadable.
    theme: profile === 'reading' ? 'light' : 'auto',
    // Navigation sounds help by ear, but only distract someone who is looking.
    earcons: !visual,
  };
}
