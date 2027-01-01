import { describe, expect, it } from 'vitest';
import {
  inferImportColumnMapping,
  mapSpreadsheetRows,
  normalizeImportRows,
  parseCsv,
  decodeCsvBytes,
} from '@/lib/data-management';

describe('spreadsheet data migration helpers', () => {
  it('parses quoted CSV values, escaped quotes, and semicolon-delimited files', () => {
    expect(parseCsv('\uFEFFName,Address\r\nAcme,"12 Main St, Suite 2"\r\n"Foo ""Bar""",Road'))
      .toEqual([
        ['Name', 'Address'],
        ['Acme', '12 Main St, Suite 2'],
        ['Foo "Bar"', 'Road'],
      ]);
    expect(parseCsv('Name;Opening Balance\nAcme;1,20,000')).toEqual([
      ['Name', 'Opening Balance'],
      ['Acme', '1,20,000'],
    ]);
  });

  it('rejects malformed quoted CSV input', () => {
    expect(() => parseCsv('Name,Address\nAcme,"missing quote')).toThrow('unclosed quoted value');
  });

  it('decodes UTF-16 exports from spreadsheet apps', () => {
    const bytes = new Uint8Array([0xff, 0xfe, 0x4e, 0x00, 0x61, 0x00, 0x6d, 0x00, 0x65, 0x00]);
    expect(decodeCsvBytes(bytes.buffer)).toBe('Name');
  });

  it('matches common item headings and preserves spreadsheet row numbers', () => {
    const mapping = inferImportColumnMapping('items', ['Product Name', 'Qty', 'Selling Price']);
    const candidates = mapSpreadsheetRows('items', [['Rice', 12.5, 85]], mapping);

    expect(mapping.name).toBe(0);
    expect(mapping.opening_stock).toBe(1);
    expect(mapping.sale_price).toBe(2);
    expect(normalizeImportRows('items', candidates)).toEqual({
      rows: [{
        source_row: 2,
        name: 'Rice',
        unit: 'Pcs',
        sale_price: 85,
        purchase_price: 0,
        opening_stock: 12.5,
        low_stock_threshold: 10,
        hsn_code: null,
      }],
      errors: [],
    });
  });

  it('accepts Indian number grouping and normalizes supplier opening balances', () => {
    const result = normalizeImportRows('parties', [{
      source_row: 9,
      name: 'Western Foods',
      type: 'Vendor',
      balance: '₹1,20,000.00',
      state_code: 'Gujarat',
    }]);

    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([expect.objectContaining({
      source_row: 9,
      name: 'Western Foods',
      type: 'supplier',
      balance: 120000,
      gst_registration_type: 'unregistered',
      state_code: '24',
      state_name: 'Gujarat',
    })]);
  });

  it('collects validation errors and rejects negative opening stock', () => {
    const result = normalizeImportRows('items', [
      { source_row: 4, name: 'Tea', opening_stock: -1 },
      { source_row: 7, name: '   ' },
    ]);

    expect(result.rows).toEqual([]);
    expect(result.errors).toEqual([
      { row: 4, message: 'Prices and stock values cannot be negative.' },
      { row: 7, message: 'Name is required and must be 200 characters or fewer.' },
    ]);
  });
});
