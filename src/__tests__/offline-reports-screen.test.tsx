// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineReportsScreen } from '@/components/reports/offline-reports-screen';

const mockOfflineReports = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/components/powersync/dashboard-tenant-shell', () => ({
  DashboardTenantShell: ({ children }: { children: (tenantId: string) => React.ReactNode }) =>
    children('tenant-a'),
}));

vi.mock('@/components/reports/offline-reports', () => ({
  OfflineReports: (props: unknown) => {
    mockOfflineReports(props);
    return <div>Offline report screen</div>;
  },
}));

describe('offline reports screen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
      configurable: true,
      value: true,
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it.each(['sales', 'stock', 'parties', 'expenses'] as const)(
    'opens the %s report from local tenant data',
    async (reportType) => {
      await act(async () => {
        root.render(
          <OfflineReportsScreen
            initialTenantId="tenant-a"
            reportType={reportType}
          />,
        );
      });

      expect(container.textContent).toContain('Offline report screen');
      expect(mockOfflineReports).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-a',
          reportType,
        }),
      );
    },
  );
});
