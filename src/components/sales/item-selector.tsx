'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn, formatCurrency } from '@/lib/utils';
import { AlertCircle, Minus, Package, Plus, Search, ShoppingBag, X } from 'lucide-react';
import { useMediaQuery } from '@/hooks/use-media-query';

type Item = {
  id: string;
  name: string;
  unit: string;
  sale_price: number;
  current_stock: number;
  hsn_code?: string | null;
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
  hsn_code?: string | null;
};

export function ItemSelector(props: ItemSelectorProps) {
  if (props.tenantId) {
    return <PowerSyncItemSelector {...props} tenantId={props.tenantId} />;
  }

  return <OnlineItemSelector {...props} />;
}

function PowerSyncItemSelector({ tenantId, ...props }: ItemSelectorProps & { tenantId: string }) {
  const result = useQuery<PowerSyncItem>(
    `SELECT id, name, unit, sale_price, current_stock, hsn_code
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

  const filteredItems = items.filter((item) =>
    item.name.toLowerCase().includes(search.toLowerCase()),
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
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b bg-background px-3 py-2.5 sm:px-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search items..."
            className="h-9 pl-9 sm:h-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-2.5 py-2.5 sm:px-4 sm:py-3">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-muted-foreground" role="status">
            Loading items...
          </div>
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
          <div className="p-8 text-center text-sm text-muted-foreground" role="status">
            No items found.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
            {filteredItems.map((item) => {
              const quantity = selectedQuantities.get(item.id) ?? 0;
              const isOutOfStock = item.current_stock <= 0;

              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex min-w-0 flex-col justify-between gap-2 rounded-xl border bg-card p-2 transition-colors sm:p-2.5',
                    quantity > 0 && 'border-primary bg-primary/[0.03] ring-1 ring-primary/30',
                  )}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="relative flex h-12 w-full items-center justify-center rounded-lg bg-primary/10 text-primary sm:h-16">
                      <Package className="h-5 w-5 sm:h-7 sm:w-7" strokeWidth={1.5} />
                      {quantity > 0 ? (
                        <span className="absolute top-1 right-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-primary-foreground tabular-nums">
                          {quantity}
                        </span>
                      ) : null}
                    </div>

                    <div className="min-w-0">
                      <p
                        className="line-clamp-2 min-h-[2rem] text-[11px] font-medium leading-tight sm:min-h-[2.25rem] sm:text-xs"
                        title={item.name}
                      >
                        {item.name}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1 truncate text-[10px] leading-tight text-muted-foreground">
                        <span className={cn('truncate', isOutOfStock && 'text-destructive')}>
                          {item.current_stock} {stockIsEstimate ? 'estimated' : item.unit}
                        </span>
                        {isOutOfStock ? (
                          <AlertCircle
                            aria-label="Out of stock"
                            className="h-3 w-3 shrink-0 text-destructive"
                          />
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="truncate text-xs font-bold tabular-nums sm:text-sm">
                        {formatCurrency(item.sale_price)}
                      </span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        /{item.unit}
                      </span>
                    </div>

                    {quantity === 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 w-full border-primary/60 px-2 text-xs font-semibold text-primary hover:bg-primary/10 touch-manipulation"
                        onClick={() => changeQuantity(item, 1)}
                      >
                        Add
                      </Button>
                    ) : (
                      <div className="flex h-8 w-full items-center justify-between rounded-md bg-primary text-primary-foreground">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove one ${item.name}`}
                          className="h-8 w-7 shrink-0 rounded-r-none text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground touch-manipulation"
                          onClick={() => changeQuantity(item, quantity - 1)}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <span
                          aria-live="polite"
                          className="min-w-4 text-center text-xs font-semibold tabular-nums"
                        >
                          {quantity}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Add one ${item.name}`}
                          className="h-8 w-7 shrink-0 rounded-l-none text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground touch-manipulation"
                          onClick={() => changeQuantity(item, quantity + 1)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-background px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-[0_-1px_3px_rgba(0,0,0,0.05)] sm:px-4 sm:py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight">
              {cartCount} {cartCount === 1 ? 'item' : 'items'}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">Cart total</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <span className="text-sm font-bold tabular-nums sm:text-base">
            {formatCurrency(cartTotal)}
          </span>
          <Button type="button" size="sm" className="h-9 px-4" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
          <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12">
            <DialogTitle>Add items to sale</DialogTitle>
          </DialogHeader>
          {Content}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="inset-0 flex h-dvh max-h-dvh w-full flex-col gap-0 overflow-hidden rounded-none border-0 p-0"
      >
        <SheetHeader className="shrink-0 flex-row items-center justify-between border-b px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5">
          <SheetTitle>Add items to sale</SheetTitle>
          <SheetClose
            render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Close" />}
          >
            <X className="h-4 w-4" />
          </SheetClose>
        </SheetHeader>
        {Content}
      </SheetContent>
    </Sheet>
  );
}
