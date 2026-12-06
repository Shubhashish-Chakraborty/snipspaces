interface CodiconProps {
  name: string;
  className?: string;
  /** Accessible label; omit for decorative icons (they are hidden from assistive tech). */
  label?: string;
}

export function Codicon({ name, className = '', label }: CodiconProps) {
  return (
    <span
      className={`codicon codicon-${name} ${className}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
