/**
 * Promise-based dialogs: `await dialogs.confirm(...)` resolves when the user answers.
 * Rendered by components/dialogs/DialogHost.tsx with native <dialog> elements.
 */
import { create } from 'zustand';
import type { SecretReport } from '@/lib/sync/secret-gate';

export interface CreateGistResult {
  description: string;
  filename: string;
  public: boolean;
}

export type DialogRequest =
  | {
      kind: 'create-gist';
      /** Existing folders, offered as suggestions. */
      folders: string[];
      resolve: (value: CreateGistResult | null) => void;
    }
  | {
      kind: 'describe';
      folder: string;
      text: string;
      folders: string[];
      resolve: (value: { folder: string; text: string } | null) => void;
    }
  | {
      kind: 'prompt';
      title: string;
      label: string;
      initial: string;
      confirmLabel: string;
      validate?: (value: string) => string | null;
      /** Select only this part of the initial value (e.g. the name without the extension). */
      selection?: [number, number];
      /** Offered as autocomplete suggestions. */
      suggestions?: string[];
      resolve: (value: string | null) => void;
    }
  | {
      kind: 'confirm';
      title: string;
      message: string;
      /** Listed under the message (file names). */
      details?: string[];
      confirmLabel: string;
      danger: boolean;
      /** A checkbox that must be ticked before confirming. */
      acknowledge?: string;
      resolve: (value: boolean) => void;
    }
  | {
      kind: 'secrets';
      gistTitle: string;
      isPublic: boolean;
      findings: SecretReport[];
      /** True: save anyway. */
      resolve: (value: boolean) => void;
    };

interface DialogState {
  current: DialogRequest | null;
  open: (request: DialogRequest) => void;
  close: () => void;
}

/** Answers a dialog as "cancelled" (used when another dialog has to replace it). */
function cancel(request: DialogRequest): void {
  if (request.kind === 'confirm' || request.kind === 'secrets') request.resolve(false);
  else request.resolve(null);
}

export const useDialogs = create<DialogState>()((set, get) => ({
  current: null,
  open(request) {
    const { current } = get();
    set({ current: request });
    if (current) cancel(current); // never leave an earlier caller waiting forever
  },
  close: () => set({ current: null }),
}));

type Without<T, K extends string> = T extends unknown ? Omit<T, K | 'resolve'> : never;
type Request<K extends DialogRequest['kind']> = Without<
  Extract<DialogRequest, { kind: K }>,
  'kind'
>;

function ask<K extends DialogRequest['kind'], R>(kind: K, request: Request<K>): Promise<R> {
  return new Promise<R>((resolve) => {
    useDialogs.getState().open({ ...request, kind, resolve } as unknown as DialogRequest);
  });
}

export const dialogs = {
  createGist: (request: Request<'create-gist'>) =>
    ask<'create-gist', CreateGistResult | null>('create-gist', request),
  describe: (request: Request<'describe'>) =>
    ask<'describe', { folder: string; text: string } | null>('describe', request),
  prompt: (request: Request<'prompt'>) => ask<'prompt', string | null>('prompt', request),
  confirm: (request: Request<'confirm'>) => ask<'confirm', boolean>('confirm', request),
  secrets: (request: Request<'secrets'>) => ask<'secrets', boolean>('secrets', request),
};
