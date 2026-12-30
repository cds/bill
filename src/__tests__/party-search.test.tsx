// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePowerSyncOrNull, useQuery } from '@powersync/react';
import { PartySearch } from '@/components/parties/party-search';
import { savePartyLocally } from '@/lib/powersync/party-writes';

const mockUseMediaQuery = vi.hoisted(() => vi.fn(() => false));
const mockIsOfflineMode = vi.hoisted(() => vi.fn(() => false));

vi.mock('@powersync/react', () => ({
  useQuery: vi.fn(),
  usePowerSyncOrNull: vi.fn(),
}));

vi.mock('@/hooks/use-media-query', () => ({
  useMediaQuery: mockUseMediaQuery,
}));

vi.mock('@/components/powersync/dashboard-screen-preloader', () => ({
  useOfflineScreenMode: mockIsOfflineMode,
}));

vi.mock('@/lib/powersync/party-writes', () => ({
  savePartyLocally: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <>{children}</> : null),
  SheetClose: ({ children, render }: { children?: React.ReactNode; render?: React.ReactElement }) =>
    render ? <>{render}{children}</> : <button type="button">{children}</button>,
  SheetContent: ({ children, showCloseButton, ...props }: React.ComponentProps<'div'> & { showCloseButton?: boolean }) => {
    void showCloseButton;
    return <div data-testid="sheet-content" {...props}>{children}</div>;
  },
  SheetHeader: ({ children, ...props }: React.ComponentProps<'div'>) => <div {...props}>{children}</div>,
  SheetTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <>{children}</> : null),
  DialogContent: ({ children, ...props }: React.ComponentProps<'div'>) => (
    <div data-testid="dialog-content" {...props}>{children}</div>
  ),
  DialogHeader: ({ children, ...props }: React.ComponentProps<'div'>) => <div {...props}>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));

const mockUseQuery = vi.mocked(useQuery);
const mockUsePowerSyncOrNull = vi.mocked(usePowerSyncOrNull);
const mockSavePartyLocally = vi.mocked(savePartyLocally);

let root!: Root;
let container!: HTMLDivElement;

function setInputValue(input: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  valueSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function renderPartySearch({
  tenantId,
  onSelect = vi.fn(),
}: {
  tenantId?: string;
  onSelect?: (party: { id: string; name: string }) => void;
} = {}) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root.render(<PartySearch value={null} onSelect={onSelect} tenantId={tenantId} />);
  });
  return onSelect;
}

describe('PartySearch full-screen selector', () => {
  beforeEach(() => {
    mockUseQuery.mockReset();
    mockUsePowerSyncOrNull.mockReset();
    mockSavePartyLocally.mockReset();
    mockUseMediaQuery.mockReturnValue(false);
    mockIsOfflineMode.mockReturnValue(false);
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    vi.unstubAllGlobals();
  });

  it('opens full screen on mobile and lets tenant users create a missing party offline', async () => {
    const fakeDb = {} as ReturnType<typeof usePowerSyncOrNull>;
    mockUsePowerSyncOrNull.mockReturnValue(fakeDb);
    mockIsOfflineMode.mockReturnValue(true);
    mockUseQuery.mockReturnValue({
      data: [{ id: 'p-1', name: 'Existing Shop', billing_name: null, phone: '9876543210' }],
      isLoading: false,
      isFetching: false,
      error: undefined,
    });
    mockSavePartyLocally.mockResolvedValue('new-party-uuid');

    const onSelect = renderPartySearch({ tenantId: 'tenant-1' });

    act(() => {
      container.querySelector<HTMLButtonElement>('[role="combobox"]')?.click();
    });

    const sheet = container.querySelector('[data-testid="sheet-content"]');
    expect(sheet?.className).toContain('h-dvh');
    expect(sheet?.className).toContain('inset-0');
    expect(container.textContent).toContain('Existing Shop');

    act(() => {
      const searchInput = container.querySelector<HTMLInputElement>('input');
      if (!searchInput) throw new Error('Search input missing');
      setInputValue(searchInput, 'Kiran Traders');
    });

    expect(container.textContent).toContain('No party found for "Kiran Traders".');

    act(() => {
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent?.includes('Create "Kiran Traders"'))
        ?.click();
    });

    const nameInput = container.querySelector<HTMLInputElement>('#party-selector-name');
    expect(nameInput?.value).toBe('Kiran Traders');

    act(() => {
      const phoneInput = container.querySelector<HTMLInputElement>('#party-selector-phone');
      if (!phoneInput) throw new Error('Phone input missing');
      setInputValue(phoneInput, '9988776655');
    });

    await act(async () => {
      container.querySelector('form')?.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });

    expect(mockSavePartyLocally).toHaveBeenCalledWith(fakeDb, 'tenant-1', {
      name: 'Kiran Traders',
      billing_name: null,
      phone: '9988776655',
      address: null,
      type: 'customer',
    });
    expect(onSelect).toHaveBeenCalledWith({ id: 'new-party-uuid', name: 'Kiran Traders' });
  });

  it('creates and selects a party online via /api/parties when no tenantId is passed', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/parties?type=customer')) {
        return new Response(JSON.stringify([
          { id: 'p-1', name: 'Patel Mart', phone: '1234567890' },
        ]), { status: 200 });
      }
      if (url === '/api/parties' && init?.method === 'POST') {
        return new Response(JSON.stringify({
          id: 'p-2',
          name: 'Mehta Foods',
          phone: '5555555555',
        }), { status: 201 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    let onSelect!: ReturnType<typeof vi.fn>;
    await act(async () => {
      onSelect = renderPartySearch();
    });

    act(() => {
      container.querySelector<HTMLButtonElement>('[role="combobox"]')?.click();
    });

    expect(container.textContent).toContain('Patel Mart');

    act(() => {
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent?.includes('New Party'))
        ?.click();
    });

    act(() => {
      const nameInput = container.querySelector<HTMLInputElement>('#party-selector-name');
      const phoneInput = container.querySelector<HTMLInputElement>('#party-selector-phone');
      if (!nameInput || !phoneInput) throw new Error('Create form inputs missing');
      setInputValue(nameInput, 'Mehta Foods');
      setInputValue(phoneInput, '5555555555');
    });

    await act(async () => {
      container.querySelector('form')?.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });

    expect(onSelect).toHaveBeenCalledWith({ id: 'p-2', name: 'Mehta Foods' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/parties',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
