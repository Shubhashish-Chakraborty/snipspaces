/**
 * Which images the preview may load by itself: those GitHub hosts. Any other site would learn who
 * opened the gist (IP address), so its images wait for a click (D-069).
 */
import { create } from 'zustand';

export function parseImageUrl(src: string): URL | null {
  try {
    const url = new URL(src);
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null; // relative: gists have nowhere to resolve it against
  }
}

export function isGitHubImage(url: URL): boolean {
  const host = url.hostname;
  return (
    host === 'github.com' || host === 'gist.github.com' || host.endsWith('.githubusercontent.com')
  );
}

/** Outside images the user asked for, until the page is closed. */
export const useImageConsent = create<{
  allowed: ReadonlySet<string>;
  allow: (src: string) => void;
}>()((set) => ({
  allowed: new Set(),
  allow(src) {
    set((state) => ({ allowed: new Set(state.allowed).add(src) }));
  },
}));

export function waitsForClick(src: string, allowed: ReadonlySet<string>): boolean {
  const url = parseImageUrl(src);
  return url !== null && !isGitHubImage(url) && !allowed.has(src);
}
