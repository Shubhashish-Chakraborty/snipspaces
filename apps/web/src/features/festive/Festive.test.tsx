import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logo } from '@/components/ui/Logo';
import { Festive } from './Festive';
import { useFestive } from './festive-store';
import { festiveSeason } from './season';

// The drawing itself needs a real canvas (the browser tests cover it); here only what is mounted.
vi.mock('./effects', () => ({
  startSnow: () => () => undefined,
  startConfetti: () => () => undefined,
}));

const christmas = festiveSeason(new Date(2026, 11, 24, 12))!;
const eve = festiveSeason(new Date(2026, 11, 31, 12))!;

function setSeason(season: typeof christmas | null) {
  useFestive.setState({ season, closed: false });
}

function reducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduce'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe('Festive', () => {
  it('shows nothing outside the season', () => {
    setSeason(null);
    const { container } = render(<Festive />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the greeting, lights and snow in the season', () => {
    setSeason(christmas);
    render(<Festive />);
    expect(screen.getByRole('region', { name: 'Season’s greeting' })).toHaveTextContent(
      'Merry Christmas, and happy coding! - Shubhashish',
    );
    expect(screen.getByTestId('festive-lights')).toBeInTheDocument();
    expect(screen.getByTestId('festive-snow')).toBeInTheDocument();
    expect(screen.queryByTestId('festive-confetti')).not.toBeInTheDocument();
  });

  it('adds confetti on New Year’s Eve', () => {
    setSeason(eve);
    render(<Festive />);
    expect(screen.getByTestId('festive-confetti')).toBeInTheDocument();
  });

  it('keeps the greeting but drops snow and confetti when the system asks for less motion', () => {
    reducedMotion(true);
    setSeason(eve);
    render(<Festive />);
    expect(screen.getByRole('region', { name: 'Season’s greeting' })).toBeInTheDocument();
    expect(screen.queryByTestId('festive-snow')).not.toBeInTheDocument();
    expect(screen.queryByTestId('festive-confetti')).not.toBeInTheDocument();
  });

  it('closes only the greeting, and saves nothing in the browser', async () => {
    setSeason(christmas);
    render(<Festive />);
    await userEvent.click(screen.getByRole('button', { name: 'Close greeting' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Season’s greeting' })).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('festive-lights')).toBeInTheDocument();
    expect(screen.getByTestId('festive-snow')).toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });

  it('shows the greeting again on the next visit', () => {
    setSeason(christmas);
    const first = render(<Festive />);
    useFestive.getState().close();
    first.unmount();
    // A reload starts a new page with the store at its start.
    useFestive.setState({ season: christmas, closed: false });
    render(<Festive />);
    expect(screen.getByRole('region', { name: 'Season’s greeting' })).toBeInTheDocument();
  });

  it('lifts the greeting away at once under reduced motion', async () => {
    reducedMotion(true);
    setSeason(christmas);
    render(<Festive />);
    await userEvent.click(screen.getByRole('button', { name: 'Close greeting' }));
    expect(screen.queryByRole('region', { name: 'Season’s greeting' })).not.toBeInTheDocument();
  });
});

describe('Logo hat', () => {
  it('sits on the logo only where asked, and only in the season', () => {
    setSeason(christmas);
    const { rerender } = render(<Logo size={64} festive />);
    expect(screen.getByTestId('festive-hat')).toBeInTheDocument();
    rerender(<Logo size={64} />);
    expect(screen.queryByTestId('festive-hat')).not.toBeInTheDocument();
    setSeason(christmas);
    useFestive.setState({ closed: true });
    rerender(<Logo size={64} festive />);
    expect(screen.getByTestId('festive-hat')).toBeInTheDocument();
    setSeason(null);
    rerender(<Logo size={64} festive />);
    expect(screen.queryByTestId('festive-hat')).not.toBeInTheDocument();
  });
});
