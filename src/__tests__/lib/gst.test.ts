import { describe, expect, it } from 'vitest';
import {
  calculateGstInvoice,
  calculateGstLine,
  computeGstinCheckDigit,
  formatStructuredAddress,
  getStateCodeFromGstin,
  getStateName,
  isValidGstin,
  round2,
  summarizeByHsn,
  validateGstDetailsPayload,
  validateGstin,
  validatePartyGstInput,
} from '@/lib/gst';

describe('GSTIN validation', () => {
  it('validates a real-format GSTIN checksum', () => {
    expect(computeGstinCheckDigit('27AAPFU0939F1Z')).toBe('V');
    expect(isValidGstin('27AAPFU0939F1ZV')).toBe(true);
    expect(isValidGstin(' 27aapfu0939f1zv ')).toBe(true);
    expect(getStateCodeFromGstin('27aapfu0939f1zv')).toBe('27');
  });

  it('rejects bad checksum, invalid format, invalid state code, and state mismatch', () => {
    expect(isValidGstin('27AAPFU0939F1Z0')).toBe(false);
    expect(isValidGstin('99AAPFU0939F1ZV')).toBe(false);
    expect(isValidGstin('INVALID')).toBe(false);

    const mismatch = validateGstin('27AAPFU0939F1ZV', { stateCode: '29' });
    expect(mismatch.valid).toBe(false);
    if (!mismatch.valid) {
      expect(mismatch.error).toMatch(/does not match/i);
    }
  });

  it('maps Indian GST state codes and formats structured addresses', () => {
    expect(getStateName('27')).toBe('Maharashtra');
    expect(getStateName('29')).toBe('Karnataka');
    expect(getStateName('25')).toBeNull();
    expect(
      formatStructuredAddress({
        address_line1: '12 Industrial Area',
        city: 'Pune',
        pincode: '411001',
        state_name: 'Maharashtra',
        state_code: '27',
        country: 'India',
      }),
    ).toBe('12 Industrial Area, Pune - 411001, Maharashtra (27)');
  });
});

describe('GST canonical rounding and tax calculation', () => {
  it('uses decimal-safe half-away-from-zero rounding matching Postgres NUMERIC', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2('2.345')).toBe(2.35);
    expect(round2(10.05 * 0.18)).toBe(1.81);
  });

  it('splits intrastate GST into CGST and SGST after line discount', () => {
    const result = calculateGstInvoice(
      [{ quantity: 1, rate: 100, discount_percent: 10, tax_percent: 18, hsn_code: '2106' }],
      {
        document_type: 'gst_tax_invoice',
        seller_state_code: '27',
        place_of_supply_state_code: '27',
      },
    );

    expect(result.supply_type).toBe('intrastate');
    expect(result.subtotal).toBe(100);
    expect(result.discount_amount).toBe(10);
    expect(result.taxable_amount).toBe(90);
    expect(result.cgst_amount).toBe(8.1);
    expect(result.sgst_amount).toBe(8.1);
    expect(result.igst_amount).toBe(0);
    expect(result.tax_amount).toBe(16.2);
    expect(result.total_amount).toBe(106.2);
  });

  it('reconciles odd-paise intrastate component rounding cleanly', () => {
    // taxable = 10.05, 9% = 0.9045 -> 0.90 each, total tax = 1.80 (sum of rounded components)
    const line = calculateGstLine(
      { quantity: 1, rate: 10.05, discount_percent: 0, tax_percent: 18 },
      'intrastate',
    );
    expect(line.cgst_amount).toBe(0.9);
    expect(line.sgst_amount).toBe(0.9);
    expect(line.tax_amount).toBe(1.8);
    expect(line.line_total).toBe(11.85);
  });

  it('applies full rate as IGST for interstate supplies', () => {
    const result = calculateGstInvoice(
      [{ quantity: 1, rate: 10.05, discount_percent: 0, tax_percent: 18, hsn_code: '2106' }],
      {
        document_type: 'gst_tax_invoice',
        seller_state_code: '27',
        place_of_supply_state_code: '29',
      },
    );

    expect(result.supply_type).toBe('interstate');
    expect(result.cgst_amount).toBe(0);
    expect(result.sgst_amount).toBe(0);
    expect(result.igst_amount).toBe(1.81);
    expect(result.tax_amount).toBe(1.81);
    expect(result.total_amount).toBe(11.86);
  });

  it('summarizes lines by HSN/SAC and tax rate', () => {
    const summary = summarizeByHsn([
      { hsn_code: '2106', tax_percent: 18, taxable_value: 100, cgst_rate: 9, cgst_amount: 9, sgst_rate: 9, sgst_amount: 9, tax_amount: 18 },
      { hsn_code: '2106', tax_percent: 18, taxable_value: 50, cgst_rate: 9, cgst_amount: 4.5, sgst_rate: 9, sgst_amount: 4.5, tax_amount: 9 },
      { hsn_code: '1905', tax_percent: 5, taxable_value: 200, cgst_rate: 2.5, cgst_amount: 5, sgst_rate: 2.5, sgst_amount: 5, tax_amount: 10 },
    ]);

    expect(summary).toHaveLength(2);
    expect(summary[0]).toMatchObject({ hsn_code: '2106', taxable_value: 150, cgst_amount: 13.5, sgst_amount: 13.5, total_tax: 27 });
    expect(summary[1]).toMatchObject({ hsn_code: '1905', taxable_value: 200, total_tax: 10 });
  });
});

describe('GST API payload validators', () => {
  it('requires place of supply and valid GSTINs for gst_tax_invoice', () => {
    expect(validateGstDetailsPayload({ document_type: 'gst_tax_invoice' }).valid).toBe(false);
    expect(
      validateGstDetailsPayload({
        document_type: 'gst_tax_invoice',
        place_of_supply_state_code: '27',
        buyer_snapshot: { name: 'Bad', registration_type: 'registered', gstin: '27AAPFU0939F1Z0' },
      }).valid,
    ).toBe(false);

    const valid = validateGstDetailsPayload({
      document_type: 'gst_tax_invoice',
      place_of_supply_state_code: '27',
      seller_snapshot: {
        legal_name: 'Eatera Foods Pvt Ltd',
        gstin: '27AAPFU0939F1ZV',
        state_code: '27',
        address: 'Pune',
      },
      buyer_snapshot: {
        name: 'Customer',
        registration_type: 'unregistered',
      },
    });
    expect(valid.valid).toBe(true);
    if (valid.valid) {
      expect(valid.value.place_of_supply_state_name).toBe('Maharashtra');
    }
  });

  it('validates party GST inputs and derives state code from GSTIN', () => {
    const ok = validatePartyGstInput({ gstin: '27aapfu0939f1zv' });
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.fields.gstin).toBe('27AAPFU0939F1ZV');
      expect(ok.fields.state_code).toBe('27');
      expect(ok.fields.state_name).toBe('Maharashtra');
      expect(ok.fields.gst_registration_type).toBe('registered');
    }

    const bad = validatePartyGstInput({ gst_registration_type: 'registered', gstin: '' });
    expect(bad.valid).toBe(false);
  });
});
