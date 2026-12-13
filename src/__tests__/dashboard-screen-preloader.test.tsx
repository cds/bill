// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DashboardScreenPreloader,
  DashboardScreenFrame,
  useOfflineScreenMode,
} from '@/components/powersync/dashboard-screen-preloader';
import { setSyncMode } from '@/lib/powersync/sync-mode';

const mockUseSyncStream = vi.hoisted(() => vi.fn());
const mockRouter = vi.hoisted(() => ({ prefetch: vi.fn() }));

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
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ active: {} }) },
    });
    Object.defineProperty(window, 'caches', {
      configurable: true,
      value: { open: vi.fn(async () => ({ match: vi.fn(async () => new Response('offline app')) })) },
    });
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

  it('checks the tenant stream and actual offline app cache while showing download progress', async () => {
    mockUseSyncStream.mockReturnValue({
      progress: { downloadedFraction: 0.42 },
      subscription: { hasSynced: false },
    });

    await act(async () => {
      root.render(<DashboardScreenPreloader tenantId="tenant-a" />);
      await new Promise((resolve) => window.setTimeout(resolve, 1));
    });

    expect(mockUseSyncStream).toHaveBeenCalledWith({
      name: 'tenant_data',
      parameters: { tenant_id: 'tenant-a' },
    });
    expect(container.textContent).toContain('Preparing tenant data');
    expect(container.querySelector('[aria-label="Preparing offline app shell"]')?.getAttribute('aria-valuenow')).toBe('100');
    expect(container.querySelector('[aria-label="Preparing tenant data for offline use"]')?.getAttribute('aria-valuenow')).toBe('42');
  });

  it('distinguishes online, local-only, and network-offline UI modes', async () => {
    function ModeCheck() {
      return <p>{useOfflineScreenMode() ? 'offline mode' : 'online mode'}</p>;
    }

    setSyncMode('online');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => root.render(<ModeCheck />));
    expect(container.textContent).toBe('online mode');

    setSyncMode('local');
    await act(async () => root.render(<ModeCheck />));
    expect(container.textContent).toBe('offline mode');

    setSyncMode('online');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    await act(async () => root.render(<ModeCheck />));
    expect(container.textContent).toBe('offline mode');
  });

  it('applies the grey screen frame only in offline mode', async () => {
    mockUseSyncStream.mockReturnValue({
      progress: null,
      subscription: { hasSynced: false },
    });

    setSyncMode('online');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => {
      root.render(<DashboardScreenFrame tenantId="tenant-a"><p>Screen</p></DashboardScreenFrame>);
    });
    expect(container.querySelector('[data-offline-mode]')?.getAttribute('data-offline-mode')).toBe('false');
    expect(document.body.dataset.offlineMode).toBe('false');

    setSyncMode('local');
    await act(async () => {
      root.render(<DashboardScreenFrame tenantId="tenant-a"><p>Screen</p></DashboardScreenFrame>);
    });
    expect(container.querySelector('[data-offline-mode]')?.getAttribute('data-offline-mode')).toBe('true');
    expect(document.body.dataset.offlineMode).toBe('true');
  });

  it('shows the ready state only after data and the cached offline app shell are ready', async () => {
    mockUseSyncStream.mockReturnValue({
      progress: null,
      subscription: { hasSynced: true },
    });

    await act(async () => {
      root.render(<DashboardScreenPreloader tenantId="tenant-a" />);
      await new Promise((resolve) => window.setTimeout(resolve, 10));
    });

    expect(container.textContent).toContain('Offline core screens and tenant data are ready');
    expect(mockRouter.prefetch).toHaveBeenCalledWith('/');
    expect(mockRouter.prefetch).toHaveBeenCalledWith('/reports/expenses');
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });

  it('does not claim it can prepare an uncached shell while offline', async () => {
    mockUseSyncStream.mockReturnValue({
      progress: null,
      subscription: { hasSynced: false },
    });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    Object.defineProperty(window, 'caches', {
      configurable: true,
      value: { open: vi.fn(async () => ({ match: vi.fn(async () => undefined) })) },
    });

    await act(async () => {
      root.render(<DashboardScreenPreloader tenantId="tenant-a" />);
      await new Promise((resolve) => window.setTimeout(resolve, 1));
    });

    expect(container.textContent).toContain('The offline app shell is not cached on this device.');
    expect(container.textContent).not.toContain('Offline core screens and tenant data are ready');
  });
});