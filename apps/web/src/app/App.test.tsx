import 'fake-indexeddb/auto';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { useSessionStore } from '@/stores/session';
import { App } from './App';

const SECRET_GIST = {
  id: 'aaaa1111',
  description: 'Work/Infra/Nginx config - notes #ops',
  public: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-02-01T00:00:00Z',
  html_url: 'https://gist.github.com/u/aaaa1111',
  files: {
    'nginx.conf': {
      filename: 'nginx.conf',
      raw_url: 'https://gist.githubusercontent.com/u/aaaa1111/raw/x/nginx.conf',
      size: 10,
    },
  },
};
const PUBLIC_GIST = { ...SECRET_GIST, id: 'bbbb2222', description: '', public: true };

function routeFetch(routes: Record<string, unknown>) {
  // Most specific prefix wins (e.g. /api/github/gists/starred before /api/github/gists).
  const keys = Object.keys(routes).sort((a, b) => b.length - a.length);
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const key = keys.find((k) => url.startsWith(k));
      if (!key) return Promise.resolve(new Response('{}', { status: 404 }));
      return Promise.resolve(
        new Response(JSON.stringify(routes[key]), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'x-ratelimit-limit': '5000',
            'x-ratelimit-remaining': '4873',
            'x-ratelimit-reset': '1900000000',
          },
        }),
      );
    }),
  );
}

function renderApp() {
  return render(
    <TooltipProvider>
      <App />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  useSessionStore.setState({ state: { status: 'loading' } });
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('shows the login screen when signed out', async () => {
    routeFetch({ '/api/auth/session': { authenticated: false } });
    renderApp();
    expect(await screen.findByRole('link', { name: 'Continue with GitHub' })).toBeInTheDocument();
  });

  it('shows a friendly message for ?auth_error and removes it from the URL', async () => {
    window.history.replaceState(null, '', '/?auth_error=access_denied');
    routeFetch({ '/api/auth/session': { authenticated: false } });
    renderApp();
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in was cancelled on GitHub');
    expect(window.location.search).toBe('');
  });

  it('shows the workbench with the gist tree, folders from descriptions and honest visibility labels', async () => {
    routeFetch({
      '/api/auth/session': {
        authenticated: true,
        user: { login: 'mock-user', name: 'Mock User', avatarUrl: null },
      },
      '/api/github/gists/starred': [],
      '/api/github/gists': [SECRET_GIST, PUBLIC_GIST],
    });
    renderApp();
    const tree = await screen.findByRole('tree', { name: 'Gists' });
    // Virtual folder from "Work/Infra/Nginx config - notes #ops"; empty description → first filename.
    expect(await screen.findByRole('treeitem', { name: /Work/ })).toBeInTheDocument();
    expect(screen.getByRole('treeitem', { name: /nginx\.conf/ })).toBeInTheDocument();
    expect(
      within(tree).getByRole('img', { name: 'Public: visible to everyone and searchable.' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter gists' }), {
      target: { value: 'nginx config' },
    });
    expect(await within(tree).findByText('Nginx config')).toBeInTheDocument();
    expect(
      within(tree).getByRole('img', {
        name: 'Secret: anyone with the link can view. Not private.',
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText('API 4,873/5,000')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Explorer' })).toHaveAttribute('aria-selected', 'true');
  });

  it.each([
    ['/privacy', 'Privacy Policy'],
    ['/terms', 'Terms of Service'],
    ['/cookies', 'Cookies'],
    ['/licenses', 'Licenses'],
  ])('shows %s to anyone, without signing in', (path, title) => {
    window.history.replaceState(null, '', path);
    renderApp();
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute(
      'href',
      'mailto:business.imshubh@gmail.com',
    );
  });
});
