'use client';

import { useState } from 'react';
import { usePowerSyncOrNull } from '@powersync/react';
import { savePartyLocally } from '@/lib/powersync/party-writes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowLeft, UserPlus, CloudUpload } from 'lucide-react';
import { useOfflineScreenMode } from '@/components/powersync/dashboard-screen-preloader';
import {
  INDIAN_STATES,
  formatStructuredAddress,
  getStateCodeFromGstin,
  getStateName,
  normalizeGstin,
  validateGstin,
  type GstRegistrationType,
} from '@/lib/gst';

export function OfflinePartyForm({
  tenantId,
  onSaved,
  onCancel,
}: {
  tenantId: string;
  onSaved?: (partyId: string) => void;
  onCancel?: () => void;
}) {
  const isOfflineMode = useOfflineScreenMode();
  const database = usePowerSyncOrNull();
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [billingName, setBillingName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [type, setType] = useState<'customer' | 'supplier'>('customer');
  const [gstRegistrationType, setGstRegistrationType] = useState<GstRegistrationType>('unregistered');
  const [gstin, setGstin] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [pincode, setPincode] = useState('');

  const normalizedGstin = normalizeGstin(gstin);
  const gstinCheck = normalizedGstin
    ? validateGstin(normalizedGstin, { stateCode: stateCode || null })
    : null;

  const handleGstinChange = (raw: string) => {
    const upper = raw.toUpperCase();
    setGstin(upper);
    if (upper.trim()) setGstRegistrationType('registered');
    if (!stateCode && upper.length >= 2) {
      const derived = getStateCodeFromGstin(upper);
      if (derived) setStateCode(derived);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMessage('Name is required');
      return;
    }
    if (gstRegistrationType === 'registered' && !normalizedGstin) {
      setErrorMessage('GSTIN is required for a registered party.');
      return;
    }
    if (normalizedGstin) {
      const check = validateGstin(normalizedGstin, { stateCode: stateCode || null });
      if (!check.valid) {
        setErrorMessage(check.error);
        return;
      }
    }
    if (!database) {
      setErrorMessage('Offline database is not ready. Reopen when database loads.');
      return;
    }

    setLoading(true);
    setErrorMessage(null);
    try {
      const resolvedState = stateCode || (normalizedGstin ? normalizedGstin.slice(0, 2) : '');
      const formattedAddress = formatStructuredAddress({
        address_line1: addressLine1,
        city,
        state_name: resolvedState ? getStateName(resolvedState) : null,
        state_code: resolvedState || null,
        pincode,
        fallback: address,
      });

      const partyId = await savePartyLocally(database, tenantId, {
        name,
        billing_name: billingName || null,
        phone: phone || null,
        address: formattedAddress ?? (address || null),
        gst_registration_type: normalizedGstin ? 'registered' : gstRegistrationType,
        gstin: normalizedGstin,
        address_line1: addressLine1.trim() || null,
        city: city.trim() || null,
        state_code: resolvedState || null,
        state_name: resolvedState ? getStateName(resolvedState) : null,
        pincode: pincode.trim() || null,
        country: 'India',
        type,
      });

      if (onSaved) {
        onSaved(partyId);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save party locally');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-6 pb-12">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center text-sm font-medium hover:underline text-muted-foreground"
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Parties
        </button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-primary" />
            <CardTitle>{isOfflineMode ? 'Add New Party (Offline)' : 'Add New Party'}</CardTitle>
          </div>
          <p className="text-xs text-muted-foreground">
            {isOfflineMode
              ? 'Saves to this device and syncs when cloud connectivity returns.'
              : 'Adds the party to the catalog and syncs it with the cloud.'}
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMessage && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
                {errorMessage}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="party-name">Name *</Label>
              <Input
                id="party-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ramesh Kumar or Shanti Traders"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="billing-name">Billing / Business Name (Optional)</Label>
              <Input
                id="billing-name"
                value={billingName}
                onChange={(e) => setBillingName(e.target.value)}
                placeholder="Trade name if different from personal name"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="party-phone">Phone Number</Label>
                <Input
                  id="party-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="party-type">Party Type</Label>
                <Select value={type} onValueChange={(val) => setType(val as 'customer' | 'supplier')}>
                  <SelectTrigger id="party-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="customer">Customer</SelectItem>
                    <SelectItem value="supplier">Supplier</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                GST &amp; State Details
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="offline-party-gst-type">GST Status</Label>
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
                    <SelectTrigger id="offline-party-gst-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unregistered">Unregistered</SelectItem>
                      <SelectItem value="registered">Registered</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="offline-party-state">State</Label>
                  <Select
                    items={INDIAN_STATES.map((state) => ({
                      value: state.code,
                      label: `${state.code} — ${state.name}`,
                    }))}
                    value={stateCode}
                    onValueChange={(val) => setStateCode(val ?? '')}
                  >
                    <SelectTrigger id="offline-party-state" className="w-full">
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

              {gstRegistrationType === 'registered' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="offline-party-gstin">GSTIN *</Label>
                  <Input
                    id="offline-party-gstin"
                    value={gstin}
                    onChange={(e) => handleGstinChange(e.target.value)}
                    placeholder="27AABCU9603R1ZM"
                    maxLength={15}
                    className="font-mono uppercase"
                  />
                  {gstinCheck ? (
                    <p className={`text-xs ${gstinCheck.valid ? 'text-emerald-600' : 'text-destructive'}`}>
                      {gstinCheck.valid ? 'Valid GSTIN format & checksum.' : gstinCheck.error}
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="offline-party-address-line1">Street / Locality</Label>
                <Input
                  id="offline-party-address-line1"
                  value={addressLine1}
                  onChange={(e) => setAddressLine1(e.target.value)}
                  placeholder="Shop number, street, area"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="offline-party-city">City</Label>
                  <Input
                    id="offline-party-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="City"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="offline-party-pincode">PIN Code</Label>
                  <Input
                    id="offline-party-pincode"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                    placeholder="PIN"
                    maxLength={10}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="party-address">Billing Address Notes (Optional)</Label>
              <Textarea
                id="party-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Additional address notes..."
                rows={2}
              />
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
                Cancel
              </Button>
              <Button type="submit" disabled={loading} className="gap-2">
                <CloudUpload className="h-4 w-4" />
                {loading ? 'Saving...' : isOfflineMode ? 'Save Party Locally' : 'Save Party'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
