/** Who builds SnipSpaces and how to reach them. Readable signed out, on any screen width. */
import { useEffect, useState } from 'react';
import { Footer } from '../legal/Footer';
import { CONTACT_EMAIL } from '../legal/owner';
import { Codicon } from '../ui/Codicon';
import { Logo } from '../ui/Logo';
import { LINKS, PROFILE } from './profile';

const TOPICS = [
  {
    icon: 'bug',
    title: 'Report a bug',
    text: 'Tell me what you did, what you expected and what happened.',
    subject: 'SnipSpaces: bug report',
  },
  {
    icon: 'lightbulb',
    title: 'Suggest a feature',
    text: 'Missing something in your gist workflow? I would like to hear it.',
    subject: 'SnipSpaces: feature idea',
  },
  {
    icon: 'shield',
    title: 'Privacy or abuse',
    text: 'Questions about your data, a complaint, or misuse of the service.',
    subject: 'SnipSpaces: privacy or abuse',
  },
];

const mailto = (subject: string) =>
  `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;

/** The photo, or the initials until there is one. */
function Portrait() {
  const [missing, setMissing] = useState(false);
  const initials = PROFILE.name
    .split(' ')
    .map((word) => word.charAt(0))
    .join('');
  return (
    <div className="contact-portrait">
      {missing ? (
        <span role="img" aria-label={PROFILE.name} className="text-4xl font-light">
          {initials}
        </span>
      ) : (
        <img
          src={PROFILE.photo}
          alt={PROFILE.name}
          width={176}
          height={176}
          className="h-full w-full rounded-full object-cover"
          onError={() => setMissing(true)}
        />
      )}
    </div>
  );
}

function CopyEmail() {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (status === 'idle') return;
    const timer = setTimeout(() => setStatus('idle'), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void copy()}
        className="inline-flex h-9 items-center gap-2 rounded-sm border border-input-border px-4 hover:bg-list-hover"
      >
        <Codicon name={status === 'copied' ? 'check' : 'copy'} />
        {status === 'copied' ? 'Copied' : 'Copy address'}
      </button>
      <span role="status" className={status === 'failed' ? 'basis-full text-error' : 'sr-only'}>
        {status === 'copied' && 'Email address copied.'}
        {status === 'failed' && `Could not copy. The address is ${CONTACT_EMAIL}.`}
      </span>
    </>
  );
}

export function ContactPage() {
  useEffect(() => {
    document.title = 'Contact | SnipSpaces';
  }, []);
  const links = LINKS.filter((link) => link.url !== '');

  return (
    <div className="h-full overflow-auto bg-editor text-editor-fg">
      <header className="mx-auto flex max-w-4xl items-center justify-between px-6 pt-6">
        <a href="/" className="inline-flex items-center gap-2 text-base no-underline">
          <Logo size={32} /> SnipSpaces
        </a>
        <a href="/" className="inline-flex items-center gap-1 no-underline hover:underline">
          Open the app <Codicon name="arrow-right" />
        </a>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-10">
        <p className="text-xs font-semibold tracking-widest text-link uppercase">Contact</p>
        <h1 className="mt-1 text-4xl font-light tracking-tight">Talk to the developer</h1>
        <p className="mt-2 text-base text-muted">
          No ticket queue, no bots. Your message comes straight to me, the person who maintains
          SnipSpaces.
        </p>

        <section
          aria-labelledby="developer-name"
          className="mt-8 overflow-hidden rounded-md border border-border bg-sidebar"
        >
          {/* Dressed as an editor tab, like the rest of the app. */}
          <div aria-hidden="true" className="flex border-b border-border bg-tabs">
            <span className="flex items-center gap-2 border-t-2 border-t-focus bg-sidebar px-4 py-1.5">
              <Codicon name="markdown" /> developer.md
            </span>
          </div>
          <div className="contact-hero flex flex-col items-center gap-8 p-8 text-center sm:flex-row sm:items-start sm:text-left">
            <Portrait />
            <div className="min-w-0 flex-1">
              <h2 id="developer-name" className="text-2xl font-semibold">
                {PROFILE.name}
              </h2>
              <p className="text-base">{PROFILE.role}</p>
              <p className="mt-1 flex items-center justify-center gap-1 text-muted sm:justify-start">
                <Codicon name="location" /> {PROFILE.location}
              </p>
              <p className="mt-4 text-base leading-relaxed">{PROFILE.bio}</p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3 sm:justify-start">
                <a
                  href={mailto('Hello from SnipSpaces')}
                  className="inline-flex h-9 items-center gap-2 rounded-sm bg-button px-4 text-button-fg no-underline hover:bg-button-hover"
                >
                  <Codicon name="mail" /> Email me
                </a>
                <CopyEmail />
              </div>
              <p className="mt-3 text-muted">{CONTACT_EMAIL}</p>
            </div>
          </div>
        </section>

        {links.length > 0 && (
          <section aria-labelledby="find-me" className="mt-10">
            <h2 id="find-me" className="text-lg font-semibold">
              Find me online
            </h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {links.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="contact-card flex items-center gap-3 p-4 no-underline"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-border text-link">
                      <Codicon name={link.icon} className="text-xl!" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-fg">{link.label}</span>
                      <span className="block truncate text-muted">
                        {link.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}
                      </span>
                    </span>
                    <Codicon name="link-external" className="text-muted" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="topics" className="mt-10">
          <h2 id="topics" className="text-lg font-semibold">
            What can I help with?
          </h2>
          <ul className="mt-3 grid gap-3 md:grid-cols-3">
            {TOPICS.map((topic) => (
              <li key={topic.title}>
                <a
                  href={mailto(topic.subject)}
                  className="contact-card block h-full p-4 no-underline"
                >
                  <Codicon name={topic.icon} className="text-2xl! text-link" />
                  <span className="mt-2 block font-semibold text-fg">{topic.title}</span>
                  <span className="mt-1 block text-muted">{topic.text}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <div className="px-6 pb-10 text-center">
        <Footer />
      </div>
    </div>
  );
}
