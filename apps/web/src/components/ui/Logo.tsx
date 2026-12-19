/** The SnipSpaces mark. Decorative: the name is always written next to it. */
import { useThemeStore } from '@/stores/theme';

export function Logo({ size }: { size: number }) {
  const theme = useThemeStore((s) => s.theme);
  // The mark's white outline needs a dark surface, so light screens get it on its own dark tile.
  const dark = theme === 'dark';
  return (
    <img
      src={dark ? '/brand/mark-256.png' : '/brand/tile-192.png'}
      alt=""
      width={size}
      height={size}
      className={dark ? 'shrink-0' : 'shrink-0 rounded-[22%]'}
    />
  );
}
