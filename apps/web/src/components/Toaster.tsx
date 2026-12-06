import { useToasts } from '@/stores/toasts';
import { Codicon } from './ui/Codicon';

const ICON = { info: 'info', success: 'check', error: 'error' } as const;

/** Notifications, bottom right, announced politely (errors assertively). */
export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed right-3 bottom-8 z-50 flex w-[360px] flex-col gap-2">
      <div aria-live="polite" className="contents">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex items-start gap-2 border border-menu-border bg-menu px-3 py-2 text-menu-fg shadow-lg"
          >
            <Codicon
              name={ICON[t.kind]}
              className={t.kind === 'error' ? 'mt-0.5 text-error' : 'mt-0.5 text-link'}
            />
            <p className="flex-1">{t.message}</p>
            {t.action && (
              <button
                type="button"
                className="shrink-0 bg-button px-2 py-0.5 text-button-fg hover:bg-button-hover"
                onClick={() => {
                  t.action?.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss notification"
              className="shrink-0 text-muted hover:text-menu-fg"
              onClick={() => dismiss(t.id)}
            >
              <Codicon name="close" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
