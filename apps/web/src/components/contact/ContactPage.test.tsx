import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ContactPage } from './ContactPage';
import { LINKS } from './profile';

describe('ContactPage', () => {
  it('names the developer and offers email, with a subject for each topic', () => {
    render(<ContactPage />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Shubhashish Chakraborty' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Email me' })).toHaveAttribute(
      'href',
      'mailto:business.imshubh@gmail.com?subject=Hello%20from%20SnipSpaces',
    );
    expect(screen.getByRole('link', { name: /Report a bug/ })).toHaveAttribute(
      'href',
      'mailto:business.imshubh@gmail.com?subject=SnipSpaces%3A%20bug%20report',
    );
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
});
