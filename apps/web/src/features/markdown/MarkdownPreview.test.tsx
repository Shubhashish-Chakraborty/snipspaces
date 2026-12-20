import { fireEvent, render, screen } from '@testing-library/react';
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

  it('never creates scripts, event handlers, frames, unsafe links or unasked outside images', () => {
    const { container } = render(<MarkdownPreview content={HOSTILE} />);
    expect(container.querySelector('script, iframe, img, [onerror]')).toBeNull();
    for (const link of container.querySelectorAll('a')) {
      expect(link.getAttribute('href')).toMatch(/^https?:|^mailto:/);
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    expect(
      screen.getByRole('button', { name: 'Load image from evil.example: tracker' }),
    ).toBeInTheDocument();
  });

  it('drops other ways of loading something, and styling', () => {
    const { container } = render(
      <MarkdownPreview
        content={[
          '<picture><source srcset="https://evil.example/a.png"><img src="https://evil.example/b.png"></picture>',
          '<video src="https://evil.example/v.mp4"></video>',
          '<style>body { display: none }</style>',
          '<div style="background: url(https://evil.example/c.png)">text</div>',
        ].join('\n\n')}
      />,
    );
    expect(container.querySelector('source, video, style, [style], img')).toBeNull();
    expect(screen.getByText('text')).toBeInTheDocument();
  });

  it('shows an image GitHub hosts, written as the HTML GitHub pastes', () => {
    render(
      <MarkdownPreview content='<img width="1241" height="501" alt="cats" src="https://gist.github.com/user-attachments/assets/9efeb048" />' />,
    );
    const image = screen.getByRole('img', { name: 'cats' });
    expect(image).toHaveAttribute(
      'src',
      'https://gist.github.com/user-attachments/assets/9efeb048',
    );
    expect(image).toHaveAttribute('width', '1241');
    expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
  });

  it('treats only real GitHub addresses as GitHub', () => {
    const { container } = render(
      <MarkdownPreview
        content={[
          '![a](https://raw.githubusercontent.com/u/r/main/a.png)',
          '![b](https://githubusercontent.com.evil.example/b.png)',
          '![c](https://github.com.evil.example/c.png)',
          '![d](http://github.com/d.png)',
          '![e](pictures/e.png)',
        ].join('\n\n')}
      />,
    );
    expect([...container.querySelectorAll('img')].map((i) => i.alt)).toEqual(['a']);
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('loads an image from another site only after a click', () => {
    render(<MarkdownPreview content="![chart](https://charts.example/x.png)" />);
    expect(screen.queryByRole('img', { name: 'chart' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load image from charts.example: chart' }));
    expect(screen.getByRole('img', { name: 'chart' })).toHaveAttribute(
      'src',
      'https://charts.example/x.png',
    );
  });

  it('never puts the load button inside a link (badges)', () => {
    const { container } = render(
      <MarkdownPreview content="[![build](https://badges.example/b.svg)](https://ci.example/run)" />,
    );
    expect(container.querySelector('a button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open link' })).toHaveAttribute(
      'href',
      'https://ci.example/run',
    );
    fireEvent.click(screen.getByRole('button'));
    expect(container.querySelector('a[href="https://ci.example/run"] img')).not.toBeNull();
  });

  it('says when an image cannot be loaded', () => {
    render(<MarkdownPreview content="![gone](https://github.com/x/gone.png)" />);
    fireEvent.error(screen.getByRole('img', { name: 'gone' }));
    expect(screen.getByText('Image could not be loaded: gone')).toBeInTheDocument();
  });

  it('keeps relative links as plain text', () => {
    render(<MarkdownPreview content="see [the other file](other.md)" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('the other file')).toBeInTheDocument();
  });
});
