'use client';

import { useEffect, useState, useReducer, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { formatCurrency, tempId } from '@/lib/utils';
import { PartySearch, type SelectedParty } from '@/components/parties/party-search';
import { LineItemRow } from './line-item-row';
import { ItemSelector } from './item-selector';
import { AlertCircle, ArrowLeft, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import Link from 'next/link';
import { Invoice, type TenantGstProfile } from '@/lib/supabase/types';
import type { Item } from '@/lib/supabase/types';
import { usePowerSyncOrNull } from '@powersync/react';
import { saveInvoiceLocally } from '@/lib/powersync/invoice-writes';
import { OfflineInvoiceStatusList } from './offline-invoice-status';
import { getSyncMode } from '@/lib/powersync/sync-mode';
import {
  GST_CALCULATION_VERSION,
  INDIAN_STATES,
  calculateGstInvoice,
  formatStructuredAddress,
  getStateCodeFromGstin,
  getStateName,
  type GstDetailsInput,
  type GstDocumentType,
  type GstSellerSnapshot,
} from '@/lib/gst';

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

type InvoiceFormState = {
  invoice_date: string;
  invoice_time: string;
  payment_type: 'cash' | 'credit';
  payment_method: 'cash' | 'upi' | 'bank';
  party: SelectedParty | null;
  lineItems: LineItem[];
  amount_paid: number;
  notes: string;
};

type Action =
  | { type: 'SET_DATE'; payload: string }
  | { type: 'SET_TIME'; payload: string }
  | { type: 'SET_PAYMENT_TYPE'; payload: 'cash' | 'credit' }
  | { type: 'SET_PAYMENT_METHOD'; payload: string }
  | { type: 'SET_PARTY'; payload: SelectedParty | null }
  | { type: 'ADD_ITEM'; payload: LineItem }
  | { type: 'UPDATE_ITEM'; payload: { tempId: string; updates: Partial<LineItem> } }
  | { type: 'REMOVE_ITEM'; payload: string }
  | { type: 'SET_AMOUNT_PAID'; payload: number }
  | { type: 'SET_NOTES'; payload: string }
  | { type: 'RESET' };

type ExistingInvoiceItem = {
  id: string;
  item_id: string | null;
  item_name: string;
  hsn_code?: string | null;
  quantity: number;
  unit: string;
  rate: number;
  tax_percent: number;
  discount_percent: number;
  deleted_at: string | null;
};

const getInitialState = (
  invoice?: Invoice,
  invoiceItems: ExistingInvoiceItem[] = [],
): InvoiceFormState => {
  const now = new Date();
  return {
    invoice_date: invoice?.invoice_date ?? now.toISOString().split('T')[0],
    invoice_time: now.toTimeString().slice(0, 5),
    payment_type: invoice?.payment_type ?? 'cash',
    payment_method: invoice?.payment_method ?? 'cash',
    party: invoice?.party_id
      ? {
          id: invoice.party_id,
          name: invoice.party_name,
          gstin: invoice.buyer_gstin ?? null,
          gst_registration_type: invoice.buyer_registration_type ?? undefined,
          state_code: invoice.buyer_state_code ?? null,
          state_name: invoice.buyer_state_name ?? null,
          address: invoice.buyer_address ?? null,
        }
      : null,
    lineItems: invoiceItems.filter((item) => !item.deleted_at).map((item) => ({
      tempId: tempId(),
      item_id: item.item_id,
      item_name: item.item_name,
      hsn_code: item.hsn_code ?? null,
      quantity: Number(item.quantity),
      unit: item.unit,
      rate: Number(item.rate),
      tax_percent: Number(item.tax_percent),
      discount_percent: Number(item.discount_percent),
    })),
    amount_paid: Number(invoice?.amount_paid ?? 0),
    notes: invoice?.notes ?? '',
  };
};

function reducer(state: InvoiceFormState, action: Action): InvoiceFormState {
  switch (action.type) {
    case 'SET_DATE':
      return { ...state, invoice_date: action.payload };
    case 'SET_TIME':
      return { ...state, invoice_time: action.payload };
    case 'SET_PAYMENT_TYPE':
      return { 
        ...state, 
        payment_type: action.payload,
        // Reset amount paid for cash
        amount_paid: action.payload === 'cash' ? state.amount_paid : 0 
      };
    case 'SET_PAYMENT_METHOD':
      return { ...state, payment_method: action.payload as 'cash' | 'upi' | 'bank' };
    case 'SET_PARTY':
      return { ...state, party: action.payload };
    case 'ADD_ITEM':
      return { ...state, lineItems: [...state.lineItems, action.payload] };
    case 'UPDATE_ITEM':
      return {
        ...state,
        lineItems: state.lineItems.map((item) =>
          item.tempId === action.payload.tempId
            ? { ...item, ...action.payload.updates }
            : item
        ),
      };
    case 'REMOVE_ITEM':
      return {
        ...state,
        lineItems: state.lineItems.filter((item) => item.tempId !== action.payload),
      };
    case 'SET_AMOUNT_PAID':
      return { ...state, amount_paid: action.payload };
    case 'SET_NOTES':
      return { ...state, notes: action.payload };
    case 'RESET':
      return getInitialState();
    default:
      return state;
  }
}

export function InvoiceForm({
  invoice,
  invoiceItems = [],
  itemLookupTenantId,
  onSuccess,
}: {
  invoice?: Invoice;
  invoiceItems?: ExistingInvoiceItem[];
  itemLookupTenantId?: string;
  onSuccess?: (invoiceId: string) => void;
}) {
  const router = useRouter();
  const database = usePowerSyncOrNull();
  const [state, dispatch] = useReducer(
    reducer,
    { invoice, invoiceItems },
    ({ invoice: initialInvoice, invoiceItems: initialItems }) => getInitialState(initialInvoice, initialItems),
  );
  const [isItemSelectorOpen, setIsItemSelectorOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [changeReason, setChangeReason] = useState('');
  const [sellerProfile, setSellerProfile] = useState<TenantGstProfile | null>(null);
  const [documentType, setDocumentType] = useState<GstDocumentType>(
    invoice?.document_type ?? 'non_gst',
  );
  const [placeOfSupplyStateCode, setPlaceOfSupplyStateCode] = useState<string>(
    invoice?.place_of_supply_state_code ?? '',
  );
  const createOperationRef = useRef<{ payload: string; id: string } | null>(null);

  // Load tenant GST seller profile (local PowerSync DB when available, otherwise API)
  useEffect(() => {
    if (invoice) return; // Edit keeps the invoice's original seller snapshot
    let cancelled = false;

    const loadProfile = async () => {
      try {
        let profile: TenantGstProfile | null = null;
        if (itemLookupTenantId && database) {
          const localProfile = await database.getOptional<
            Omit<TenantGstProfile, 'gst_registered'> & { gst_registered: number | boolean }
          >(
            `SELECT * FROM tenant_gst_profiles WHERE tenant_id = ? LIMIT 1`,
            [itemLookupTenantId],
          );
          if (localProfile) {
            profile = {
              ...localProfile,
              gst_registered: Boolean(localProfile.gst_registered),
            };
          }
        } else if (!itemLookupTenantId) {
          const res = await fetch('/api/gst-profile');
          if (res.ok) {
            profile = (await res.json()) as TenantGstProfile | null;
          }
        }

        if (!cancelled && profile) {
          setSellerProfile(profile);
          if (profile.gst_registered && profile.gstin) {
            setDocumentType('gst_tax_invoice');
          }
        }
      } catch (err) {
        console.error('Could not load seller GST profile:', err);
      }
    };

    void loadProfile();
    return () => {
      cancelled = true;
    };
  }, [database, invoice, itemLookupTenantId]);

  const effectiveSellerSnapshot: GstSellerSnapshot | null = invoice?.seller_gstin
    ? {
        legal_name: invoice.seller_legal_name ?? '',
        trade_name: invoice.seller_trade_name ?? null,
        gstin: invoice.seller_gstin,
        address: invoice.seller_address ?? null,
        state_code: invoice.seller_state_code ?? '',
        state_name: invoice.seller_state_name ?? '',
        profile_version: invoice.seller_profile_version ?? null,
      }
    : sellerProfile?.gst_registered && sellerProfile.gstin
      ? {
          legal_name: sellerProfile.legal_name,
          trade_name: sellerProfile.trade_name ?? null,
          gstin: sellerProfile.gstin,
          address: formatStructuredAddress(sellerProfile),
          state_code: sellerProfile.state_code,
          state_name: sellerProfile.state_name,
          profile_version: sellerProfile.profile_version,
        }
      : null;

  const isGstInvoice = documentType === 'gst_tax_invoice';
  const hasRegisteredSeller = Boolean(effectiveSellerSnapshot?.gstin && effectiveSellerSnapshot?.state_code);
  const canIssueGstInvoice = Boolean(invoice?.document_type === 'gst_tax_invoice' || hasRegisteredSeller);

  // Canonical tax calculation (exact decimal match with Postgres RPC)
  const gstTotals = calculateGstInvoice(
    state.lineItems.map((item) => ({
      quantity: item.quantity,
      rate: item.rate,
      discount_percent: item.discount_percent,
      tax_percent: item.tax_percent,
      hsn_code: item.hsn_code ?? null,
    })),
    {
      document_type: documentType,
      seller_state_code: effectiveSellerSnapshot?.state_code ?? null,
      place_of_supply_state_code: placeOfSupplyStateCode || null,
    },
  );

  const itemsWithAmounts = state.lineItems.map((item, idx) => {
    const calc = gstTotals.lines[idx];
    return {
      ...item,
      amount: calc.line_total,
      baseAmount: calc.base_amount,
      taxAmount: calc.tax_amount,
      discountAmount: calc.discount_amount,
      taxableValue: calc.taxable_value,
      cgstRate: calc.cgst_rate,
      cgstAmount: calc.cgst_amount,
      sgstRate: calc.sgst_rate,
      sgstAmount: calc.sgst_amount,
      igstRate: calc.igst_rate,
      igstAmount: calc.igst_amount,
    };
  });

  const subtotal = gstTotals.subtotal;
  const totalDiscount = gstTotals.discount_amount;
  const taxableAmount = gstTotals.taxable_amount;
  const cgstTotal = gstTotals.cgst_amount;
  const sgstTotal = gstTotals.sgst_amount;
  const igstTotal = gstTotals.igst_amount;
  const totalTax = gstTotals.tax_amount;
  const grandTotal = gstTotals.total_amount;
  
  const actualAmountPaid = state.payment_type === 'cash' ? grandTotal : state.amount_paid;
  const balanceDue = Math.max(0, grandTotal - actualAmountPaid);

  const handlePartySelect = (party: SelectedParty) => {
    dispatch({ type: 'SET_PARTY', payload: party });
    const derivedState = party.state_code || getStateCodeFromGstin(party.gstin);
    if (derivedState) {
      setPlaceOfSupplyStateCode(derivedState);
    } else if (!invoice) {
      setPlaceOfSupplyStateCode('');
    }
  };

  const handleItemQuantityChange = (
    item: Pick<Item, 'id' | 'name' | 'unit' | 'sale_price'> & { hsn_code?: string | null },
    quantity: number,
  ) => {
    const existingItem = state.lineItems.find((lineItem) => lineItem.item_id === item.id);

    if (existingItem) {
      if (quantity === 0) {
        dispatch({ type: 'REMOVE_ITEM', payload: existingItem.tempId });
      } else {
        dispatch({
          type: 'UPDATE_ITEM',
          payload: { tempId: existingItem.tempId, updates: { quantity } },
        });
      }
      return;
    }

    if (quantity > 0) {
      dispatch({
        type: 'ADD_ITEM',
        payload: {
          tempId: tempId(),
          item_id: item.id,
          item_name: item.name,
          hsn_code: item.hsn_code ?? null,
          quantity,
          unit: item.unit,
          rate: item.sale_price || 0,
          tax_percent: 0,
          discount_percent: 0,
        },
      });
    }
  };

  const handleSave = async (saveAndNew = false) => {
    if (!state.party) {
      toast.error('Please select a party.');
      return;
    }
    if (state.lineItems.length === 0) {
      toast.error('Please add at least one item.');
      return;
    }
    if (isGstInvoice && !hasRegisteredSeller) {
      toast.error('Configure your seller GST profile before saving a GST tax invoice.');
      return;
    }
    if (isGstInvoice && !placeOfSupplyStateCode) {
      toast.error('Please select the Place of Supply state before saving this GST invoice.');
      return;
    }
    if (invoice && !changeReason.trim()) {
      toast.error('Please provide a reason for changing this sale.');
      return;
    }

    const gstDetails: GstDetailsInput | undefined = isGstInvoice
      ? {
          document_type: 'gst_tax_invoice',
          tax_calculation_version: GST_CALCULATION_VERSION,
          place_of_supply_state_code: placeOfSupplyStateCode,
          place_of_supply_state_name: getStateName(placeOfSupplyStateCode),
          // Preserve captured seller snapshot on offline creation (per confirmed decision #11)
          seller_snapshot: itemLookupTenantId ? effectiveSellerSnapshot : undefined,
          buyer_snapshot: {
            name: state.party.billing_name || state.party.name,
            gstin: state.party.gstin ?? null,
            registration_type: state.party.gstin ? 'registered' : 'unregistered',
            address: state.party.address ?? null,
            state_code: state.party.state_code ?? getStateCodeFromGstin(state.party.gstin) ?? null,
            state_name: state.party.state_name ?? getStateName(state.party.state_code ?? getStateCodeFromGstin(state.party.gstin)) ?? null,
          },
        }
      : {
          document_type: documentType === 'legacy' ? 'legacy' : 'non_gst',
        };

    setIsSubmitting(true);
    try {
      const payload = {
        invoice_date: state.invoice_date,
        party_id: state.party.id,
        party_name: state.party.name,
        payment_type: state.payment_type,
        payment_method: state.payment_method,
        subtotal,
        total_tax: totalTax,
        total_discount: totalDiscount,
        grand_total: grandTotal,
        amount_paid: actualAmountPaid,
        balance_due: balanceDue,
        notes: state.notes,
        reason: changeReason,
        gst_details: gstDetails,
        items: itemsWithAmounts.map(i => ({
          item_id: i.item_id,
          item_name: i.item_name,
          ...(i.hsn_code ? { hsn_code: i.hsn_code } : {}),
          quantity: i.quantity,
          unit: i.unit,
          rate: i.rate,
          tax_percent: i.tax_percent,
          discount_percent: i.discount_percent,
        }))
      };
      if (!invoice && itemLookupTenantId && getSyncMode() === 'local') {
        if (!database) {
          throw new Error('The offline invoice database is not ready. Reopen this form when the local workspace is available.');
        }

        const localInvoiceId = await saveInvoiceLocally(database, itemLookupTenantId, {
          invoice_date: state.invoice_date,
          invoice_time: state.invoice_time,
          party_id: state.party.id,
          party_name: state.party.name,
          payment_type: state.payment_type,
          payment_method: state.payment_method,
          amount_paid: actualAmountPaid,
          notes: state.notes.trim() || null,
          items: payload.items,
          estimated_total: grandTotal,
          document_type: documentType,
          gst_details: gstDetails ?? null,
          tax_summary: {
            subtotal,
            discount_amount: totalDiscount,
            taxable_amount: taxableAmount,
            cgst_amount: cgstTotal,
            sgst_amount: sgstTotal,
            igst_amount: igstTotal,
            tax_amount: totalTax,
            total_amount: grandTotal,
            supply_type: gstTotals.supply_type,
          },
        });
        createOperationRef.current = null;
        toast.success('Sale recorded locally and queued for sync');

        if (saveAndNew) {
          dispatch({ type: 'RESET' });
          setPlaceOfSupplyStateCode('');
        } else if (onSuccess) {
          onSuccess(localInvoiceId);
        } else {
          router.push(`/sales/${localInvoiceId}`);
        }
        return;
      }

      if (invoice) {
        if (getSyncMode() === 'local') {
          throw new Error('Editing synced sales requires Online mode. Switch to Online on the dashboard, then save again.');
        }
      }

      const serializedPayload = JSON.stringify(payload);
      if (!invoice && createOperationRef.current?.payload !== serializedPayload) {
        createOperationRef.current = { payload: serializedPayload, id: crypto.randomUUID() };
      }

      const res = await fetch(invoice ? `/api/invoices/${invoice.id}` : '/api/invoices', {
        method: invoice ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(!invoice && createOperationRef.current
            ? { 'Idempotency-Key': createOperationRef.current.id }
            : {}),
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || `Failed to ${invoice ? 'update' : 'save'} sale`);
      }

      const data = await res.json() as { id: string };
      if (!invoice) createOperationRef.current = null;
      
      toast.success(invoice ? 'Sale updated successfully' : 'Invoice saved successfully');
      
      if (!invoice && saveAndNew) {
        dispatch({ type: 'RESET' });
      } else if (onSuccess) {
        onSuccess(invoice?.id ?? data.id);
      } else {
        router.push(`/sales/${invoice?.id ?? data.id}`);
      }
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to save sale');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full space-y-5 pb-20 md:pb-0">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 sm:gap-3">
          <Link href="/sales" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Back to sales">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
            {invoice ? `Edit Sale #${invoice.invoice_number}` : 'New Sale'}
          </h1>
        </div>
      </div>

      {!invoice && itemLookupTenantId ? (
        <OfflineInvoiceStatusList tenantId={itemLookupTenantId} />
      ) : null}

      <div className="grid gap-6">
        <Card>
          <CardContent className="space-y-4 p-4 sm:p-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Invoice Date</Label>
                <Input 
                  type="date" 
                  value={state.invoice_date}
                  onChange={(e) => dispatch({ type: 'SET_DATE', payload: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Time</Label>
                <Input 
                  type="time" 
                  value={state.invoice_time}
                  onChange={(e) => dispatch({ type: 'SET_TIME', payload: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Payment Type</Label>
                <ToggleGroup 
                  value={[state.payment_type]} 
                  onValueChange={(val) => {
                    if (val.length > 0) dispatch({ type: 'SET_PAYMENT_TYPE', payload: val[0] as 'cash' | 'credit' });
                  }}
                  className="justify-start"
                >
                  <ToggleGroupItem value="cash" className="px-8">Cash</ToggleGroupItem>
                  <ToggleGroupItem value="credit" className="px-8">Credit</ToggleGroupItem>
                </ToggleGroup>
                
                {state.payment_type === 'cash' && (
                  <div className="pt-2 space-y-2">
                    <Label>Payment Method</Label>
                    <Select
                      items={[
                        { value: 'cash', label: 'Cash' },
                        { value: 'upi', label: 'UPI' },
                        { value: 'bank', label: 'Bank Transfer' },
                      ]}
                      value={state.payment_method}
                      onValueChange={(val) => dispatch({ type: 'SET_PAYMENT_METHOD', payload: val as 'cash' | 'upi' | 'bank' })}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select method" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="upi">UPI</SelectItem>
                        <SelectItem value="bank">Bank Transfer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Party</Label>
              <PartySearch 
                value={state.party} 
                onSelect={handlePartySelect}
                tenantId={!invoice ? itemLookupTenantId : undefined}
              />
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <Label>Invoice Type</Label>
                  <p className="text-xs text-muted-foreground">
                    {isGstInvoice
                      ? 'Tax-exclusive GST breakup (line discount applied before GST).'
                      : hasRegisteredSeller
                        ? 'Non-GST invoice without CGST/SGST/IGST split.'
                        : 'Configure your seller GST profile to enable GST Tax Invoices.'}
                  </p>
                </div>
                {!invoice ? (
                  <div className="flex items-center gap-2">
                    <ToggleGroup
                      value={[documentType === 'gst_tax_invoice' ? 'gst_tax_invoice' : 'non_gst']}
                      onValueChange={(val) => {
                        if (val.length > 0) {
                          const next = val[0] as GstDocumentType;
                          if (next === 'gst_tax_invoice' && !canIssueGstInvoice) {
                            toast.error('Set up your seller GST profile first in GST Settings.');
                            return;
                          }
                          setDocumentType(next);
                        }
                      }}
                    >
                      <ToggleGroupItem value="gst_tax_invoice" className="px-3 text-xs">
                        GST Tax Invoice
                      </ToggleGroupItem>
                      <ToggleGroupItem value="non_gst" className="px-3 text-xs">
                        Non-GST
                      </ToggleGroupItem>
                    </ToggleGroup>
                    {!hasRegisteredSeller ? (
                      <Link
                        href="/settings/gst"
                        className="text-xs font-medium text-primary underline whitespace-nowrap"
                      >
                        Set up GST
                      </Link>
                    ) : null}
                  </div>
                ) : (
                  <Badge variant="outline">
                    {invoice.document_type === 'gst_tax_invoice'
                      ? 'GST Tax Invoice'
                      : invoice.document_type === 'non_gst'
                        ? 'Non-GST Invoice'
                        : 'Legacy / Non-GST'}
                  </Badge>
                )}
              </div>

              {isGstInvoice ? (
                <div className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="place-of-supply">Place of Supply (State) *</Label>
                    <Select
                      items={INDIAN_STATES.map((st) => ({
                        value: st.code,
                        label: `${st.code} — ${st.name}`,
                      }))}
                      value={placeOfSupplyStateCode}
                      onValueChange={(val) => setPlaceOfSupplyStateCode(val ?? '')}
                    >
                      <SelectTrigger id="place-of-supply" className="w-full bg-background">
                        <SelectValue placeholder="Select state..." />
                      </SelectTrigger>
                      <SelectContent>
                        {INDIAN_STATES.map((st) => (
                          <SelectItem key={st.code} value={st.code}>
                            {st.code} — {st.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {!placeOfSupplyStateCode ? (
                      <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        Select a state explicitly before saving (customer has no saved state).
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-col justify-center gap-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground">Supply Type:</span>
                      {gstTotals.supply_type === 'intrastate' ? (
                        <Badge variant="secondary">Intrastate · CGST + SGST</Badge>
                      ) : gstTotals.supply_type === 'interstate' ? (
                        <Badge variant="secondary">Interstate · IGST</Badge>
                      ) : (
                        <span className="text-muted-foreground">Select place of supply</span>
                      )}
                    </div>
                    {effectiveSellerSnapshot ? (
                      <p className="text-muted-foreground">
                        Seller: <span className="font-mono">{effectiveSellerSnapshot.gstin}</span> ({effectiveSellerSnapshot.state_name})
                      </p>
                    ) : null}
                    {state.party?.gstin ? (
                      <p className="text-muted-foreground">
                        Buyer GSTIN: <span className="font-mono">{state.party.gstin}</span>
                      </p>
                    ) : state.party ? (
                      <p className="text-muted-foreground">Buyer: Unregistered</p>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-0">
            <div className="p-4 border-b bg-muted/30 flex justify-between items-center">
              <h3 className="font-semibold">Items</h3>
              <Button size="sm" onClick={() => setIsItemSelectorOpen(true)}>
                <Plus className="w-4 h-4 mr-2" /> Add Item
              </Button>
            </div>
            
            <div className="divide-y">
              {itemsWithAmounts.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground text-sm">
                  No items added yet. Click &apos;Add Item&apos; to start.
                </div>
              ) : (
                itemsWithAmounts.map((item) => (
                  <LineItemRow
                    key={item.tempId}
                    item={item}
                    showGst={isGstInvoice}
                    supplyType={gstTotals.supply_type}
                    onUpdate={(tempId, updates) => dispatch({ type: 'UPDATE_ITEM', payload: { tempId, updates } })}
                    onRemove={(tempId) => dispatch({ type: 'REMOVE_ITEM', payload: tempId })}
                  />
                ))
              )}
            </div>
            
            <div className="flex justify-end bg-muted/10 p-4 sm:p-6">
              <div className="w-full max-w-sm space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-medium">{formatCurrency(subtotal)}</span>
                </div>
                {totalDiscount > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Discount</span>
                    <span className="font-medium text-destructive">-{formatCurrency(totalDiscount)}</span>
                  </div>
                )}
                {isGstInvoice ? (
                  <>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Taxable Value</span>
                      <span className="font-medium">{formatCurrency(taxableAmount)}</span>
                    </div>
                    {gstTotals.supply_type === 'intrastate' ? (
                      <>
                        <div className="flex justify-between text-sm">
                          <span className="text-muted-foreground">CGST</span>
                          <span className="font-medium">{formatCurrency(cgstTotal)}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                          <span className="text-muted-foreground">SGST</span>
                          <span className="font-medium">{formatCurrency(sgstTotal)}</span>
                        </div>
                      </>
                    ) : gstTotals.supply_type === 'interstate' ? (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">IGST</span>
                        <span className="font-medium">{formatCurrency(igstTotal)}</span>
                      </div>
                    ) : null}
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Total GST</span>
                      <span className="font-medium">{formatCurrency(totalTax)}</span>
                    </div>
                  </>
                ) : totalTax > 0 ? (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Tax</span>
                    <span className="font-medium">{formatCurrency(totalTax)}</span>
                  </div>
                ) : null}
                <Separator />
                <div className="flex justify-between text-lg font-bold">
                  <span>Total Amount</span>
                  <span>{formatCurrency(grandTotal)}</span>
                </div>
                {!invoice && itemLookupTenantId && isGstInvoice ? (
                  <p className="text-[11px] text-muted-foreground">
                    Provisional offline estimate. Server validates and recalculates final GST totals on upload.
                  </p>
                ) : null}
                
                {state.payment_type === 'credit' && (
                  <div className="pt-4 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <Label className="whitespace-nowrap">Amount Received</Label>
                      <Input 
                        type="number" 
                        min="0"
                        step="0.01"
                        className="w-32 text-right"
                        value={state.amount_paid || ''}
                        onChange={(e) => dispatch({ type: 'SET_AMOUNT_PAID', payload: parseFloat(e.target.value) || 0 })}
                      />
                    </div>
                    <div className="flex justify-between text-sm font-semibold">
                      <span>Balance Due</span>
                      <span className={balanceDue > 0 ? "text-destructive" : "text-green-600"}>
                        {formatCurrency(balanceDue)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <Label>Notes (Optional)</Label>
            <Textarea 
              placeholder="Add any notes for this sale..." 
              className="mt-2"
              value={state.notes}
              onChange={(e) => dispatch({ type: 'SET_NOTES', payload: e.target.value })}
            />
          </CardContent>
        </Card>
        {invoice && (
          <Card>
            <CardContent className="p-4 sm:p-6">
              <Label htmlFor="sale-change-reason">Reason for change (required)</Label>
              <Textarea
                id="sale-change-reason"
                value={changeReason}
                onChange={(event) => setChangeReason(event.target.value)}
                maxLength={500}
                rows={2}
                className="mt-2"
                placeholder="Explain why this sale is being changed..."
              />
            </CardContent>
          </Card>
        )}
      </div>

      <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-0 right-0 z-40 flex justify-end gap-2 border-t bg-background/95 p-3 backdrop-blur md:static md:gap-3 md:border-t-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        {!invoice && (
          <Button
            variant="outline"
            onClick={() => handleSave(true)}
            disabled={isSubmitting}
          >
            Save & New
          </Button>
        )}
        <Button 
          onClick={() => handleSave(false)}
          disabled={
            isSubmitting ||
            (Boolean(invoice) && !changeReason.trim()) ||
            (isGstInvoice && (!hasRegisteredSeller || !placeOfSupplyStateCode))
          }
        >
          <Save className="w-4 h-4 mr-2" />
          Save
        </Button>
      </div>

      <ItemSelector 
        open={isItemSelectorOpen} 
        onOpenChange={setIsItemSelectorOpen}
        tenantId={itemLookupTenantId}
        selectedItems={state.lineItems.map(({ item_id, quantity, rate }) => ({
          itemId: item_id,
          quantity,
          rate,
        }))}
        onQuantityChange={handleItemQuantityChange}
      />
    </div>
  );
}
