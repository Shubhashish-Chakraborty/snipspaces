/**
 * Promise-based dialogs: `await dialogs.confirm(...)` resolves when the user answers.
 * Rendered by components/dialogs/DialogHost.tsx with native <dialog> elements.
 */
import { create } from 'zustand';

export interface CreateGistResult {
  description: string;
  filename: string;
  public: boolean;
}

export type DialogRequest =
  | { kind: 'create-gist'; resolve: (value: CreateGistResult | null) => void }
  | {
      kind: 'prompt';
      title: string;
      label: string;
      initial: string;
      confirmLabel: string;
      validate?: (value: string) => string | null;
      /** Select only this part of the initial value (e.g. the name without the extension). */
      selection?: [number, number];
      resolve: (value: string | null) => void;
    }
  | {
      kind: 'confirm';
      title: string;
      message: string;
      confirmLabel: string;
      danger: boolean;
      resolve: (value: boolean) => void;
    }
  | {
      kind: 'conflict';
      gistTitle: string;
      resolve: (value: 'overwrite' | 'discard' | 'cancel') => void;
    };

interface DialogState {
  current: DialogRequest | null;
  open: (request: DialogRequest) => void;
  close: () => void;
}

export const useDialogs = create<DialogState>()((set) => ({
  current: null,
  open: (request) => set({ current: request }),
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
  createGist: () => ask<'create-gist', CreateGistResult | null>('create-gist', {}),
  prompt: (request: Request<'prompt'>) => ask<'prompt', string | null>('prompt', request),
  confirm: (request: Request<'confirm'>) => ask<'confirm', boolean>('confirm', request),
  conflict: (request: Request<'conflict'>) =>
    ask<'conflict', 'overwrite' | 'discard' | 'cancel'>('conflict', request),
};
