import { create } from 'zustand';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  action?: { label: string; run: () => void };
}

interface ToastState {
  toasts: Toast[];
  show: (toast: Omit<Toast, 'id'>) => number;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  show(toast) {
    const id = nextId++;
    set({ toasts: [...get().toasts.slice(-3), { ...toast, id }] });
    const ttl = toast.kind === 'error' ? 10_000 : toast.action ? 8_000 : 4_000;
    setTimeout(() => get().dismiss(id), ttl);
    return id;
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));

export const toast = {
  info: (message: string, action?: Toast['action']) =>
    useToasts.getState().show({ kind: 'info', message, ...(action ? { action } : {}) }),
  success: (message: string, action?: Toast['action']) =>
    useToasts.getState().show({ kind: 'success', message, ...(action ? { action } : {}) }),
  error: (message: string, action?: Toast['action']) =>
    useToasts.getState().show({ kind: 'error', message, ...(action ? { action } : {}) }),
};
