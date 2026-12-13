// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncModeToggle } from '@/components/powersync/sync-mode-toggle';
import { SupabasePowerSyncConnector } from '@/lib/powersync/connector';
import { getSyncMode, setSyncMode } from '@/lib/powersync/sync-mode';

const { mockConnect, mockDisconnect, mockGetCrudBatch, mockUseStatus } = vi.hoisted(() => ({
  mockConnect: vi.fn().mockResolvedValue(undefined),
  mockDisconnect: vi.fn().mockResolvedValue(undefined),
  mockGetCrudBatch: vi.fn().mockResolvedValue(null),
  mockUseStatus: vi.fn(),
}));

vi.mock('@powersync/react', () => ({
  usePowerSync: () => ({
    connect: mockConnect,
    disconnect: mockDisconnect,
    getCrudBatch: mockGetCrudBatch,
  }),
  useStatus: () => mockUseStatus(),
}));

describe('sync mode toggle', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    setSyncMode('local');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    mockUseStatus.mockReturnValue({
      connected: false,
      connecting: false,
      downloading: false,
      uploading: false,
      hasSynced: true,
    });
    mockGetCrudBatch.mockResolvedValue({
      crud: [{ id: 'offline-invoice', op: 'PUT', table: 'offline_invoices' }],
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

  it('lets the user switch to online mode when connectivity returns with a queued offline invoice', async () => {
    await act(async () => root.render(<SyncModeToggle />));

    const toggle = container.querySelector('button[role="switch"]') as HTMLButtonElement;
    expect(toggle.textContent).toContain('Sync mode: Local');
    expect(toggle.disabled).toBe(true);

    await act(async () => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
      window.dispatchEvent(new Event('online'));
    });

    expect(toggle.disabled).toBe(false);
    await act(async () => toggle.click());

    expect(getSyncMode()).toBe('online');
    expect(mockConnect).toHaveBeenCalledWith(expect.any(SupabasePowerSyncConnector));
    expect(container.textContent).toContain('Sync mode: Online');
    expect(container.textContent).toContain('1');
    expect(document.body.textContent).not.toContain('Switch to Local-only mode?');
  });
});
