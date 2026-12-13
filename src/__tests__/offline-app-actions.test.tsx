// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineAppActions } from '@/components/powersync/offline-app-actions';

vi.mock('@/components/powersync/sync-mode-toggle', () => ({
  SyncModeToggle: () => <button type="button">Sync mode: Local</button>,
}));

const { mockSetSyncMode } = vi.hoisted(() => ({ mockSetSyncMode: vi.fn() }));

vi.mock('@/lib/powersync/sync-mode', () => ({
  setSyncMode: mockSetSyncMode,
}));

describe('offline app actions', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockSetSyncMode.mockClear();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('shows network state and reveals online navigation after connectivity returns', async () => {
    await act(async () => root.render(<OfflineAppActions />));

    expect(container.textContent).toContain('Offline');
    expect(container.querySelector('a[href="/"]')).toBeNull();

    await act(async () => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
      window.dispatchEvent(new Event('online'));
    });

    const onlineLink = container.querySelector('a[href="/"]');
    expect(container.textContent).toContain('Online');
    expect(onlineLink?.textContent).toBe('Go to online app');
    expect(container.textContent).toContain('Sync mode: Local');

    await act(async () => {
      onlineLink?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    expect(mockSetSyncMode).toHaveBeenCalledWith('online');
  });
});
