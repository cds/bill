'use client';

import * as React from 'react';
import {
  ArrowLeft,
  Check,
  ChevronsUpDown,
  Phone,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePowerSyncOrNull, useQuery } from '@powersync/react';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/hooks/use-media-query';
import { savePartyLocally } from '@/lib/powersync/party-writes';
import { useOfflineScreenMode } from '@/components/powersync/dashboard-screen-preloader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export type SelectedParty = {
  id: string;
  name: string;
  billing_name?: string | null;
  gstin?: string | null;
  gst_registration_type?: 'registered' | 'unregistered';
  state_code?: string | null;
  state_name?: string | null;
  address?: string | null;
};

export function PartySearch({
  value,
  onSelect,
  tenantId,
}: {
  value: { id: string; name: string } | null;
  onSelect: (party: SelectedParty) => void;
  tenantId?: string;
}) {
  if (tenantId) {
    return <LocalPartySearch value={value} onSelect={onSelect} tenantId={tenantId} />;
  }
  return <OnlinePartySearch value={value} onSelect={onSelect} />;
}

type PartySearchProps = {
  value: { id: string; name: string } | null;
  onSelect: (party: SelectedParty) => void;
};

type PartyOption = {
  id: string;
  name: string;
  billing_name?: string | null;
  phone: string | null;
  address?: string | null;
  gstin?: string | null;
  gst_registration_type?: 'registered' | 'unregistered' | null;
  state_code?: string | null;
  state_name?: string | null;
};

function toSelectedParty(party: PartyOption): SelectedParty {
  const selected: SelectedParty = { id: party.id, name: party.name };
  if (party.billing_name) selected.billing_name = party.billing_name;
  if (party.gstin) selected.gstin = party.gstin;
  if (party.gst_registration_type) selected.gst_registration_type = party.gst_registration_type;
  if (party.state_code) selected.state_code = party.state_code;
  if (party.state_name) selected.state_name = party.state_name;
  if (party.address) selected.address = party.address;
  return selected;
}

type CreatePartyInput = {
  name: string;
  billing_name: string | null;
  phone: string | null;
  address: string | null;
};

function LocalPartySearch({
  value,
  onSelect,
  tenantId,
}: PartySearchProps & { tenantId: string }) {
  const database = usePowerSyncOrNull();
  const isOfflineMode = useOfflineScreenMode();
  const result = useQuery<PartyOption>(
    `SELECT id, name, billing_name, phone, address, gstin, gst_registration_type, state_code, state_name
     FROM parties
     WHERE tenant_id = ? AND deleted_at IS NULL AND type = 'customer'
     ORDER BY name`,
    [tenantId],
    {
      streams: [{
        name: 'tenant_data',
        parameters: { tenant_id: tenantId },
      }],
    },
  );

  const handleCreate = async (input: CreatePartyInput) => {
    if (!database) {
      throw new Error('Local database is not ready yet. Please try again in a moment.');
    }

    const partyId = await savePartyLocally(database, tenantId, {
      name: input.name,
      billing_name: input.billing_name,
      phone: input.phone,
      address: input.address,
      type: 'customer',
    });

    toast.success(
      isOfflineMode
        ? 'Party saved locally and selected'
        : 'Party added and selected',
    );
    return { id: partyId, name: input.name };
  };

  return (
    <PartySelectorView
      value={value}
      onSelect={onSelect}
      parties={result.data}
      isLoading={result.isLoading}
      loadError={result.error?.message ?? null}
      onRetry={() => void result.refresh?.()}
      onCreateParty={handleCreate}
      subtitle={
        isOfflineMode
          ? 'Offline mode · New parties save locally and sync automatically'
          : 'Search existing customers or create a new one'
      }
      saveLabel={isOfflineMode ? 'Save Locally & Select' : 'Save & Select'}
      emptyLabel="No matching party found."
    />
  );
}

function OnlinePartySearch({ value, onSelect }: PartySearchProps) {
  const [parties, setParties] = React.useState<PartyOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reloadToken, setReloadToken] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;

    void fetch('/api/parties?type=customer')
      .then(async (response) => {
        if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
        return (await response.json()) as PartyOption[];
      })
      .then((data) => {
        if (!cancelled) setParties(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : 'Failed to load parties.');
          console.error('Failed to fetch parties:', error);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const handleCreate = async (input: CreatePartyInput) => {
    const res = await fetch('/api/parties', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: input.name,
        billing_name: input.billing_name,
        phone: input.phone,
        address: input.address,
        type: 'customer',
      }),
    });

    if (!res.ok) {
      const response = await res.json().catch(() => null);
      throw new Error(response?.error || 'Failed to add party');
    }

    const newParty = (await res.json()) as PartyOption;
    setParties((prev) =>
      [...prev, newParty].sort((a, b) => a.name.localeCompare(b.name)),
    );
    toast.success('Party added and selected');
    return toSelectedParty(newParty);
  };

  return (
    <PartySelectorView
      value={value}
      onSelect={onSelect}
      parties={parties}
      isLoading={loading}
      loadError={loadError}
      onRetry={() => {
        setLoading(true);
        setLoadError(null);
        setReloadToken((token) => token + 1);
      }}
      onCreateParty={handleCreate}
      subtitle="Search existing customers or create a new one"
      saveLabel="Save & Select"
      emptyLabel="No matching party found."
    />
  );
}

function PartySelectorView({
  value,
  onSelect,
  parties,
  isLoading,
  loadError,
  onRetry,
  onCreateParty,
  subtitle,
  saveLabel,
  emptyLabel,
}: PartySearchProps & {
  parties: PartyOption[];
  isLoading: boolean;
  loadError: string | null;
  onRetry: () => void;
  onCreateParty: (input: CreatePartyInput) => Promise<SelectedParty>;
  subtitle: string;
  saveLabel: string;
  emptyLabel: string;
}) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const selectorId = React.useId();
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<'list' | 'create'>('list');
  const [search, setSearch] = React.useState('');

  // Create form state
  const [newName, setNewName] = React.useState('');
  const [newBillingName, setNewBillingName] = React.useState('');
  const [newPhone, setNewPhone] = React.useState('');
  const [newAddress, setNewAddress] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  const resetCreateForm = () => {
    setNewName('');
    setNewBillingName('');
    setNewPhone('');
    setNewAddress('');
    setCreateError(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setSearch('');
      setMode('list');
      resetCreateForm();
    }
  };

  const openCreateView = (prefillName = '') => {
    setNewName(prefillName.trim());
    setCreateError(null);
    setMode('create');
  };

  const trimmedSearch = search.trim();
  const normalizedSearch = trimmedSearch.toLowerCase();
  const filteredParties = normalizedSearch
    ? parties.filter((party) => {
        const nameMatch = party.name.toLowerCase().includes(normalizedSearch);
        const billingMatch = party.billing_name?.toLowerCase().includes(normalizedSearch) ?? false;
        const phoneMatch = party.phone?.toLowerCase().includes(normalizedSearch) ?? false;
        return nameMatch || billingMatch || phoneMatch;
      })
    : parties;

  const handleCreateSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanedName = newName.trim();
    if (!cleanedName) {
      setCreateError('Party name is required.');
      return;
    }

    setSaving(true);
    setCreateError(null);
    try {
      const created = await onCreateParty({
        name: cleanedName,
        billing_name: newBillingName.trim() || null,
        phone: newPhone.trim() || null,
        address: newAddress.trim() || null,
      });
      onSelect(created);
      handleOpenChange(false);
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Failed to create party.');
    } finally {
      setSaving(false);
    }
  };

  const headerTitle = mode === 'create' ? 'Create new party' : 'Select party';

  const Body =
    mode === 'create' ? (
      <form onSubmit={handleCreateSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {createError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {createError}
            </p>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="party-selector-name">Party Name *</Label>
            <Input
              id="party-selector-name"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="e.g. Ramesh Kumar or Shanti Traders"
              autoFocus
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="party-selector-billing-name">Billing / Business Name (Optional)</Label>
            <Input
              id="party-selector-billing-name"
              value={newBillingName}
              onChange={(event) => setNewBillingName(event.target.value)}
              placeholder="Trade name if different"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="party-selector-phone">Phone Number</Label>
            <Input
              id="party-selector-phone"
              type="tel"
              value={newPhone}
              onChange={(event) => setNewPhone(event.target.value)}
              placeholder="10-digit mobile number"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="party-selector-address">Address (Optional)</Label>
            <Textarea
              id="party-selector-address"
              value={newAddress}
              onChange={(event) => setNewAddress(event.target.value)}
              placeholder="Shop number, street, city..."
              rows={3}
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setMode('list');
              setCreateError(null);
            }}
            disabled={saving}
          >
            Back
          </Button>
          <Button type="submit" disabled={saving} className="gap-1.5">
            <UserPlus className="h-4 w-4" />
            {saving ? 'Saving...' : saveLabel}
          </Button>
        </div>
      </form>
    ) : (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 border-b bg-background px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by name, business, or phone..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-10 pl-9"
              autoFocus
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-3 py-2">
          {isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground" role="status">
              Loading parties...
            </div>
          ) : loadError ? (
            <div className="space-y-2 p-8 text-center text-sm text-destructive" role="alert">
              <p>Unable to load parties: {loadError}</p>
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                Try again
              </Button>
            </div>
          ) : filteredParties.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center" role="status">
              <p className="text-sm text-muted-foreground">
                {trimmedSearch ? `No party found for "${trimmedSearch}".` : emptyLabel}
              </p>
              <Button
                type="button"
                onClick={() => openCreateView(trimmedSearch)}
                className="gap-1.5"
              >
                <UserPlus className="h-4 w-4" />
                {trimmedSearch ? `Create "${trimmedSearch}"` : 'Create new party'}
              </Button>
            </div>
          ) : (
            <ul id={selectorId} role="listbox" className="divide-y rounded-xl border bg-card">
              {filteredParties.map((party) => {
                const isSelected = value?.id === party.id;
                return (
                  <li key={party.id} role="none">
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelect(toSelectedParty(party));
                        handleOpenChange(false);
                      }}
                      className={cn(
                        'flex min-h-14 w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/60 active:bg-muted touch-manipulation',
                        isSelected && 'bg-primary/5',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className={cn('truncate text-sm font-medium', isSelected && 'text-primary')}>
                          {party.name}
                        </p>
                        {party.billing_name && party.billing_name !== party.name ? (
                          <p className="truncate text-xs text-muted-foreground">
                            {party.billing_name}
                          </p>
                        ) : null}
                        {party.phone ? (
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                            <Phone className="h-3 w-3 shrink-0" />
                            <span>{party.phone}</span>
                          </p>
                        ) : null}
                      </div>
                      <Check
                        className={cn(
                          'h-4 w-4 shrink-0 text-primary transition-opacity',
                          isSelected ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <p className="min-w-0 truncate text-xs text-muted-foreground">
            {filteredParties.length} {filteredParties.length === 1 ? 'party' : 'parties'}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openCreateView(trimmedSearch)}
            className="shrink-0 gap-1.5 border-primary/50 text-primary hover:bg-primary/10"
          >
            <UserPlus className="h-4 w-4" />
            New Party
          </Button>
        </div>
      </div>
    );

  return (
    <>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={selectorId}
        onClick={() => setOpen(true)}
        className="flex h-10 w-full items-center justify-between rounded-lg border border-input bg-background px-3 py-2 text-left text-sm shadow-sm ring-offset-background transition-colors hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className={cn('truncate', !value && 'text-muted-foreground')}>
          {value ? value.name : 'Select party...'}
        </span>
        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
      </button>

      {isDesktop ? (
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogContent className="flex h-[min(85dvh,42rem)] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
            <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12">
              <div className="flex items-center gap-2">
                {mode === 'create' ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => {
                      setMode('list');
                      setCreateError(null);
                    }}
                    aria-label="Back to party list"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                ) : null}
                <div className="min-w-0">
                  <DialogTitle>{headerTitle}</DialogTitle>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {mode === 'create'
                      ? 'New customer will be selected for this sale automatically'
                      : subtitle}
                  </p>
                </div>
              </div>
            </DialogHeader>
            {Body}
          </DialogContent>
        </Dialog>
      ) : (
        <Sheet open={open} onOpenChange={handleOpenChange}>
          <SheetContent
            side="bottom"
            showCloseButton={false}
            className="inset-0 flex h-dvh max-h-dvh w-full flex-col gap-0 overflow-hidden rounded-none border-0 p-0"
          >
            <SheetHeader className="shrink-0 flex-row items-center justify-between gap-2 border-b px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
              <div className="flex min-w-0 items-center gap-2">
                {mode === 'create' ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => {
                      setMode('list');
                      setCreateError(null);
                    }}
                    aria-label="Back to party list"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                ) : null}
                <div className="min-w-0">
                  <SheetTitle>{headerTitle}</SheetTitle>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {mode === 'create'
                      ? 'New customer will be selected automatically'
                      : subtitle}
                  </p>
                </div>
              </div>
              <SheetClose
                render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Close" />}
              >
                <X className="h-4 w-4" />
              </SheetClose>
            </SheetHeader>
            {Body}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}
