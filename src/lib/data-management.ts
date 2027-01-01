import { getStateCodeFromGstin, INDIAN_STATES, validatePartyGstInput } from '@/lib/gst';

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

export type ImportKind = 'items' | 'parties';
export type ImportCandidate = Record<string, unknown> & { source_row: number };

export type ImportField = {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
};

export const IMPORT_FIELDS: Record<ImportKind, ImportField[]> = {
  items: [
    { key: 'name', label: 'Item name', required: true, aliases: ['name', 'item', 'item name', 'product', 'product name', 'description'] },
    { key: 'unit', label: 'Unit', aliases: ['unit', 'uom', 'measure'] },
    { key: 'sale_price', label: 'Sale price', aliases: ['sale price', 'selling price', 'rate', 'price', 'mrp'] },
    { key: 'purchase_price', label: 'Purchase price', aliases: ['purchase price', 'buying price', 'cost', 'cost price'] },
    { key: 'opening_stock', label: 'Opening stock', aliases: ['opening stock', 'stock', 'quantity', 'qty', 'opening quantity'] },
    { key: 'low_stock_threshold', label: 'Low-stock alert at', aliases: ['low stock', 'low stock threshold', 'reorder level', 'minimum stock'] },
    { key: 'hsn_code', label: 'HSN code', aliases: ['hsn', 'hsn code'] },
  ],
  parties: [
    { key: 'name', label: 'Party name', required: true, aliases: ['name', 'party', 'party name', 'account', 'account name', 'customer', 'supplier', 'ledger name'] },
    { key: 'type', label: 'Party type', aliases: ['type', 'party type', 'customer/supplier', 'account type'] },
    { key: 'billing_name', label: 'Billing name', aliases: ['billing name', 'legal name'] },
    { key: 'phone', label: 'Phone', aliases: ['phone', 'mobile', 'phone number', 'contact'] },
    { key: 'address', label: 'Address', aliases: ['address', 'full address'] },
    { key: 'balance', label: 'Opening balance', aliases: ['balance', 'opening balance', 'opening balance amount', 'amount due'] },
    { key: 'gstin', label: 'GSTIN', aliases: ['gstin', 'gst number', 'gst no', 'gst registration number'] },
    { key: 'gst_registration_type', label: 'GST registration type', aliases: ['gst registration type', 'registration type'] },
    { key: 'address_line1', label: 'Address line 1', aliases: ['address line 1', 'address1'] },
    { key: 'address_line2', label: 'Address line 2', aliases: ['address line 2', 'address2'] },
    { key: 'city', label: 'City', aliases: ['city', 'town'] },
    { key: 'state_code', label: 'GST state', aliases: ['state', 'state code', 'gst state code'] },
    { key: 'pincode', label: 'PIN code', aliases: ['pin', 'pin code', 'pincode', 'postal code', 'zip'] },
    { key: 'country', label: 'Country', aliases: ['country'] },
  ],
};

export type ImportValidationError = { row: number; message: string };
export type NormalizedImportRow = Record<string, string | number | null> & { source_row: number };

function normalizeHeader(value: string) {
  return value.trim().toLocaleLowerCase().replace(/[\s_-]+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '');
}

export function inferImportColumnMapping(kind: ImportKind, headers: string[]): Record<string, number | null> {
  const normalizedHeaders = headers.map(normalizeHeader);
  const usedColumns = new Set<number>();
  const mapping: Record<string, number | null> = {};

  for (const field of IMPORT_FIELDS[kind]) {
    const aliases = field.aliases.map(normalizeHeader);
    const column = normalizedHeaders.findIndex((header, index) => !usedColumns.has(index) && aliases.includes(header));
    mapping[field.key] = column >= 0 ? column : null;
    if (column >= 0) usedColumns.add(column);
  }

  return mapping;
}

export function mapSpreadsheetRows(
  kind: ImportKind,
  rows: unknown[][],
  mapping: Record<string, number | null>,
): ImportCandidate[] {
  return rows.flatMap((cells, index) => {
    if (cells.every((cell) => cell === null || cell === undefined || String(cell).trim() === '')) return [];

    const candidate: ImportCandidate = { source_row: index + 2 };
    for (const field of IMPORT_FIELDS[kind]) {
      const column = mapping[field.key];
      if (column !== null && column !== undefined) candidate[field.key] = cells[column];
    }
    return [candidate];
  });
}

export function parseCsv(contents: string): string[][] {
  const input = contents.replace(/^\uFEFF/, '');
  const firstLine = input.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t'].reduce((best, candidate) => {
    const count = firstLine.split(candidate).length - 1;
    return count > best.count ? { delimiter: candidate, count } : best;
  }, { delimiter: ',', count: -1 }).delimiter;

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === delimiter) {
      row.push(cell);
      cell = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && input[index + 1] === '\n') index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }

  if (quoted) throw new Error('The CSV file contains an unclosed quoted value.');
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

export function decodeCsvBytes(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function textValue(value: unknown, maxLength: number): string | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const text = String(value).trim();
  return text.length <= maxLength ? text : null;
}

function exceedsLength(value: unknown, maxLength: number) {
  return value !== null && value !== undefined && String(value).trim() !== '' &&
    String(value).trim().length > maxLength;
}

function parseNumber(value: unknown, fallback: number): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const source = String(value).trim().replace(/^(?:₹|INR)\s*/i, '').replace(/,/g, '').replace(/\s/g, '');
  if (!/^-?(?:\d+|\d*\.\d+)$/.test(source)) return null;
  const parsed = Number(source);
  return Number.isFinite(parsed) && Math.abs(parsed) <= 9_999_999_999.999 ? parsed : null;
}

function rowNumber(value: unknown, fallback: number) {
  return Number.isInteger(value) && Number(value) >= 2 ? Number(value) : fallback;
}

function normalizePartyType(value: unknown): 'customer' | 'supplier' | null {
  const normalized = String(value ?? 'customer').trim().toLocaleLowerCase();
  if (!normalized || ['customer', 'customers', 'client', 'buyer', 'sundry debtor'].includes(normalized)) return 'customer';
  if (['supplier', 'suppliers', 'vendor', 'vendors', 'sundry creditor'].includes(normalized)) return 'supplier';
  return null;
}

function precisionWithin(value: number, precision: number) {
  return Math.abs(value * (10 ** precision) - Math.round(value * (10 ** precision))) < 0.000001;
}

export function normalizeImportRows(
  kind: ImportKind,
  input: unknown,
): { rows: NormalizedImportRow[]; errors: ImportValidationError[] } {
  if (!Array.isArray(input)) {
    return { rows: [], errors: [{ row: 0, message: 'Import rows must be an array.' }] };
  }
  if (input.length === 0) {
    return { rows: [], errors: [{ row: 0, message: 'The file has no data rows.' }] };
  }
  if (input.length > MAX_IMPORT_ROWS) {
    return { rows: [], errors: [{ row: 0, message: `Import up to ${MAX_IMPORT_ROWS} rows at a time.` }] };
  }

  const rows: NormalizedImportRow[] = [];
  const errors: ImportValidationError[] = [];

  input.forEach((value, index) => {
    const fallbackRow = index + 2;
    const source = value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
    const row = rowNumber(source.source_row, fallbackRow);
    const name = textValue(source.name, 200);
    if (!name) {
      errors.push({ row, message: 'Name is required and must be 200 characters or fewer.' });
      return;
    }

    if (kind === 'items') {
      const salePrice = parseNumber(source.sale_price, 0);
      const purchasePrice = parseNumber(source.purchase_price, 0);
      const openingStock = parseNumber(source.opening_stock, 0);
      const lowStockThreshold = parseNumber(source.low_stock_threshold, 10);
      if (salePrice === null || purchasePrice === null || openingStock === null || lowStockThreshold === null) {
        errors.push({ row, message: 'Prices and stock values must be valid numbers.' });
        return;
      }
      if (salePrice < 0 || purchasePrice < 0 || openingStock < 0 || lowStockThreshold < 0) {
        errors.push({ row, message: 'Prices and stock values cannot be negative.' });
        return;
      }
      if (salePrice > 9_999_999_999.99 || purchasePrice > 9_999_999_999.99 ||
        openingStock > 999_999_999.999 || lowStockThreshold > 999_999_999.999) {
        errors.push({ row, message: 'A price or stock value exceeds the supported range.' });
        return;
      }
      if (!precisionWithin(salePrice, 2) || !precisionWithin(purchasePrice, 2) ||
        !precisionWithin(openingStock, 3) || !precisionWithin(lowStockThreshold, 3)) {
        errors.push({ row, message: 'Prices support up to 2 decimal places; stock values support up to 3.' });
        return;
      }
      const unit = textValue(source.unit, 30);
      const hsnCode = textValue(source.hsn_code, 30);
      if (exceedsLength(source.unit, 30)) {
        errors.push({ row, message: 'Unit must be 30 characters or fewer.' });
        return;
      }
      if (exceedsLength(source.hsn_code, 30)) {
        errors.push({ row, message: 'HSN code must be 30 characters or fewer.' });
        return;
      }
      rows.push({
        source_row: row,
        name,
        unit: unit ?? 'Pcs',
        sale_price: salePrice,
        purchase_price: purchasePrice,
        opening_stock: openingStock,
        low_stock_threshold: lowStockThreshold,
        hsn_code: hsnCode,
      });
      return;
    }

    const type = normalizePartyType(source.type);
    const balance = parseNumber(source.balance, 0);
    if (!type) {
      errors.push({ row, message: 'Party type must be customer or supplier.' });
      return;
    }
    if (balance === null || Math.abs(balance) > 9_999_999_999.99 || !precisionWithin(balance, 2)) {
      errors.push({ row, message: 'Opening balance must be a valid amount with up to 2 decimal places.' });
      return;
    }

    const gstin = textValue(source.gstin, 15)?.toUpperCase() ?? null;
    const rawState = textValue(source.state_code, 100);
    const state = rawState
      ? INDIAN_STATES.find((entry) => entry.code === rawState || entry.name.toLocaleLowerCase() === rawState.toLocaleLowerCase())
      : null;
    if (rawState && !state && rawState.length !== 2) {
      errors.push({ row, message: 'State must be a valid Indian GST state name or two-digit state code.' });
      return;
    }
    const stateCode = state?.code ?? rawState ?? getStateCodeFromGstin(gstin) ?? null;
    const registrationType = textValue(source.gst_registration_type, 20)?.toLocaleLowerCase()
      ?? (gstin ? 'registered' : 'unregistered');

    const lengthError = [
      ['Billing name', source.billing_name, 200],
      ['Phone', source.phone, 50],
      ['Address', source.address, 500],
      ['GSTIN', source.gstin, 15],
      ['GST registration type', source.gst_registration_type, 20],
      ['Address line 1', source.address_line1, 200],
      ['Address line 2', source.address_line2, 200],
      ['City', source.city, 100],
      ['PIN code', source.pincode, 20],
      ['Country', source.country, 100],
    ].find(([, value, maxLength]) => exceedsLength(value, Number(maxLength)));
    if (lengthError) {
      errors.push({ row, message: `${lengthError[0]} is too long.` });
      return;
    }

    const gstFields = validatePartyGstInput({
      gstin,
      gst_registration_type: registrationType,
      address_line1: textValue(source.address_line1, 200),
      address_line2: textValue(source.address_line2, 200),
      city: textValue(source.city, 100),
      state_code: stateCode,
      pincode: textValue(source.pincode, 20),
      country: textValue(source.country, 100) ?? 'India',
    });
    if (!gstFields.valid) {
      errors.push({ row, message: gstFields.error });
      return;
    }

    rows.push({
      source_row: row,
      name,
      type,
      balance,
      billing_name: textValue(source.billing_name, 200),
      phone: textValue(source.phone, 50),
      address: textValue(source.address, 500),
      ...gstFields.fields,
    });
  });

  return { rows, errors };
}

export function getImportTemplate(kind: ImportKind) {
  return kind === 'items'
    ? 'Item Name,Unit,Sale Price,Purchase Price,Opening Stock,Low Stock Threshold,HSN Code\r\n'
    : 'Party Name,Type,Billing Name,Phone,Address,Opening Balance,GSTIN,GST Registration Type,Address Line 1,Address Line 2,City,State Code,PIN Code,Country\r\n';
}
