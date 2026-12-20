import type { ContactTopic } from '@snipspaces/shared/contact';

export const TOPICS: {
  id: ContactTopic;
  icon: string;
  title: string;
  text: string;
  /** Shown in the empty message box. */
  prompt: string;
}[] = [
  {
    id: 'bug',
    icon: 'bug',
    title: 'Report a bug',
    text: 'Tell me what you did, what you expected and what happened.',
    prompt: 'What did you do, what did you expect, and what happened instead?',
  },
  {
    id: 'feature',
    icon: 'lightbulb',
    title: 'Suggest a feature',
    text: 'Missing something in your gist workflow? I would like to hear it.',
    prompt: 'What would you like SnipSpaces to do, and when would you use it?',
  },
  {
    id: 'privacy',
    icon: 'shield',
    title: 'Privacy or abuse',
    text: 'Questions about your data, a complaint, or misuse of the service.',
    prompt: 'What is your question or concern?',
  },
];
