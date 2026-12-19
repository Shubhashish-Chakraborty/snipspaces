import { CONTACT_EMAIL } from './owner';

export const NOT_AFFILIATED = 'SnipSpaces is not affiliated with GitHub or Microsoft.';

export function Footer() {
  return (
    <footer className="text-xs text-muted">
      <nav aria-label="Legal" className="mb-1 flex flex-wrap justify-center gap-4">
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <a href="/cookies">Cookies</a>
        <a href="/licenses">Licenses</a>
        <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
      </nav>
      <p>{NOT_AFFILIATED}</p>
    </footer>
  );
}
