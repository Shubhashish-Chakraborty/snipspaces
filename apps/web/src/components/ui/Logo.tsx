/** The SnipSpaces mark. Decorative: the name is always written next to it. */
import { FestiveHat } from '@/features/festive/Hat';
import { useFestiveSeason } from '@/features/festive/festive-store';
import { useThemeStore } from '@/stores/theme';

/** `festive` puts the seasonal hat on it, in the season only (features/festive). */
export function Logo({ size, festive = false }: { size: number; festive?: boolean }) {
  const theme = useThemeStore((s) => s.theme);
  const season = useFestiveSeason();
  // The mark's white outline needs a dark surface, so light screens get it on its own dark tile.
  const dark = theme === 'dark';
  const image = (
    <img
      src={dark ? '/brand/mark-256.png' : '/brand/tile-192.png'}
      alt=""
      width={size}
      height={size}
      className={dark ? 'shrink-0' : 'shrink-0 rounded-[22%]'}
    />
  );
  if (!festive || !season) return image;
  return (
    <span className="relative inline-flex shrink-0">
      {image}
      <FestiveHat phase={season.phase} size={size} />
    </span>
  );
}
