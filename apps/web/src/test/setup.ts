import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// jsdom has no layout engine: give layout-dependent libraries (resizable panels) a no-op observer.
class ResizeObserverStub {
  observe(): void {
    // no-op: jsdom never resizes
  }
  unobserve(): void {
    // no-op
  }
  disconnect(): void {
    // no-op
  }
}
if (!('ResizeObserver' in globalThis))
  Object.assign(globalThis, { ResizeObserver: ResizeObserverStub });

// jsdom lacks modal dialogs and scrolling; opening, closing and a no-op are enough for tests.
if (!('showModal' in HTMLDialogElement.prototype)) {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
}
if (!('scrollIntoView' in Element.prototype)) {
  Object.assign(Element.prototype, { scrollIntoView: () => undefined });
}

// Without layout, the virtualizer measures a 0 px viewport and renders no rows. Component tests
// assert on content, so render every row; real virtualization is exercised by the e2e suite.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (options: { count: number; estimateSize: (index: number) => number }) => {
    const items = Array.from({ length: options.count }, (_, index) => {
      const size = options.estimateSize(index);
      return { index, key: index, start: index * size, end: (index + 1) * size, size, lane: 0 };
    });
    return {
      getVirtualItems: () => items,
      getTotalSize: () => items.reduce((sum, item) => sum + item.size, 0),
      scrollToIndex: () => undefined,
    };
  },
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
});
