/** A file's type icon. Decorative: the file name next to it says what it is. */
import { fileIconUrl } from '@/lib/file-icons';
import { useThemeStore } from '@/stores/theme';

export function FileIcon({ filename }: { filename: string }) {
  const theme = useThemeStore((s) => s.theme);
  return (
    <img
      src={fileIconUrl(filename, theme)}
      alt=""
      width={16}
      height={16}
      draggable={false} // or dragging a tab by its icon would drag the image instead
      className="h-4 w-4 shrink-0"
    />
  );
}
