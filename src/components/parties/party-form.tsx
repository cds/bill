'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Party } from '@/lib/supabase/types';
import {
  INDIAN_STATES,
  formatStructuredAddress,
  getStateCodeFromGstin,
  getStateName,
  normalizeGstin,
  validateGstin,
  type GstRegistrationType,
} from '@/lib/gst';

export function PartyForm({
  party,
  open,
  onOpenChange,
  onSaved,
}: {
  party?: Party;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [name, setName] = useState(party?.name || '');
  const [phone, setPhone] = useState(party?.phone || '');
  const [address, setAddress] = useState(party?.address || '');
  const [type, setType] = useState(party?.type || 'customer');
  const [gstRegistrationType, setGstRegistrationType] = useState<GstRegistrationType>(
    party?.gst_registration_type || (party?.gstin ? 'registered' : 'unregistered'),
  );
  const [gstin, setGstin] = useState(party?.gstin || '');
  const [addressLine1, setAddressLine1] = useState(party?.address_line1 || '');
  const [city, setCity] = useState(party?.city || '');
  const [stateCode, setStateCode] = useState(party?.state_code || '');
  const [pincode, setPincode] = useState(party?.pincode || '');
  const [reason, setReason] = useState('');

  const normalizedGstin = normalizeGstin(gstin);
  const gstinCheck = normalizedGstin
    ? validateGstin(normalizedGstin, { stateCode: stateCode || null })
    : null;

  const handleGstinChange = (raw: string) => {
    const upper = raw.toUpperCase();
    setGstin(upper);
    if (upper.trim()) {
      setGstRegistrationType('registered');
    }
    if (!stateCode && upper.length >= 2) {
      const derived = getStateCodeFromGstin(upper);
      if (derived) setStateCode(derived);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (gstRegistrationType === 'registered' && !normalizedGstin) {
      setErrorMessage('GSTIN is required for a GST-registered party.');
      return;
    }
    if (normalizedGstin) {
      const check = validateGstin(normalizedGstin, { stateCode: stateCode || null });
      if (!check.valid) {
        setErrorMessage(check.error);
        return;
      }
    }

    setLoading(true);
    try {
      const url = party ? `/api/parties/${party.id}` : '/api/parties';
      const method = party ? 'PATCH' : 'POST';
      const resolvedState = stateCode || (normalizedGstin ? normalizedGstin.slice(0, 2) : '');
      const formattedAddress = formatStructuredAddress({
        address_line1: addressLine1,
        city,
        state_name: resolvedState ? getStateName(resolvedState) : null,
        state_code: resolvedState || null,
        pincode,
        fallback: address,
      });

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          phone,
          address: formattedAddress ?? address,
          type,
          gst_registration_type: normalizedGstin ? 'registered' : gstRegistrationType,
          gstin: normalizedGstin,
          address_line1: addressLine1.trim() || null,
          city: city.trim() || null,
          state_code: resolvedState || null,
          pincode: pincode.trim() || null,
          ...(party ? { reason } : {}),
        }),
      });

      if (!res.ok) {
        const response = await res.json().catch(() => null);
        throw new Error(response?.error || 'Failed to save party');
      }

      onSaved();
      setReason('');
      onOpenChange(false);
      router.refresh();
    } catch (error) {
      console.error(error);
      setErrorMessage(error instanceof Error ? error.message : 'Failed to save party');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open}     onOpenChange={(nextOpen) => {
      if (!nextOpen) setReason('');
      onOpenChange(nextOpen);
    }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{party ? 'Edit Party' : 'Add Party'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
          <div className="space-y-2">
            <Label htmlFor="name">Name *</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="type">Type</Label>
              <Select value={type} onValueChange={(val) => val && setType(val as 'customer' | 'supplier')}>
                <SelectTrigger>
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="customer">Customer</SelectItem>
                  <SelectItem value="supplier">Supplier</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Phone</Label>
              <Input
                id="phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              GST &amp; Billing Address
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="party-gst-type">GST Status</Label>
                <Select
                  items={[
                    { value: 'unregistered', label: 'Unregistered' },
                    { value: 'registered', label: 'Registered' },
                  ]}
                  value={gstRegistrationType}
                  onValueChange={(val) => {
                    if (val === 'registered' || val === 'unregistered') {
                      setGstRegistrationType(val);
                      if (val === 'unregistered') setGstin('');
                    }
                  }}
                >
                  <SelectTrigger id="party-gst-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unregistered">Unregistered</SelectItem>
                    <SelectItem value="registered">Registered</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-state-code">State</Label>
                <Select
                  items={INDIAN_STATES.map((state) => ({
                    value: state.code,
                    label: `${state.code} — ${state.name}`,
                  }))}
                  value={stateCode}
                  onValueChange={(val) => setStateCode(val ?? '')}
                >
                  <SelectTrigger id="party-state-code" className="w-full">
                    <SelectValue placeholder="Select state" />
                  </SelectTrigger>
                  <SelectContent>
                    {INDIAN_STATES.map((state) => (
                      <SelectItem key={state.code} value={state.code}>
                        {state.code} — {state.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {gstRegistrationType === 'registered' && (
              <div className="space-y-1.5">
                <Label htmlFor="party-gstin">GSTIN *</Label>
                <Input
                  id="party-gstin"
                  value={gstin}
                  onChange={(e) => handleGstinChange(e.target.value)}
                  placeholder="27AABCU9603R1ZM"
                  maxLength={15}
                  className="font-mono uppercase"
                />
                {gstinCheck && (
                  <p className={`text-xs ${gstinCheck.valid ? 'text-emerald-600' : 'text-destructive'}`}>
                    {gstinCheck.valid ? 'Valid GSTIN format & checksum.' : gstinCheck.error}
                  </p>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="party-city">City</Label>
                <Input
                  id="party-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-pincode">PIN Code</Label>
                <Input
                  id="party-pincode"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="PIN"
                  maxLength={10}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="party-address-line1">Street / Area</Label>
              <Input
                id="party-address-line1"
                value={addressLine1}
                onChange={(e) => setAddressLine1(e.target.value)}
                placeholder="Building, street, locality"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="address">Address Notes (Optional)</Label>
            <Textarea
              id="address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={2}
            />
          </div>
          {party && (
            <div className="space-y-2">
              <Label htmlFor="party-change-reason">Reason for change (required)</Label>
              <Textarea
                id="party-change-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={500}
                required
              />
            </div>
          )}
          <div className="flex justify-end space-x-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading || (Boolean(party) && !reason.trim())}>
              {loading ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
