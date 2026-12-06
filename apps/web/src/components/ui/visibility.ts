/**
 * Visibility copy, used everywhere visibility appears (spec section 9, Safety UX).
 * Secret gists are NOT private: the copy must always say so.
 */
export const VISIBILITY_COPY = {
  secret: {
    label: 'Secret',
    description: 'Secret: anyone with the link can view. Not private.',
    icon: 'lock',
  },
  public: {
    label: 'Public',
    description: 'Public: visible to everyone and searchable.',
    icon: 'globe',
  },
} as const;

export function visibilityOf(isPublic: boolean) {
  return isPublic ? VISIBILITY_COPY.public : VISIBILITY_COPY.secret;
}
