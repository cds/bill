// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardScreenPreloader } from '@/components/powersync/dashboard-screen-preloader';
import { setSyncMode } from '@/lib/powersync/sync-mode';

const mockUseSyncStream = vi.hoisted(() => vi.fn());

vi.mock('@powersync/react', () => ({
  useSyncStream: (...args: unknown[]) => mockUseSyncStream(...args),
  useStatus: () => ({ downloadError: undefined }),
}));

describe('dashboard offline screen preloader', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
      configurable: true,
      value: true,
    });
    localStorage.clear();
    setSyncMode('online');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('subscribes to tenant data and shows real download progress', async () => {
    mockUseSyncStream.mockReturnValue({
      progress: { downloadedFraction: 0.42 },
      subscription: { hasSynced: false },
    });

    await act(async () => root.render(<DashboardScreenPreloader tenantId="tenant-a" />));

    expect(mockUseSyncStream).toHaveBeenCalledWith({
      name: 'tenant_data',
      parameters: { tenant_id: 'tenant-a' },
    });
    expect(container.textContent).toContain('Preparing offline screens… 42%');
    expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('42');
  });

  it('hides the progress bar after the tenant stream has synced', async () => {
    mockUseSyncStream.mockReturnValue({
      progress: null,
      subscription: { hasSynced: true },
    });

    await act(async () => root.render(<DashboardScreenPreloader tenantId="tenant-a" />));

    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  });
});