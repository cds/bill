'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { CheckCircle2, Info, Save } from 'lucide-react';
import { toast } from 'sonner';
import {
  INDIAN_STATES,
  getStateCodeFromGstin,
  normalizeGstin,
  validateGstin,
} from '@/lib/gst';
import type { TenantGstProfile } from '@/lib/supabase/types';

export function GstProfileForm({
  initialProfile,
  canEdit,
}: {
  initialProfile: TenantGstProfile | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [legalName, setLegalName] = useState(initialProfile?.legal_name ?? '');
  const [tradeName, setTradeName] = useState(initialProfile?.trade_name ?? '');
  const [gstRegistered, setGstRegistered] = useState(initialProfile?.gst_registered ?? true);
  const [gstin, setGstin] = useState(initialProfile?.gstin ?? '');
  const [upiId, setUpiId] = useState(initialProfile?.upi_id ?? '');
  const [addressLine1, setAddressLine1] = useState(initialProfile?.address_line1 ?? '');
  const [addressLine2, setAddressLine2] = useState(initialProfile?.address_line2 ?? '');
  const [city, setCity] = useState(initialProfile?.city ?? '');
  const [stateCode, setStateCode] = useState(initialProfile?.state_code ?? '');
  const [pincode, setPincode] = useState(initialProfile?.pincode ?? '');
  const [country, setCountry] = useState(initialProfile?.country ?? 'India');
  const [profileVersion, setProfileVersion] = useState(initialProfile?.profile_version ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedGstin = normalizeGstin(gstin);
  const gstinCheck = normalizedGstin
    ? validateGstin(normalizedGstin, { stateCode: stateCode || null })
    : null;

  const handleGstinChange = (raw: string) => {
    const upper = raw.toUpperCase();
    setGstin(upper);
    if (!stateCode && upper.length >= 2) {
      const derivedState = getStateCodeFromGstin(upper);
      if (derivedState) setStateCode(derivedState);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canEdit) return;
    setError(null);

    if (!legalName.trim()) {
      setError('Legal business name is required.');
      return;
    }
    if (!addressLine1.trim()) {
      setError('Registered address line 1 is required.');
      return;
    }
    if (!city.trim()) {
      setError('City is required.');
      return;
    }
    if (!stateCode) {
      setError('Select the registered state.');
      return;
    }
    if (gstRegistered) {
      const check = validateGstin(gstin, { stateCode });
      if (!check.valid) {
        setError(check.error);
        return;
      }
    } else if (normalizedGstin) {
      const check = validateGstin(normalizedGstin, { stateCode });
      if (!check.valid) {
        setError(check.error);
        return;
      }
    }

    setSaving(true);
    try {
      const response = await fetch('/api/gst-profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legal_name: legalName.trim(),
          trade_name: tradeName.trim() || null,
          gst_registered: gstRegistered,
          gstin: gstRegistered ? normalizedGstin : normalizedGstin,
          upi_id: upiId.trim() || null,
          address_line1: addressLine1.trim(),
          address_line2: addressLine2.trim() || null,
          city: city.trim(),
          state_code: stateCode,
          pincode: pincode.trim() || null,
          country: country.trim() || 'India',
        }),
      });
      const result = await response.json().catch(() => null) as (TenantGstProfile & { error?: string }) | null;
      if (!response.ok) {
        throw new Error(result?.error || 'Failed to save GST profile.');
      }
      if (result?.profile_version) {
        setProfileVersion(result.profile_version);
      }
      toast.success('Seller GST profile saved');
      router.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save GST profile.';
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription className="text-xs leading-relaxed">
          Initial GST release supports standard taxable supplies with tax-exclusive user-entered rates,
          per-line 2-decimal rounding, and CGST/SGST (intrastate) or IGST (interstate) breakup.
          E-invoicing/IRN, government invoice QR codes, e-way bills, reverse charge, exports/SEZ, composition scheme,
          UTGST, and cess are not included. Changes here only affect future invoices — issued invoices
          keep their original snapshot.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Seller GST Profile</CardTitle>
              <CardDescription>
                One GST registration and registered business address per business tenant.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {profileVersion !== null ? (
                <Badge variant="outline">Version {profileVersion}</Badge>
              ) : (
                <Badge variant="secondary">Not configured</Badge>
              )}
              {initialProfile?.gst_registered ? (
                <Badge className="gap-1 bg-emerald-600 text-white hover:bg-emerald-600">
                  <CheckCircle2 className="h-3 w-3" /> Registered
                </Badge>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            {error ? (
              <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </div>
            ) : null}

            <div className="flex items-center justify-between rounded-lg border p-3.5">
              <div>
                <Label htmlFor="gst-registered" className="text-sm font-medium">
                  GST Registered Seller
                </Label>
                <p className="text-xs text-muted-foreground">
                  Turn on to issue GST Tax Invoices with CGST/SGST/IGST breakup.
                </p>
              </div>
              <input
                id="gst-registered"
                type="checkbox"
                checked={gstRegistered}
                disabled={!canEdit}
                onChange={(event) => setGstRegistered(event.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="legal-name">Legal Name *</Label>
                <Input
                  id="legal-name"
                  value={legalName}
                  disabled={!canEdit}
                  onChange={(event) => setLegalName(event.target.value)}
                  placeholder="Registered legal entity name"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="trade-name">Trade Name (Optional)</Label>
                <Input
                  id="trade-name"
                  value={tradeName}
                  disabled={!canEdit}
                  onChange={(event) => setTradeName(event.target.value)}
                  placeholder="Brand / DBA name"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="seller-upi-id">Merchant UPI ID (Optional)</Label>
              <Input
                id="seller-upi-id"
                value={upiId}
                disabled={!canEdit}
                onChange={(event) => setUpiId(event.target.value)}
                placeholder="business@bank"
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                Used to create a payment QR for the invoice balance due. Keep this blank to hide payment QR codes.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="seller-gstin">
                  GSTIN {gstRegistered ? '*' : '(Optional)'}
                </Label>
                <Input
                  id="seller-gstin"
                  value={gstin}
                  disabled={!canEdit}
                  onChange={(event) => handleGstinChange(event.target.value)}
                  placeholder="27AABCU9603R1ZM"
                  maxLength={15}
                  className="font-mono uppercase"
                  required={gstRegistered}
                />
                {gstinCheck ? (
                  <p className={`text-xs ${gstinCheck.valid ? 'text-emerald-600' : 'text-destructive'}`}>
                    {gstinCheck.valid
                      ? 'Format and checksum look valid (no external lookup performed).'
                      : gstinCheck.error}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="seller-state">Registered State *</Label>
                <Select
                  items={INDIAN_STATES.map((state) => ({
                    value: state.code,
                    label: `${state.code} — ${state.name}`,
                  }))}
                  value={stateCode}
                  disabled={!canEdit}
                  onValueChange={(value) => {
                    if (value) setStateCode(value);
                  }}
                >
                  <SelectTrigger id="seller-state" className="w-full">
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="address-line1">Address Line 1 *</Label>
                <Input
                  id="address-line1"
                  value={addressLine1}
                  disabled={!canEdit}
                  onChange={(event) => setAddressLine1(event.target.value)}
                  placeholder="Building, street, industrial area"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="address-line2">Address Line 2 (Optional)</Label>
                <Input
                  id="address-line2"
                  value={addressLine2}
                  disabled={!canEdit}
                  onChange={(event) => setAddressLine2(event.target.value)}
                  placeholder="Landmark, area, phase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="seller-city">City *</Label>
                <Input
                  id="seller-city"
                  value={city}
                  disabled={!canEdit}
                  onChange={(event) => setCity(event.target.value)}
                  placeholder="e.g. Pune"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="seller-pincode">PIN Code (Optional)</Label>
                <Input
                  id="seller-pincode"
                  value={pincode}
                  disabled={!canEdit}
                  onChange={(event) => setPincode(event.target.value)}
                  placeholder="e.g. 411001"
                  maxLength={10}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="seller-country">Country</Label>
                <Input
                  id="seller-country"
                  value={country}
                  disabled={!canEdit}
                  onChange={(event) => setCountry(event.target.value)}
                  placeholder="India"
                />
              </div>
            </div>

            {canEdit ? (
              <div className="flex justify-end pt-2">
                <Button type="submit" disabled={saving}>
                  <Save className="mr-2 h-4 w-4" />
                  {saving ? 'Saving...' : 'Save GST Profile'}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only tenant administrators can edit the seller GST profile.
              </p>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
