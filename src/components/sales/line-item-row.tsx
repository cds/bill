'use client';

import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/utils';
import { GST_COMMON_RATES, type GstSupplyType } from '@/lib/gst';
import { Minus, Plus, Trash2 } from 'lucide-react';

type LineItem = {
  tempId: string;
  item_id: string | null;
  item_name: string;
  hsn_code?: string | null;
  quantity: number;
  unit: string;
  rate: number;
  tax_percent: number;
  discount_percent: number;
};

type LineItemRowProps = {
  item: LineItem & {
    amount: number;
    taxableValue?: number;
    cgstRate?: number;
    cgstAmount?: number;
    sgstRate?: number;
    sgstAmount?: number;
    igstRate?: number;
    igstAmount?: number;
  };
  showGst?: boolean;
  supplyType?: GstSupplyType | null;
  onUpdate: (tempId: string, updates: Partial<LineItem>) => void;
  onRemove: (tempId: string) => void;
};

export function LineItemRow({ item, showGst = false, supplyType = null, onUpdate, onRemove }: LineItemRowProps) {
  return (
    <div className="p-4 space-y-2.5">
      <div className="grid gap-4 md:grid-cols-12 items-center">
        <div className="md:col-span-3 space-y-1">
          <Label className="md:hidden text-xs text-muted-foreground mb-1 block">Item</Label>
          <div className="font-medium line-clamp-2" title={item.item_name}>{item.item_name}</div>
          {showGst ? (
            <div className="flex items-center gap-1.5">
              <Label htmlFor={`hsn-${item.tempId}`} className="text-[11px] text-muted-foreground shrink-0">
                HSN/SAC
              </Label>
              <Input
                id={`hsn-${item.tempId}`}
                value={item.hsn_code ?? ''}
                onChange={(e) => onUpdate(item.tempId, { hsn_code: e.target.value })}
                placeholder="e.g. 2106"
                className="h-7 max-w-[120px] text-xs font-mono"
              />
            </div>
          ) : null}
        </div>
        
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:col-span-7">
          <div>
            <Label className="text-xs text-muted-foreground mb-1 block">Qty</Label>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={`Decrease ${item.item_name} quantity`}
                className="h-9 w-9 shrink-0"
                onClick={() => {
                  if (item.quantity <= 1) {
                    onRemove(item.tempId);
                  } else {
                    onUpdate(item.tempId, { quantity: item.quantity - 1 });
                  }
                }}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <Input 
                type="number" 
                min="0"
                step="0.01"
                value={item.quantity === 0 ? '' : item.quantity}
                onChange={(e) => onUpdate(item.tempId, { quantity: Math.max(0, parseFloat(e.target.value) || 0) })}
                className="h-9 min-w-0 text-center"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={`Increase ${item.item_name} quantity`}
                className="h-9 w-9 shrink-0"
                onClick={() => onUpdate(item.tempId, { quantity: item.quantity + 1 })}
              >
                <Plus className="h-4 w-4" />
              </Button>
              <span className="text-xs text-muted-foreground w-8 truncate" title={item.unit}>{item.unit}</span>
            </div>
          </div>
          
          <div>
            <Label className="text-xs text-muted-foreground mb-1 block">Rate (₹)</Label>
            <Input 
              type="number" 
              min="0"
              step="0.01"
              value={item.rate === 0 ? '' : item.rate}
              onChange={(e) => onUpdate(item.tempId, { rate: parseFloat(e.target.value) || 0 })}
              className="h-8"
            />
          </div>
          
          <div>
            <Label className="text-xs text-muted-foreground mb-1 block">Disc %</Label>
            <Input 
              type="number" 
              min="0"
              max="100"
              step="0.1"
              value={item.discount_percent === 0 ? '' : item.discount_percent}
              onChange={(e) => onUpdate(item.tempId, { discount_percent: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)) })}
              className="h-8"
            />
          </div>
          
          <div>
            <Label className="text-xs text-muted-foreground mb-1 block">
              {showGst ? 'GST %' : 'Tax %'}
            </Label>
            <Input 
              type="number" 
              min="0"
              max="100"
              step="0.1"
              value={item.tax_percent === 0 ? '' : item.tax_percent}
              onChange={(e) => onUpdate(item.tempId, { tax_percent: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)) })}
              className="h-8"
            />
          </div>
        </div>
        
        <div className="flex items-center justify-between md:justify-end md:col-span-2 gap-4">
          <div className="text-right">
            <Label className="md:hidden text-xs text-muted-foreground mb-1 block">Amount</Label>
            <div className="font-semibold">{formatCurrency(item.amount)}</div>
          </div>
          <Button 
            variant="ghost" 
            size="icon" 
            className="text-destructive hover:text-destructive hover:bg-destructive/10 h-8 w-8"
            onClick={() => onRemove(item.tempId)}
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {showGst ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 font-medium">GST slab:</span>
            {GST_COMMON_RATES.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => onUpdate(item.tempId, { tax_percent: rate })}
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                  Number(item.tax_percent) === rate
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-background border hover:bg-muted'
                }`}
              >
                {rate}%
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span>Taxable: {formatCurrency(item.taxableValue ?? 0)}</span>
            {supplyType === 'intrastate' ? (
              <>
                <span>CGST {item.cgstRate ?? 0}%: {formatCurrency(item.cgstAmount ?? 0)}</span>
                <span>SGST {item.sgstRate ?? 0}%: {formatCurrency(item.sgstAmount ?? 0)}</span>
              </>
            ) : supplyType === 'interstate' ? (
              <span>IGST {item.igstRate ?? 0}%: {formatCurrency(item.igstAmount ?? 0)}</span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
