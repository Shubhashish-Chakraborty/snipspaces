import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoginScreen } from './LoginScreen';

describe('LoginScreen', () => {
  it('shows the wordmark, one sign-in action, and exactly what access is requested', () => {
    render(<LoginScreen />);
    expect(screen.getByRole('heading', { level: 1, name: 'SnipSpaces' })).toBeInTheDocument();
    const button = screen.getByRole('link', { name: 'Continue with GitHub' });
    expect(button).toHaveAttribute('href', '/api/auth/login');
    expect(screen.getByText(/read and write your gists\. No repositories\./)).toBeInTheDocument();
    expect(
      screen.getByText('Your gists stay on GitHub. SnipSpaces stores none of them on a server.'),
    ).toBeInTheDocument();
  });

  it('links to Privacy and Terms and states non-affiliation', () => {
    render(<LoginScreen />);
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(
      screen.getByText('SnipSpaces is not affiliated with GitHub or Microsoft.'),
    ).toBeInTheDocument();
  });

  it('announces sign-in errors as alerts', () => {
    render(<LoginScreen error="Sign-in was cancelled on GitHub. Nothing was shared." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in was cancelled');
  });

  it('never uses the forbidden product names', () => {
    const { container } = render(<LoginScreen error="x" notice="y" />);
    expect(container.textContent).not.toMatch(/VS Code|Visual Studio Code/);
  });
});
