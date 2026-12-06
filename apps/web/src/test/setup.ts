import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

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

afterEach(() => {
  cleanup();
  localStorage.clear();
});
