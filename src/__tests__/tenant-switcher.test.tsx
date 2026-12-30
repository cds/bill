// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantSwitcher } from '@/components/layout/tenant-switcher';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock('@/app/actions/tenant-selection', () => ({
  selectActiveTenant: vi.fn(async () => ({ success: true })),
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn() },
}));

describe('TenantSwitcher', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
      configurable: true,
      value: true,
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('displays the selected tenant name instead of its UUID', () => {
    const tenantUuid = '550e8400-e29b-41d4-a716-446655440000';

    act(() => {
      root.render(
        <TenantSwitcher
          tenants={[
            { id: tenantUuid, name: 'Eatera Foods HQ' },
            { id: '660e8400-e29b-41d4-a716-446655440001', name: 'Surat Branch' },
          ]}
          selectedTenantId={tenantUuid}
        />,
      );
    });

    const trigger = container.querySelector('[aria-label="Switch tenant"]');
    expect(trigger?.textContent).toContain('Eatera Foods HQ');
    expect(trigger?.textContent).not.toContain(tenantUuid);
  });
});
