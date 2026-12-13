'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import { AlertCircle, Minus, Package, Plus, Search, ShoppingBag } from 'lucide-react';
import { useMediaQuery } from '@/hooks/use-media-query';

type Item = {
  id: string;
  name: string;
  unit: string;
  sale_price: number;
  current_stock: number;
};

type ItemSelectorProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedItems: { itemId: string | null; quantity: number; rate: number }[];
  onQuantityChange: (item: Item, quantity: number) => void;
  tenantId?: string;
};

type PowerSyncItem = {
  id: string;
  name: string;
  unit: string | null;
  sale_price: number | null;
  current_stock: number | null;
};

export function ItemSelector(props: ItemSelectorProps) {
  if (props.tenantId) {
    return <PowerSyncItemSelector {...props} tenantId={props.tenantId} />;
  }

  return <OnlineItemSelector {...props} />;
}

function PowerSyncItemSelector({ tenantId, ...props }: ItemSelectorProps & { tenantId: string }) {
  const result = useQuery<PowerSyncItem>(
    `SELECT id, name, unit, sale_price, current_stock
     FROM items
     WHERE tenant_id = ? AND deleted_at IS NULL
     ORDER BY name`,
    [tenantId],
    {
      streams: [{
        name: 'tenant_data',
        parameters: { tenant_id: tenantId },
      }],
    },
  );
  const items = result.data.map((item) => ({
    ...item,
    unit: item.unit ?? 'Pcs',
    sale_price: item.sale_price ?? 0,
    current_stock: item.current_stock ?? 0,
  }));

  return (
    <ItemSelectorView
      {...props}
      items={items}
      isLoading={result.isLoading}
      loadError={result.error?.message ?? null}
      onRetry={() => void result.refresh?.()}
      stockIsEstimate
    />
  );
}

function OnlineItemSelector(props: ItemSelectorProps) {
  const [items, setItems] = useState<Item[]>([]);
  const [itemsLoaded, setItemsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!props.open || itemsLoaded) return;

    let cancelled = false;
    const loadItems = async () => {
      try {
        const res = await fetch('/api/items');
        if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
        const data: Item[] = await res.json();
        if (!cancelled) setItems(data);
      } catch (error) {
        if (!cancelled) {
          console.error('Error fetching items', error);
          setLoadError('Unable to load items.');
        }
      } finally {
        if (!cancelled) setItemsLoaded(true);
      }
    };

    void loadItems();
    return () => {
      cancelled = true;
    };
  }, [props.open, itemsLoaded]);

  return (
    <ItemSelectorView
      {...props}
      items={items}
      isLoading={!itemsLoaded}
      loadError={loadError}
      onRetry={() => {
        setLoadError(null);
        setItemsLoaded(false);
      }}
    />
  );
}

function ItemSelectorView({
  open,
  onOpenChange,
  selectedItems,
  onQuantityChange,
  items,
  isLoading,
  loadError,
  onRetry,
  stockIsEstimate = false,
}: ItemSelectorProps & {
  items: Item[];
  isLoading: boolean;
  loadError: string | null;
  onRetry: () => void;
  stockIsEstimate?: boolean;
}) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [search, setSearch] = useState('');

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setSearch('');
    onOpenChange(nextOpen);
  };

  const filteredItems = items.filter(item =>
    item.name.toLowerCase().includes(search.toLowerCase())
  );

  const selectedQuantities = new Map(
    selectedItems.map(({ itemId, quantity }) => [itemId, quantity]),
  );
  const cartCount = selectedItems.reduce((total, item) => total + item.quantity, 0);
  const cartTotal = selectedItems.reduce((total, item) => total + item.quantity * item.rate, 0);

  const changeQuantity = (item: Item, quantity: number) => {
    onQuantityChange(item, Math.max(0, quantity));
  };

  const Content = (
    <div className="flex min-h-0 flex-1 flex-col gap-3 sm:gap-4">
      <div className="relative shrink-0">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search items..."
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-muted-foreground" role="status">Loading items...</div>
        ) : loadError ? (
          <div className="p-8 text-center text-sm text-destructive" role="alert">
            {loadError}{' '}
            <Button
              type="button"
              variant="link"
              className="h-auto p-0 text-destructive"
              onClick={onRetry}
            >
              Try again
            </Button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground" role="status">No items found.</div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 2xl:grid-cols-4">
            {filteredItems.map(item => {
              const quantity = selectedQuantities.get(item.id) ?? 0;

              return (
                <div key={item.id} className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-2 sm:flex-row sm:gap-3 sm:p-3">
                  <div
                    aria-hidden="true"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary sm:h-20 sm:w-20"
                  >
                    <Package className="h-5 w-5 sm:h-9 sm:w-9" strokeWidth={1.5} />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                    <div className="min-w-0">
                      <p className="line-clamp-2 text-sm font-medium sm:truncate sm:text-base" title={item.name}>{item.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                        <span>{item.unit}</span>
                        <span aria-hidden="true">·</span>
                        <span className={item.current_stock <= 0 ? 'text-destructive' : ''}>
                          {item.current_stock} {stockIsEstimate ? 'estimated' : 'in stock'}
                        </span>
                        {item.current_stock <= 0 && (
                          <AlertCircle aria-label="Out of stock" className="h-3 w-3 text-destructive" />
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-xs font-semibold sm:text-base">{formatCurrency(item.sale_price)}</span>
                      {quantity === 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 min-w-16 border-primary text-primary hover:bg-primary/10"
                          onClick={() => changeQuantity(item, 1)}
                        >
                          Add
                        </Button>
                      ) : (
                        <div className="flex h-9 items-center gap-3 rounded-md bg-primary px-1 text-primary-foreground">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove one ${item.name}`}
                            className="h-8 w-8 text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground"
                            onClick={() => changeQuantity(item, quantity - 1)}
                          >
                            <Minus className="h-4 w-4" />
                          </Button>
                          <span aria-live="polite" className="min-w-4 text-center text-sm font-semibold">
                            {quantity}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Add one ${item.name}`}
                            className="h-8 w-8 text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground"
                            onClick={() => changeQuantity(item, quantity + 1)}
                          >
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold">{cartCount} {cartCount === 1 ? 'item' : 'items'}</p>
            <p className="truncate text-sm text-muted-foreground">Cart total</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <span className="text-sm font-bold sm:text-base">{formatCurrency(cartTotal)}</span>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none flex-col sm:max-w-none">
          <DialogHeader>
            <DialogTitle>Add items to sale</DialogTitle>
          </DialogHeader>
          {Content}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent side="bottom" className="flex h-[90dvh] max-h-[90dvh] flex-col overflow-hidden">
        <SheetHeader>
          <SheetTitle>Add items to sale</SheetTitle>
        </SheetHeader>
        <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-hidden">
          {Content}
        </div>
      </SheetContent>
    </Sheet>
  );
}
