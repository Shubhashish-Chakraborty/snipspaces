/**
 * Markdown preview (default export: loaded with React.lazy). Raw HTML is rendered like GitHub does,
 * through a sanitizer: no scripts, handlers, frames or styles. The only thing that loads from
 * elsewhere is an image, and only as images.ts allows.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Markdown, { type Components, type ExtraProps } from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { Codicon } from '@/components/ui/Codicon';
import { parseImageUrl, useImageConsent, waitsForClick } from './images';

// <picture> and <source> would load files past the image rules; the <img> inside them stays.
const SCHEMA = {
  ...defaultSchema,
  tagNames: (defaultSchema.tagNames ?? []).filter((t) => t !== 'picture' && t !== 'source'),
};

const isWebLink = (url: string) => /^(https?:\/\/|mailto:)/i.test(url);

type Node = NonNullable<ExtraProps['node']>;

/** The addresses of the images inside an element. */
function imagesIn(node: Node): string[] {
  return node.children.flatMap((child) => {
    if (child.type !== 'element') return [];
    const src = child.tagName === 'img' ? child.properties.src : undefined;
    return typeof src === 'string' ? [src] : imagesIn(child);
  });
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function PreviewLink({ href, children, node }: React.ComponentProps<'a'> & ExtraProps) {
  const sources = node ? imagesIn(node) : [];
  // A "load" button may not sit inside a link, so the link moves beside it until then.
  const gated = useImageConsent((s) => sources.some((src) => waitsForClick(src, s.allowed)));
  if (href === undefined || !isWebLink(href)) {
    // Relative and in-page links have nowhere to go inside the app.
    return <span className="underline decoration-dotted">{children}</span>;
  }
  if (!gated) return <ExternalLink href={href}>{children}</ExternalLink>;
  return (
    <span>
      {children} <ExternalLink href={href}>Open link</ExternalLink>
    </span>
  );
}

function Placeholder({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 border border-border px-1 text-muted">
      <Codicon name="file-media" />
      {children}
    </span>
  );
}

function PreviewImage({ src, alt, width, height }: React.ComponentProps<'img'>) {
  const address = typeof src === 'string' ? src : '';
  const allow = useImageConsent((s) => s.allow);
  const gated = useImageConsent((s) => waitsForClick(address, s.allowed));
  const [failed, setFailed] = useState(false);
  const label = alt ? `: ${alt}` : '';
  const url = parseImageUrl(address);

  if (!url) return <Placeholder>Image not shown{label}</Placeholder>;
  if (failed) return <Placeholder>Image could not be loaded{label}</Placeholder>;
  if (gated) {
    return (
      <Placeholder>
        <button type="button" className="text-link underline" onClick={() => allow(address)}>
          Load image from {url.hostname}
          {label}
        </button>
      </Placeholder>
    );
  }
  return (
    <img
      src={address}
      alt={alt ?? ''}
      width={width}
      height={height}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

const components: Components = {
  a: PreviewLink,
  // Keyed by address: a changed address starts again.
  img: ({ node: _node, ...props }) => <PreviewImage key={String(props.src)} {...props} />,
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
        rehypePlugins={[rehypeRaw, [rehypeSanitize, SCHEMA]]}
        components={components}
      >
        {content}
      </Markdown>
    </div>
  );
}
