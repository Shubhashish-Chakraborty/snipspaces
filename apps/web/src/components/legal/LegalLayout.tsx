/** The frame of every legal page: a way back, the title, the date and the footer. */
import { useEffect, type ReactNode } from 'react';
import { Logo } from '../ui/Logo';
import { Footer } from './Footer';
import { CONTACT_EMAIL, LAST_UPDATED } from './owner';

export function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | SnipSpaces`;
  }, [title]);
  return (
    <div className="h-full overflow-auto bg-editor text-editor-fg">
      <header className="mx-auto max-w-2xl px-6 pt-8">
        <a href="/" className="inline-flex items-center gap-2 no-underline hover:underline">
          <Logo size={32} /> Back to SnipSpaces
        </a>
      </header>
      <main className="legal mx-auto max-w-2xl px-6 py-8">
        <h1 className="text-3xl font-light">{title}</h1>
        <p className="text-muted">Last updated: {LAST_UPDATED}</p>
        {children}
      </main>
      <div className="px-6 pb-10 text-center">
        <Footer />
      </div>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function ContactLink() {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}
