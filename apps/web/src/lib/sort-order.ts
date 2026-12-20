/** How gists are ordered inside each folder, as named in the menus. The first is the default. */
export const SORT_ORDERS = {
  created: 'Newest first',
  updated: 'Last updated',
  name: 'Name (A to Z)',
} as const;

export type SortOrder = keyof typeof SORT_ORDERS;

export const isSortOrder = (value: string): value is SortOrder => Object.hasOwn(SORT_ORDERS, value);
