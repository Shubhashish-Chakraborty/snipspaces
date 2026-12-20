import type { ContactMessage } from '@snipspaces/shared/contact';
import { apiRequest } from './http';

/** Resolves once the mail service has accepted the message. */
export async function sendContactMessage(message: ContactMessage): Promise<void> {
  await apiRequest('/api/contact', { method: 'POST', body: message });
}
