import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { dialogs, useDialogs } from '@/stores/dialogs';
import { DialogHost } from './DialogHost';

const finding = {
  filename: 'a.env',
  ruleId: 'github-token',
  label: 'GitHub token',
  confidence: 'high' as const,
  line: 3,
  preview: 'ghp_…',
  hash: 'h1',
};

beforeEach(() => {
  useDialogs.setState({ current: null });
});

describe('secret warning', () => {
  it('focuses Cancel and lists type, file and line', async () => {
    render(<DialogHost />);
    let answer: boolean | undefined;
    act(() => {
      void dialogs
        .secrets({ gistTitle: 'Env', isPublic: false, findings: [finding] })
        .then((v) => (answer = v));
    });
    const dialog = screen.getByRole('dialog', { name: 'Possible secret in this gist' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(dialog).toHaveTextContent('GitHub token a.env, line 3 (ghp_…)');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await act(() => Promise.resolve());
    expect(answer).toBe(false);
  });

  it('needs an acknowledgement before saving a secret to a public gist', () => {
    render(<DialogHost />);
    act(() => {
      void dialogs.secrets({ gistTitle: 'Env', isPublic: true, findings: [finding] });
    });
    const save = screen.getByRole('button', { name: 'Save Anyway' });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(save).toBeEnabled();
  });
});

describe('dialog store', () => {
  it('answers a replaced dialog as cancelled instead of leaving it waiting', async () => {
    render(<DialogHost />);
    let first: boolean | undefined;
    act(() => {
      void dialogs
        .confirm({ title: 'One', message: 'm', confirmLabel: 'OK', danger: false })
        .then((v) => (first = v));
    });
    act(() => {
      void dialogs.confirm({ title: 'Two', message: 'm', confirmLabel: 'OK', danger: false });
    });
    await act(() => Promise.resolve());
    expect(first).toBe(false);
    expect(screen.getByRole('dialog', { name: 'Two' })).toBeInTheDocument();
  });
});
