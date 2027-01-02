import { describe, expect, it } from 'vitest';
import { generateInvoiceReceiptPdf, type InvoiceReceiptPdfData, type ReceiptLayout } from '@/lib/invoice-receipt-pdf';

const receipt: InvoiceReceiptPdfData = {
  invoiceNumber: '1042',
  sellerName: 'Local Shop',
  date: '2026-11-10',
  customerName: 'Metro Retailers',
  items: [{
    name: 'Premium Basmati Rice',
    quantity: 2,
    unit: 'kg',
    rate: 500,
    amount: 1000,
  }],
  summary: [{ label: 'Balance Due', amount: 1000 }],
};

const mediaBoxes = (pdf: string) =>
  [...pdf.matchAll(/\/MediaBox\s+\[0 0 ([\d.]+) ([\d.]+)\]/g)]
    .map(([, width, height]) => ({ width: Number(width), height: Number(height) }));

describe('invoice receipt PDF layouts', () => {
  it.each([
    ['58mm', 58],
    ['80mm', 80],
  ] as const)('creates a compact %s thermal page', async (layout: ReceiptLayout, widthMm: number) => {
    const pdf = await generateInvoiceReceiptPdf(receipt, layout);
    const pdfText = await pdf.text();
    const pages = mediaBoxes(pdfText);

    expect(pages).toHaveLength(1);
    expect(pages[0].width).toBeCloseTo(widthMm * 72 / 25.4, 1);
    expect(pages[0].height).toBeGreaterThan(50 * 72 / 25.4);
    expect(pages[0].height).toBeLessThan(200 * 72 / 25.4);
    expect(pdfText).toContain('Local Shop');
    expect(pdfText).toContain('Metro Retailers');
    expect(pdfText).toContain('Premium Basmati Rice');
    expect(pdfText).toContain('Balance Due');
  });

  it('keeps A4 receipts on standard-sized pages and paginates long invoices', async () => {
    const longReceipt = {
      ...receipt,
      items: Array.from({ length: 60 }, (_, index) => ({
        ...receipt.items[0],
        name: `Item ${index + 1}`,
      })),
    };
    const pdf = await generateInvoiceReceiptPdf(longReceipt, 'a4');
    const pdfText = await pdf.text();
    const pages = mediaBoxes(pdfText);

    expect(pages.length).toBeGreaterThan(1);
    expect(pdfText).toContain('Local Shop');
    expect(pdfText).toContain('Metro Retailers');
    expect(pdfText).toContain('Item 1');
    expect(pdfText).toContain('Item 60');
    for (const page of pages) {
      expect(page.width).toBeCloseTo(210 * 72 / 25.4, 1);
      expect(page.height).toBeCloseTo(297 * 72 / 25.4, 1);
    }
  });
});
