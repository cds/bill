// ============================================================
// India GST Core Library — Canonical Validation & Calculation
// Single TypeScript source of truth shared by UI, API, and tests.
// Matches Postgres NUMERIC(12,2) ROUND half-away-from-zero math
// in supabase/migrations/012_gst_invoicing.sql.
//
// Confirmed Initial Release Scope:
// - Standard taxable supplies only (no exemptions/nil/RCM/export/SEZ/composition/UTGST/cess)
// - Tax-exclusive pricing; line discounts applied before GST
// - Each GST component rounded per line to 2 decimal places
// - Intrastate => CGST (rate/2) + SGST (rate/2); Interstate => IGST (rate)
// - GSTIN format + mod-36 checksum validation only (no external lookup)
// ============================================================

export const GST_CALCULATION_VERSION = 'gst_v1' as const;

export const GST_COMMON_RATES = [0, 5, 12, 18, 28] as const;

export type GstDocumentType = 'legacy' | 'non_gst' | 'gst_tax_invoice';
export type GstRegistrationType = 'registered' | 'unregistered';
export type GstSupplyType = 'intrastate' | 'interstate';

export type IndianState = {
  code: string;
  name: string;
};

/**
 * Official Indian GST State & UT codes (01-38).
 * Note: For the initial release, intrastate supplies in both States and UTs
 * split tax into CGST + SGST (UTGST is explicitly deferred).
 */
export const INDIAN_STATES: readonly IndianState[] = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '28', name: 'Andhra Pradesh (Old)' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
] as const;

const STATE_BY_CODE = new Map<string, string>(
  INDIAN_STATES.map((state) => [state.code, state.name]),
);

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function normalizeGstin(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  return normalized.length > 0 ? normalized : null;
}

export function normalizeStateCode(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

export function getStateName(stateCode: string | null | undefined): string | null {
  const code = normalizeStateCode(stateCode);
  if (!code) return null;
  return STATE_BY_CODE.get(code) ?? null;
}

export function isValidStateCode(stateCode: string | null | undefined): boolean {
  return getStateName(stateCode) !== null;
}

export function getStateCodeFromGstin(gstin: string | null | undefined): string | null {
  const normalized = normalizeGstin(gstin);
  if (!normalized || normalized.length < 2) return null;
  const prefix = normalized.slice(0, 2);
  return isValidStateCode(prefix) ? prefix : null;
}

/**
 * Computes the expected 15th check digit for a 14-character GSTIN prefix
 * using the official Indian GST mod-36 checksum algorithm.
 */
export function computeGstinCheckDigit(first14: string): string | null {
  if (first14.length !== 14) return null;
  let sum = 0;
  for (let index = 0; index < 14; index += 1) {
    const codePoint = GSTIN_CHARS.indexOf(first14[index]);
    if (codePoint < 0) return null;
    const factor = index % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  const checkCodePoint = (36 - (sum % 36)) % 36;
  return GSTIN_CHARS[checkCodePoint];
}

export function validateGstin(
  rawGstin: string | null | undefined,
  options?: { stateCode?: string | null },
): { valid: true; normalized: string; stateCode: string } | { valid: false; error: string } {
  const normalized = normalizeGstin(rawGstin);
  if (!normalized) {
    return { valid: false, error: 'GSTIN is required.' };
  }
  if (normalized.length !== 15) {
    return { valid: false, error: 'GSTIN must be exactly 15 characters.' };
  }
  if (!GSTIN_PATTERN.test(normalized)) {
    return { valid: false, error: 'GSTIN format is invalid (expected e.g. 27AABCU9603R1ZM).' };
  }
  const stateCode = normalized.slice(0, 2);
  if (!isValidStateCode(stateCode)) {
    return { valid: false, error: `GSTIN state code "${stateCode}" is not a valid Indian GST state code.` };
  }
  const expectedCheck = computeGstinCheckDigit(normalized.slice(0, 14));
  if (expectedCheck !== normalized[14]) {
    return { valid: false, error: 'GSTIN checksum is invalid. Please double-check the number.' };
  }
  const explicitState = normalizeStateCode(options?.stateCode);
  if (explicitState && explicitState !== stateCode) {
    return {
      valid: false,
      error: `GSTIN state code (${stateCode}) does not match selected state (${explicitState}).`,
    };
  }
  return { valid: true, normalized, stateCode };
}

export function isValidGstin(rawGstin: string | null | undefined): boolean {
  return validateGstin(rawGstin).valid;
}

export function formatStructuredAddress(parts: {
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state_name?: string | null;
  state_code?: string | null;
  pincode?: string | null;
  country?: string | null;
  fallback?: string | null;
}): string | null {
  const segments = [
    parts.address_line1?.trim(),
    parts.address_line2?.trim(),
    [parts.city?.trim(), parts.pincode?.trim()].filter(Boolean).join(' - '),
    parts.state_name?.trim()
      ? (parts.state_code?.trim()
          ? `${parts.state_name.trim()} (${parts.state_code.trim()})`
          : parts.state_name.trim())
      : null,
    parts.country?.trim() && parts.country.trim().toLowerCase() !== 'india'
      ? parts.country.trim()
      : null,
  ].filter((segment): segment is string => Boolean(segment));

  if (segments.length > 0) return segments.join(', ');
  const fallback = parts.fallback?.trim();
  return fallback && fallback.length > 0 ? fallback : null;
}

// ============================================================
// Exact Decimal Rounding (matches Postgres ROUND(numeric, 2))
// Uses BigInt scaled integers to eliminate IEEE-754 float drift
// (e.g., 1.005 rounds to 1.01, never 1.00).
// ============================================================

type ScaledDecimal = {
  value: bigint;
  scale: number;
};

function parseDecimal(input: number | string): ScaledDecimal {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return { value: BigInt(0), scale: 0 };
    // Avoid scientific notation for normal financial numbers
    const str = input.toFixed(Math.min(10, Math.max(0, decimalPlacesOfNumber(input))));
    return parseDecimalString(str);
  }
  return parseDecimalString(input.trim());
}

function decimalPlacesOfNumber(num: number): number {
  const str = String(num);
  if (str.includes('e-') || str.includes('E-')) {
    const [, exp] = str.split(/[eE]-/);
    const mantissa = str.split(/[eE]/)[0];
    const frac = mantissa.split('.')[1]?.length ?? 0;
    return frac + Number(exp);
  }
  return str.split('.')[1]?.length ?? 0;
}

function parseDecimalString(str: string): ScaledDecimal {
  if (!str) return { value: BigInt(0), scale: 0 };
  const negative = str.startsWith('-');
  const unsigned = negative || str.startsWith('+') ? str.slice(1) : str;
  const [intPartRaw = '0', fracPartRaw = ''] = unsigned.split('.');
  const intPart = intPartRaw.replace(/[^0-9]/g, '') || '0';
  const fracPart = fracPartRaw.replace(/[^0-9]/g, '');
  const digits = BigInt(intPart + fracPart);
  return {
    value: negative ? -digits : digits,
    scale: fracPart.length,
  };
}

function pow10(exponent: number): bigint {
  return BigInt(10) ** BigInt(exponent);
}

/**
 * Divides a ScaledDecimal by 10^extraDivScale and rounds half-away-from-zero to targetScale decimals.
 */
function roundScaled(decimal: ScaledDecimal, targetScale: number, extraDivScale = 0): number {
  const totalScale = decimal.scale + extraDivScale;
  if (totalScale <= targetScale) {
    const factor = pow10(targetScale - totalScale);
    return Number(decimal.value * factor) / Math.pow(10, targetScale);
  }

  const drop = totalScale - targetScale;
  const divisor = pow10(drop);
  const absVal = decimal.value < BigInt(0) ? -decimal.value : decimal.value;
  const quotient = absVal / divisor;
  const remainder = absVal % divisor;
  const half = divisor / BigInt(2);
  const roundedAbs = remainder >= half ? quotient + BigInt(1) : quotient;
  const signed = decimal.value < BigInt(0) ? -roundedAbs : roundedAbs;
  return Number(signed) / Math.pow(10, targetScale);
}

export function round2(value: number | string): number {
  return roundScaled(parseDecimal(value), 2);
}

function mulThenRound2(a: number | string, b: number | string, extraDivScale = 0): number {
  const da = parseDecimal(a);
  const db = parseDecimal(b);
  return roundScaled({ value: da.value * db.value, scale: da.scale + db.scale }, 2, extraDivScale);
}

function toPaise(value: number): bigint {
  const d = parseDecimal(value);
  if (d.scale <= 2) return d.value * pow10(2 - d.scale);
  return BigInt(Math.round(round2(value) * 100));
}

function fromPaise(paise: bigint): number {
  return Number(paise) / 100;
}

// ============================================================
// Canonical GST Snapshot Types
// ============================================================

export type GstSellerSnapshot = {
  legal_name: string;
  trade_name?: string | null;
  gstin: string;
  address: string | null;
  state_code: string;
  state_name: string;
  profile_version?: number | null;
};

export type GstBuyerSnapshot = {
  name: string;
  gstin?: string | null;
  registration_type: GstRegistrationType;
  address?: string | null;
  state_code?: string | null;
  state_name?: string | null;
};

export type GstDetailsInput = {
  document_type: GstDocumentType;
  tax_calculation_version?: string;
  place_of_supply_state_code?: string | null;
  place_of_supply_state_name?: string | null;
  seller_snapshot?: GstSellerSnapshot | null;
  buyer_snapshot?: GstBuyerSnapshot | null;
};

export type GstLineInput = {
  quantity: number;
  rate: number;
  discount_percent: number;
  tax_percent: number;
  hsn_code?: string | null;
};

export type GstLineBreakdown = {
  base_amount: number;
  discount_amount: number;
  taxable_value: number;
  tax_percent: number;
  cgst_rate: number;
  cgst_amount: number;
  sgst_rate: number;
  sgst_amount: number;
  igst_rate: number;
  igst_amount: number;
  tax_amount: number;
  line_total: number;
  hsn_code: string | null;
};

export type GstInvoiceTotals = {
  document_type: GstDocumentType;
  supply_type: GstSupplyType | null;
  subtotal: number;
  discount_amount: number;
  taxable_amount: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  tax_amount: number;
  total_amount: number;
  lines: GstLineBreakdown[];
};

export function determineSupplyType(
  sellerStateCode: string,
  placeOfSupplyStateCode: string,
): GstSupplyType {
  return sellerStateCode.trim() === placeOfSupplyStateCode.trim()
    ? 'intrastate'
    : 'interstate';
}

export function calculateGstLine(
  line: GstLineInput,
  supplyType: GstSupplyType | null,
): GstLineBreakdown {
  const base_amount = mulThenRound2(line.quantity, line.rate);
  const discount_amount = mulThenRound2(base_amount, line.discount_percent, 2);
  const taxable_value = fromPaise(toPaise(base_amount) - toPaise(discount_amount));
  const rate = Number(line.tax_percent) || 0;
  const hsn_code = line.hsn_code?.trim() ? line.hsn_code.trim() : null;

  if (supplyType === 'intrastate') {
    const halfRateDecimal = parseDecimal(rate);
    const halfRate = roundScaled(
      { value: halfRateDecimal.value * BigInt(5), scale: halfRateDecimal.scale + 1 },
      2,
    );
    const cgst_amount = mulThenRound2(taxable_value, halfRate, 2);
    const sgst_amount = mulThenRound2(taxable_value, halfRate, 2);
    const tax_amount = fromPaise(toPaise(cgst_amount) + toPaise(sgst_amount));
    const line_total = fromPaise(toPaise(taxable_value) + toPaise(tax_amount));
    return {
      base_amount,
      discount_amount,
      taxable_value,
      tax_percent: rate,
      cgst_rate: halfRate,
      cgst_amount,
      sgst_rate: halfRate,
      sgst_amount,
      igst_rate: 0,
      igst_amount: 0,
      tax_amount,
      line_total,
      hsn_code,
    };
  }

  if (supplyType === 'interstate') {
    const igst_amount = mulThenRound2(taxable_value, rate, 2);
    const line_total = fromPaise(toPaise(taxable_value) + toPaise(igst_amount));
    return {
      base_amount,
      discount_amount,
      taxable_value,
      tax_percent: rate,
      cgst_rate: 0,
      cgst_amount: 0,
      sgst_rate: 0,
      sgst_amount: 0,
      igst_rate: rate,
      igst_amount,
      tax_amount: igst_amount,
      line_total,
      hsn_code,
    };
  }

  // Legacy / Non-GST generic tax calculation
  const tax_amount = mulThenRound2(taxable_value, rate, 2);
  const line_total = fromPaise(toPaise(taxable_value) + toPaise(tax_amount));
  return {
    base_amount,
    discount_amount,
    taxable_value,
    tax_percent: rate,
    cgst_rate: 0,
    cgst_amount: 0,
    sgst_rate: 0,
    sgst_amount: 0,
    igst_rate: 0,
    igst_amount: 0,
    tax_amount,
    line_total,
    hsn_code,
  };
}

export function calculateGstInvoice(
  lines: GstLineInput[],
  options: {
    document_type: GstDocumentType;
    seller_state_code?: string | null;
    place_of_supply_state_code?: string | null;
  },
): GstInvoiceTotals {
  const supply_type =
    options.document_type === 'gst_tax_invoice' &&
    isValidStateCode(options.seller_state_code) &&
    isValidStateCode(options.place_of_supply_state_code)
      ? determineSupplyType(
          options.seller_state_code!.trim(),
          options.place_of_supply_state_code!.trim(),
        )
      : null;

  const calculatedLines = lines.map((line) => calculateGstLine(line, supply_type));

  let subtotalP = BigInt(0);
  let discountP = BigInt(0);
  let taxableP = BigInt(0);
  let cgstP = BigInt(0);
  let sgstP = BigInt(0);
  let igstP = BigInt(0);
  let taxP = BigInt(0);
  let totalP = BigInt(0);

  for (const line of calculatedLines) {
    subtotalP += toPaise(line.base_amount);
    discountP += toPaise(line.discount_amount);
    taxableP += toPaise(line.taxable_value);
    cgstP += toPaise(line.cgst_amount);
    sgstP += toPaise(line.sgst_amount);
    igstP += toPaise(line.igst_amount);
    taxP += toPaise(line.tax_amount);
    totalP += toPaise(line.line_total);
  }

  return {
    document_type: options.document_type,
    supply_type,
    subtotal: fromPaise(subtotalP),
    discount_amount: fromPaise(discountP),
    taxable_amount: fromPaise(taxableP),
    cgst_amount: fromPaise(cgstP),
    sgst_amount: fromPaise(sgstP),
    igst_amount: fromPaise(igstP),
    tax_amount: fromPaise(taxP),
    total_amount: fromPaise(totalP),
    lines: calculatedLines,
  };
}

export type HsnSummaryRow = {
  hsn_code: string;
  tax_percent: number;
  taxable_value: number;
  cgst_rate: number;
  cgst_amount: number;
  sgst_rate: number;
  sgst_amount: number;
  igst_rate: number;
  igst_amount: number;
  total_tax: number;
};

export function summarizeByHsn(
  lines: Array<{
    hsn_code?: string | null;
    tax_percent: number;
    taxable_value?: number | null;
    cgst_rate?: number | null;
    cgst_amount?: number | null;
    sgst_rate?: number | null;
    sgst_amount?: number | null;
    igst_rate?: number | null;
    igst_amount?: number | null;
    tax_amount?: number | null;
  }>,
): HsnSummaryRow[] {
  const buckets = new Map<string, {
    hsn_code: string;
    tax_percent: number;
    cgst_rate: number;
    sgst_rate: number;
    igst_rate: number;
    taxableP: bigint;
    cgstP: bigint;
    sgstP: bigint;
    igstP: bigint;
    taxP: bigint;
  }>();

  for (const line of lines) {
    const hsn = line.hsn_code?.trim() || '—';
    const rate = Number(line.tax_percent) || 0;
    const key = `${hsn}::${rate}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        hsn_code: hsn,
        tax_percent: rate,
        cgst_rate: Number(line.cgst_rate ?? 0),
        sgst_rate: Number(line.sgst_rate ?? 0),
        igst_rate: Number(line.igst_rate ?? 0),
        taxableP: BigInt(0),
        cgstP: BigInt(0),
        sgstP: BigInt(0),
        igstP: BigInt(0),
        taxP: BigInt(0),
      };
      buckets.set(key, bucket);
    }
    const cgst = Number(line.cgst_amount ?? 0);
    const sgst = Number(line.sgst_amount ?? 0);
    const igst = Number(line.igst_amount ?? 0);
    bucket.taxableP += toPaise(Number(line.taxable_value ?? 0));
    bucket.cgstP += toPaise(cgst);
    bucket.sgstP += toPaise(sgst);
    bucket.igstP += toPaise(igst);
    bucket.taxP += toPaise(line.tax_amount ?? cgst + sgst + igst);
  }

  return [...buckets.values()].map((b) => ({
    hsn_code: b.hsn_code,
    tax_percent: b.tax_percent,
    taxable_value: fromPaise(b.taxableP),
    cgst_rate: b.cgst_rate,
    cgst_amount: fromPaise(b.cgstP),
    sgst_rate: b.sgst_rate,
    sgst_amount: fromPaise(b.sgstP),
    igst_rate: b.igst_rate,
    igst_amount: fromPaise(b.igstP),
    total_tax: fromPaise(b.taxP),
  }));
}

/**
 * Validates an API `gst_details` payload and returns either normalized details
 * or a clear field-level error message.
 */
export function validateGstDetailsPayload(
  raw: unknown,
): { valid: true; value: GstDetailsInput } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'GST details must be an object.' };
  }
  const input = raw as Record<string, unknown>;
  const docType = input.document_type;
  if (docType !== 'legacy' && docType !== 'non_gst' && docType !== 'gst_tax_invoice') {
    return {
      valid: false,
      error: 'Invalid document_type. Expected legacy, non_gst, or gst_tax_invoice.',
    };
  }

  if (docType !== 'gst_tax_invoice') {
    return { valid: true, value: { document_type: docType } };
  }

  const posCode = normalizeStateCode(
    typeof input.place_of_supply_state_code === 'string' ? input.place_of_supply_state_code : null,
  );
  if (!posCode || !isValidStateCode(posCode)) {
    return {
      valid: false,
      error: 'Place of supply state is required for a GST tax invoice.',
    };
  }

  let sellerSnapshot: GstSellerSnapshot | null = null;
  if (input.seller_snapshot !== undefined && input.seller_snapshot !== null) {
    if (typeof input.seller_snapshot !== 'object' || Array.isArray(input.seller_snapshot)) {
      return { valid: false, error: 'Invalid seller GST snapshot.' };
    }
    const seller = input.seller_snapshot as Record<string, unknown>;
    const legalName = typeof seller.legal_name === 'string' ? seller.legal_name.trim() : '';
    if (!legalName) {
      return { valid: false, error: 'Seller legal name is required for a GST tax invoice.' };
    }
    const sellerState = normalizeStateCode(
      typeof seller.state_code === 'string' ? seller.state_code : null,
    );
    if (!sellerState || !isValidStateCode(sellerState)) {
      return { valid: false, error: 'Seller registered state code is invalid.' };
    }
    const gstinCheck = validateGstin(
      typeof seller.gstin === 'string' ? seller.gstin : null,
      { stateCode: sellerState },
    );
    if (!gstinCheck.valid) {
      return { valid: false, error: `Seller ${gstinCheck.error}` };
    }
    sellerSnapshot = {
      legal_name: legalName,
      trade_name: typeof seller.trade_name === 'string' && seller.trade_name.trim()
        ? seller.trade_name.trim()
        : null,
      gstin: gstinCheck.normalized,
      address: typeof seller.address === 'string' && seller.address.trim()
        ? seller.address.trim()
        : null,
      state_code: sellerState,
      state_name: getStateName(sellerState)!,
      profile_version: typeof seller.profile_version === 'number' && Number.isInteger(seller.profile_version)
        ? seller.profile_version
        : null,
    };
  }

  let buyerSnapshot: GstBuyerSnapshot | null = null;
  if (input.buyer_snapshot !== undefined && input.buyer_snapshot !== null) {
    if (typeof input.buyer_snapshot !== 'object' || Array.isArray(input.buyer_snapshot)) {
      return { valid: false, error: 'Invalid buyer GST snapshot.' };
    }
    const buyer = input.buyer_snapshot as Record<string, unknown>;
    const buyerName = typeof buyer.name === 'string' ? buyer.name.trim() : '';
    const regType = buyer.registration_type === 'registered' ? 'registered' : 'unregistered';
    const rawBuyerGstin = typeof buyer.gstin === 'string' ? buyer.gstin : null;
    const normalizedBuyerGstin = normalizeGstin(rawBuyerGstin);
    let buyerState = normalizeStateCode(
      typeof buyer.state_code === 'string' ? buyer.state_code : null,
    );

    if (buyerState && !isValidStateCode(buyerState)) {
      return { valid: false, error: 'Buyer state code is invalid.' };
    }
    if (regType === 'registered' && !normalizedBuyerGstin) {
      return { valid: false, error: 'Buyer GSTIN is required for a registered customer.' };
    }
    if (normalizedBuyerGstin) {
      const gstinCheck = validateGstin(normalizedBuyerGstin, { stateCode: buyerState });
      if (!gstinCheck.valid) {
        return { valid: false, error: `Buyer ${gstinCheck.error}` };
      }
      buyerState = buyerState ?? gstinCheck.stateCode;
    }

    buyerSnapshot = {
      name: buyerName,
      gstin: normalizedBuyerGstin,
      registration_type: normalizedBuyerGstin ? 'registered' : regType,
      address: typeof buyer.address === 'string' && buyer.address.trim()
        ? buyer.address.trim()
        : null,
      state_code: buyerState,
      state_name: buyerState ? getStateName(buyerState) : null,
    };
  }

  return {
    valid: true,
    value: {
      document_type: 'gst_tax_invoice',
      tax_calculation_version: GST_CALCULATION_VERSION,
      place_of_supply_state_code: posCode,
      place_of_supply_state_name: getStateName(posCode)!,
      seller_snapshot: sellerSnapshot,
      buyer_snapshot: buyerSnapshot,
    },
  };
}

/**
 * Validates and normalizes party GST & structured address fields for API boundaries.
 */
export function validatePartyGstInput(
  input: Record<string, unknown>,
): {
  valid: true;
  fields: {
    gstin?: string | null;
    gst_registration_type?: GstRegistrationType;
    address_line1?: string | null;
    address_line2?: string | null;
    city?: string | null;
    state_code?: string | null;
    state_name?: string | null;
    pincode?: string | null;
    country?: string;
  };
} | { valid: false; error: string } {
  const fields: {
    gstin?: string | null;
    gst_registration_type?: GstRegistrationType;
    address_line1?: string | null;
    address_line2?: string | null;
    city?: string | null;
    state_code?: string | null;
    state_name?: string | null;
    pincode?: string | null;
    country?: string;
  } = {};

  for (const key of ['address_line1', 'address_line2', 'city', 'pincode'] as const) {
    if (Object.hasOwn(input, key)) {
      const value = input[key];
      if (value !== null && value !== undefined && typeof value !== 'string') {
        return { valid: false, error: `${key} must be a string.` };
      }
      fields[key] = typeof value === 'string' && value.trim() ? value.trim() : null;
    }
  }

  if (Object.hasOwn(input, 'country')) {
    const value = input.country;
    if (value !== null && value !== undefined && typeof value !== 'string') {
      return { valid: false, error: 'Country must be a string.' };
    }
    fields.country = typeof value === 'string' && value.trim() ? value.trim() : 'India';
  }

  if (Object.hasOwn(input, 'state_code')) {
    const rawState = input.state_code;
    if (rawState !== null && rawState !== undefined && typeof rawState !== 'string') {
      return { valid: false, error: 'State code must be a string.' };
    }
    const stateCode = normalizeStateCode(typeof rawState === 'string' ? rawState : null);
    if (stateCode && !isValidStateCode(stateCode)) {
      return { valid: false, error: 'Invalid Indian GST state code.' };
    }
    fields.state_code = stateCode;
    fields.state_name = stateCode ? getStateName(stateCode) : null;
  }

  if (Object.hasOwn(input, 'gst_registration_type')) {
    const regType = input.gst_registration_type;
    if (regType !== 'registered' && regType !== 'unregistered') {
      return {
        valid: false,
        error: 'GST registration type must be registered or unregistered.',
      };
    }
    fields.gst_registration_type = regType;
  }

  if (Object.hasOwn(input, 'gstin')) {
    const rawGstin = input.gstin;
    if (rawGstin !== null && rawGstin !== undefined && typeof rawGstin !== 'string') {
      return { valid: false, error: 'GSTIN must be a string.' };
    }
    const normalized = normalizeGstin(typeof rawGstin === 'string' ? rawGstin : null);
    if (normalized) {
      const check = validateGstin(normalized, { stateCode: fields.state_code });
      if (!check.valid) {
        return { valid: false, error: check.error };
      }
      fields.gstin = check.normalized;
      if (!Object.hasOwn(input, 'gst_registration_type')) {
        fields.gst_registration_type = 'registered';
      }
      if (!fields.state_code) {
        fields.state_code = check.stateCode;
        fields.state_name = getStateName(check.stateCode);
      }
    } else {
      fields.gstin = null;
    }
  }

  if (fields.gst_registration_type === 'registered' && Object.hasOwn(input, 'gstin') && !fields.gstin) {
    return {
      valid: false,
      error: 'GSTIN is required when GST registration type is set to Registered.',
    };
  }

  return { valid: true, fields };
}
