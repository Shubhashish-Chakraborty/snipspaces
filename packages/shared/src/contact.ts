/** The contact form: what the page sends and the server accepts. */
import { z } from 'zod';

export const CONTACT_TOPICS = {
  bug: 'Bug report',
  feature: 'Feature idea',
  privacy: 'Privacy or abuse',
} as const;
export type ContactTopic = keyof typeof CONTACT_TOPICS;

export const CONTACT_LIMITS = {
  name: 80,
  email: 254,
  subject: 120,
  message: 5000,
  shortestMessage: 10,
} as const;

/** One line: a line break in a name or subject could add headers to a mail. */
const line = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/[\r\n]+/g, ' ').trim())
    .pipe(z.string().min(1).max(max));

export const contactMessageSchema = z.object({
  topic: z.enum(['bug', 'feature', 'privacy']),
  name: line(CONTACT_LIMITS.name),
  email: z.email().max(CONTACT_LIMITS.email),
  subject: line(CONTACT_LIMITS.subject),
  message: z.string().trim().min(CONTACT_LIMITS.shortestMessage).max(CONTACT_LIMITS.message),
  /** A field people do not see: only programs filling in every box put something here. */
  website: z.string().max(200).optional(),
});
export type ContactMessage = z.input<typeof contactMessageSchema>;
