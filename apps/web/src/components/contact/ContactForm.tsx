/**
 * The message form. What was typed is never cleared unless it was sent; when sending fails, the
 * same message can go out through the visitor's own mail program or be copied.
 */
import { CONTACT_LIMITS, CONTACT_TOPICS, type ContactTopic } from '@snipspaces/shared/contact';
import { useEffect, useRef, useState, type ChangeEvent, type SyntheticEvent } from 'react';
import { sendContactMessage } from '@/lib/api/contact';
import { describeError } from '@/lib/api/http';
import { CONTACT_EMAIL } from '../legal/owner';
import { Codicon } from '../ui/Codicon';
import { TOPICS } from './topics';

const EMPTY = { name: '', email: '', subject: '', message: '', website: '' };

type Status =
  | { step: 'writing' }
  | { step: 'sending' }
  | { step: 'sent'; to: string }
  | { step: 'failed'; reason: string };

const field =
  'w-full rounded-sm border border-input-border bg-input px-3 text-base text-input-fg outline-none placeholder:text-muted focus:border-focus';
const primary =
  'inline-flex h-9 items-center gap-2 rounded-sm bg-button px-4 text-button-fg no-underline hover:bg-button-hover';
const secondary =
  'inline-flex h-9 items-center gap-2 rounded-sm border border-input-border px-4 text-fg no-underline hover:bg-list-hover';

export function ContactForm({ topic }: { topic: ContactTopic }) {
  const [values, setValues] = useState(EMPTY);
  const [status, setStatus] = useState<Status>({ step: 'writing' });
  const form = useRef<HTMLFormElement>(null);
  const chosen = TOPICS.find((t) => t.id === topic);

  // Choosing a topic puts the cursor in the first box still empty.
  useEffect(() => {
    const boxes = form.current?.querySelectorAll<HTMLInputElement>('input[required], textarea');
    const empty = [...(boxes ?? [])].find((box) => box.value === '');
    empty?.focus();
    form.current?.scrollIntoView({ block: 'nearest' });
  }, [topic]);

  const bind = (name: keyof typeof EMPTY) => ({
    name,
    value: values[name],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const { value } = event.target;
      setValues((current) => ({ ...current, [name]: value }));
    },
  });

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (status.step === 'sending') return;
    setStatus({ step: 'sending' });
    try {
      await sendContactMessage({ topic, ...values });
      setStatus({ step: 'sent', to: values.email });
      setValues((current) => ({ ...current, subject: '', message: '' }));
    } catch (error) {
      setStatus({ step: 'failed', reason: describeError(error) });
    }
  };

  if (status.step === 'sent') {
    return (
      <div role="status" className="rounded-md border border-border bg-sidebar p-8 text-center">
        <Codicon name="pass-filled" className="text-4xl! text-link" />
        <p className="mt-3 text-lg font-semibold">Message sent. Thank you!</p>
        <p className="mt-1 text-muted">I will reply to {status.to}.</p>
        <button
          type="button"
          className={`${secondary} mt-5`}
          onClick={() => setStatus({ step: 'writing' })}
        >
          Send another message
        </button>
      </div>
    );
  }

  const subject = `SnipSpaces: ${CONTACT_TOPICS[topic]}: ${values.subject}`;
  const mail = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(values.message)}`;

  return (
    <form
      ref={form}
      aria-label={chosen?.title ?? 'Send a message'}
      onSubmit={(event) => void submit(event)}
      className="rounded-md border border-border bg-sidebar p-6"
    >
      <p className="mb-4 flex items-center gap-2 text-base font-semibold">
        <Codicon name={chosen?.icon ?? 'mail'} className="text-link" /> {chosen?.title}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block">Your name</span>
          <input
            {...bind('name')}
            required
            maxLength={CONTACT_LIMITS.name}
            autoComplete="name"
            className={`${field} h-9`}
          />
        </label>
        <label className="block">
          <span className="mb-1 block">Your email</span>
          <input
            {...bind('email')}
            type="email"
            required
            maxLength={CONTACT_LIMITS.email}
            autoComplete="email"
            className={`${field} h-9`}
          />
        </label>
      </div>
      <label className="mt-4 block">
        <span className="mb-1 block">Subject</span>
        <input
          {...bind('subject')}
          required
          maxLength={CONTACT_LIMITS.subject}
          className={`${field} h-9`}
        />
      </label>
      <label className="mt-4 block">
        <span className="mb-1 block">Message</span>
        <textarea
          {...bind('message')}
          required
          minLength={CONTACT_LIMITS.shortestMessage}
          maxLength={CONTACT_LIMITS.message}
          rows={6}
          placeholder={chosen?.prompt}
          className={`${field} resize-y py-2`}
        />
      </label>
      {/* A trap for programs that fill in every box; people never see or reach it. */}
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input {...bind('website')} tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {status.step === 'failed' && (
        <div role="alert" className="mt-4 border border-error p-3">
          <p className="text-error">{status.reason}</p>
          <p className="mt-1">Your message is still here. You can also send it yourself:</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <a href={mail} className={secondary}>
              <Codicon name="mail" /> Open in my email app
            </a>
            <button
              type="button"
              className={secondary}
              onClick={() => void navigator.clipboard.writeText(values.message)}
            >
              <Codicon name="copy" /> Copy message
            </button>
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="submit" disabled={status.step === 'sending'} className={primary}>
          <Codicon name="send" /> {status.step === 'sending' ? 'Sending…' : 'Send message'}
        </button>
        <p className="text-muted">
          Used only to answer you: see the{' '}
          <a href="/privacy" className="underline">
            Privacy Policy
          </a>
          .
        </p>
      </div>
    </form>
  );
}
