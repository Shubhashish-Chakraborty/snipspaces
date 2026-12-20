/**
 * The developer's details, as the Contact page shows them. To add a link, fill in its `url`:
 * entries with an empty one are not shown. The photo is apps/web/public/team/developer.jpg (square).
 */
import { COUNTRY, OWNER } from '../legal/owner';

export const PROFILE = {
  name: OWNER,
  role: 'Developer of SnipSpaces',
  location: COUNTRY,
  bio: 'I design and build SnipSpaces, a workspace that makes GitHub Gists easy to organise, search and edit. Questions, ideas and bug reports come straight to me.',
  photo: '/team/developer.jpg',
} as const;

export interface ProfileLink {
  label: string;
  /** Full address, starting with https://. Empty: not shown. */
  url: string;
  /** A codicon. Company logos are not used (the GitHub mark is not allowed). */
  icon: string;
}

export const LINKS: ProfileLink[] = [
  { label: 'Website', url: 'https://shubhashish.me', icon: 'globe' },
  { label: 'YouTube', url: 'https://youtube.com/@shubhdevs', icon: 'play-circle' },
  { label: 'LinkedIn', url: '', icon: 'briefcase' },
  { label: 'GitHub', url: '', icon: 'code' },
  { label: 'X (Twitter)', url: '', icon: 'mention' },
  { label: 'Instagram', url: '', icon: 'device-camera' },
];
