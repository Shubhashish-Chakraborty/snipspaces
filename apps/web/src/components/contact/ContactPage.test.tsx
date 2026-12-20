import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendContactMessage } from '@/lib/api/contact';
import { ApiError } from '@/lib/api/http';
import { ContactPage } from './ContactPage';
import { LINKS } from './profile';

vi.mock('@/lib/api/contact', () => ({ sendContactMessage: vi.fn() }));

beforeEach(() => {
  vi.mocked(sendContactMessage).mockReset();
});

function write(topic: RegExp) {
  render(<ContactPage />);
  fireEvent.click(screen.getByRole('button', { name: topic }));
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
  type('Your name', 'Asha');
  type('Your email', 'asha@example.test');
  type('Subject', 'Dark theme');
  type('Message', 'A high contrast theme, please.');
}

describe('ContactPage', () => {
  it('names the developer and offers email and three topics', () => {
    render(<ContactPage />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Shubhashish Chakraborty' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Email me' })).toHaveAttribute(
      'href',
      'mailto:business.imshubh@gmail.com?subject=Hello%20from%20SnipSpaces',
    );
    for (const name of [/Report a bug/, /Suggest a feature/, /Privacy or abuse/]) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
    }
    expect(screen.queryByRole('textbox')).toBeNull(); // the form waits for a topic
  });

  it('shows only the links that have an address, opening safely in a new tab', () => {
    render(<ContactPage />);
    for (const link of LINKS) {
      const found = screen.queryByRole('link', {
        name: new RegExp(`^${link.label.split(' ')[0]}`),
      });
      if (link.url === '') expect(found).toBeNull();
      else {
        expect(found).toHaveAttribute('href', link.url);
        expect(found).toHaveAttribute('rel', 'noopener noreferrer');
      }
    }
  });

  it('shows initials while there is no photo', () => {
    render(<ContactPage />);
    fireEvent.error(screen.getByRole('img', { name: 'Shubhashish Chakraborty' }));
    expect(screen.getByRole('img', { name: 'Shubhashish Chakraborty' })).toHaveTextContent('SC');
  });

  it('copies the address and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    render(<ContactPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy address' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('business.imshubh@gmail.com');
  });

  it('opens the form for a topic, sends it, and says so', async () => {
    vi.mocked(sendContactMessage).mockResolvedValue();
    write(/Suggest a feature/);
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Message sent. Thank you!')).toBeInTheDocument();
    expect(sendContactMessage).toHaveBeenCalledWith({
      topic: 'feature',
      name: 'Asha',
      email: 'asha@example.test',
      subject: 'Dark theme',
      message: 'A high contrast theme, please.',
      website: '',
    });
  });

  it('keeps everything typed when sending fails, and offers another way', async () => {
    vi.mocked(sendContactMessage).mockRejectedValue(
      new ApiError(502, 'upstream_error', 'The message could not be sent.'),
    );
    write(/Report a bug/);
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The message could not be sent.');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue(
      'A high contrast theme, please.',
    );
    expect(screen.getByRole('link', { name: 'Open in my email app' })).toHaveAttribute(
      'href',
      'mailto:business.imshubh@gmail.com?subject=SnipSpaces%3A%20Bug%20report%3A%20Dark%20theme&body=A%20high%20contrast%20theme%2C%20please.',
    );
  });

  it('keeps the draft when the topic is changed', () => {
    write(/Report a bug/);
    fireEvent.click(screen.getByRole('button', { name: /Privacy or abuse/ }));
    expect(screen.getByRole('textbox', { name: 'Subject' })).toHaveValue('Dark theme');
  });
});
