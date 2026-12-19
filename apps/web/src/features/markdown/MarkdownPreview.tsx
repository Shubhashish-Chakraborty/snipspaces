/**
 * Markdown preview (default export: loaded with React.lazy). Rendering is sanitized: raw HTML is
 * shown as text, never executed, and no image or other resource is fetched from third parties
 * (the CSP blocks them anyway); images appear as links the user can choose to open.
 */
import { useEffect, useRef } from 'react';
import Markdown, { type Components } from 'react-markdown';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { Codicon } from '@/components/ui/Codicon';

const isWebLink = (url: string) => /^(https?:\/\/|mailto:)/i.test(url);

const components: Components = {
  a: ({ href, children }) =>
    href !== undefined && isWebLink(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      // Relative and in-page links have nowhere to go inside the app.
      <span className="underline decoration-dotted">{children}</span>
    ),
  img: ({ src, alt }) => (
    <span className="inline-flex items-center gap-1 border border-border px-1 text-muted">
      <Codicon name="file-media" />
      {typeof src === 'string' && isWebLink(src) ? (
        <a href={src} target="_blank" rel="noopener noreferrer">
          {alt ? `Image: ${alt}` : 'Image'} (opens in a new tab)
        </a>
      ) : (
        <span>{alt ? `Image: ${alt}` : 'Image'} (not shown)</span>
      )}
    </span>
  ),
  input: ({ checked }) => (
    <input
      type="checkbox"
      checked={checked ?? false}
      disabled
      aria-label={checked ? 'Done' : 'Not done'}
    />
  ),
  // Long code lines scroll; keyboard users must be able to reach them.
  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  table: ({ children }) => (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="overflow-x-auto" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
};

export default function MarkdownPreview({ content }: { content: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // So the arrow and page keys scroll it right away. Never takes focus from something that has it.
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={ref}
      role="region"
      aria-label="Markdown preview"
      tabIndex={0}
      className="markdown-body h-full overflow-auto px-6 py-4"
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={components}
      >
        {content}
      </Markdown>
    </div>
  );
}
