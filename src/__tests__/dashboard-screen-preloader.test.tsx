// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DashboardScreenPreloader,
  OFFLINE_PRELOAD_ROUTES,
} from '@/components/powersync/dashboard-screen-preloader';
import { setSyncMode } from '@/lib/powersync/sync-mode';

const mockUseSyncStream = vi.hoisted(() => vi.fn());
const mockRouter = vi.hoisted(() => ({ prefetch: vi.fn() }));
const mockPrefetch = mockRouter.prefetch;

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
}));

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
    expect(mockPrefetch).toHaveBeenCalledTimes(OFFLINE_PRELOAD_ROUTES.length);
    for (const route of OFFLINE_PRELOAD_ROUTES) {
      expect(mockPrefetch).toHaveBeenCalledWith(route);
    }
    expect(container.textContent).toContain('Preparing offline screens');
    expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).not.toBeNull();
  });

  it('shows the ready state after data and route preloading complete', async () => {
    mockUseSyncStream.mockReturnValue({
      progress: null,
      subscription: { hasSynced: true },
    });

    await act(async () => root.render(<DashboardScreenPreloader tenantId="tenant-a" />));

    expect(container.textContent).toContain('Offline screens ready');
    expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100');
  });
});