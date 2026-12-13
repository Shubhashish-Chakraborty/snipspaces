import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import MarkdownPreview from './MarkdownPreview';

const HOSTILE = [
  '<script>window.pwned = 1</script>',
  '<img src=x onerror="window.pwned = 1">',
  '<iframe src="https://evil.example"></iframe>',
  '[click](javascript:window.pwned=1)',
  '[data](data:text/html;base64,PHNjcmlwdD4=)',
  '![tracker](https://evil.example/pixel.gif)',
  '<a href="javascript:window.pwned=1">raw</a>',
].join('\n\n');

describe('MarkdownPreview', () => {
  it('renders GitHub-style markdown', () => {
    render(
      <MarkdownPreview
        content={'# Title\n\n- [x] done\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n~~old~~'}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Title' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Done' })).toBeDisabled();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('old').tagName).toBe('DEL');
  });

  it('never creates scripts, event handlers, frames, unsafe links or remote images', () => {
    const { container } = render(<MarkdownPreview content={HOSTILE} />);
    expect(container.querySelector('script, iframe, img, [onerror]')).toBeNull();
    for (const link of container.querySelectorAll('a')) {
      expect(link.getAttribute('href')).toMatch(/^https?:|^mailto:/);
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    expect(screen.getByRole('link', { name: /Image: tracker/ })).toHaveAttribute(
      'href',
      'https://evil.example/pixel.gif',
    );
  });

  it('keeps relative links as plain text', () => {
    render(<MarkdownPreview content="see [the other file](other.md)" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('the other file')).toBeInTheDocument();
  });
});
