export const NOT_AFFILIATED = 'SnipSpaces is not affiliated with GitHub or Microsoft.';

export function Footer() {
  return (
    <footer className="text-xs text-muted">
      <nav aria-label="Legal" className="mb-1 flex justify-center gap-4">
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
      </nav>
      <p>{NOT_AFFILIATED}</p>
    </footer>
  );
}
