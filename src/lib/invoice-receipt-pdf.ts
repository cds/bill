import jsPDF from 'jspdf';
import QRCode from 'qrcode';

export type ReceiptLayout = 'a4' | '58mm' | '80mm';

export type InvoiceReceiptPdfData = {
  invoiceNumber: string;
  sellerName: string;
  sellerDetails?: string[];
  date: string;
  customerName: string;
  items: Array<{
    name: string;
    quantity: number;
    unit: string;
    rate: number;
    amount: number;
  }>;
  summary: Array<{ label: string; amount: number }>;
  notes?: string | null;
};

export function isValidUpiId(upiId: string | null | undefined): upiId is string {
  return Boolean(upiId && /^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/.test(upiId));
}

export function createUpiPaymentUri(
  upiId: string,
  merchantName: string,
  amount: number,
  invoiceNumber: string,
) {
  const params = new URLSearchParams({
    pa: upiId,
    pn: merchantName,
    am: amount.toFixed(2),
    cu: 'INR',
    tn: `Invoice ${invoiceNumber}`,
  });
  return `upi://pay?${params.toString()}`;
}

export async function generateInvoiceReceiptPdf(
  receipt: InvoiceReceiptPdfData,
  layout: ReceiptLayout,
  upiUri?: string,
) {
  const width = layout === '58mm' ? 58 : layout === '80mm' ? 80 : 210;
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: layout === 'a4' ? 'a4' : [width, 1000],
  });
  const setPageHeight = (height: number) => {
    const resizePage = Reflect.get(pdf.internal.pageSize, 'setHeight');
    if (typeof resizePage !== 'function') {
      throw new Error('The PDF library does not support resizing receipt pages.');
    }
    Reflect.apply(resizePage, pdf.internal.pageSize, [height]);
  };
  const margin = layout === 'a4' ? 14 : 4;
  const contentWidth = width - margin * 2;
  const thermal = layout !== 'a4';
  const regularSize = thermal ? (layout === '58mm' ? 7 : 8) : 10;
  let y = margin;

  const ensureSpace = (height: number) => {
    if (y + height > pdf.internal.pageSize.getHeight() - margin) {
      if (thermal) setPageHeight(y + margin);
      pdf.addPage(thermal ? [width, 1000] : 'a4');
      y = margin;
    }
  };
  const addText = (text: string, x: number, maxWidth: number, size = regularSize) => {
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(text, maxWidth);
    ensureSpace(lines.length * (size * 0.42) + 1);
    pdf.text(lines, x, y);
    y += lines.length * (size * 0.42) + 1;
  };
  const money = (amount: number) =>
    `Rs. ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)}`;

  pdf.setFont('helvetica', 'bold');
  addText(receipt.sellerName, margin, contentWidth, thermal ? 11 : 17);
  pdf.setFont('helvetica', 'normal');
  receipt.sellerDetails?.forEach((detail) => addText(detail, margin, contentWidth, regularSize));
  y += 2;
  pdf.setDrawColor(160);
  pdf.line(margin, y, width - margin, y);
  y += 5;

  pdf.setFont('helvetica', 'bold');
  addText(`Invoice #${receipt.invoiceNumber}`, margin, contentWidth, thermal ? 9 : 12);
  pdf.setFont('helvetica', 'normal');
  addText(`Date: ${receipt.date}`, margin, contentWidth);
  addText(`Billed to: ${receipt.customerName}`, margin, contentWidth);
  y += 2;
  pdf.line(margin, y, width - margin, y);
  y += 5;

  for (const item of receipt.items) {
    const detail = `${item.quantity} ${item.unit} x ${money(item.rate)}`;
    if (thermal) {
      addText(item.name, margin, contentWidth);
      pdf.text(money(item.amount), width - margin, y, { align: 'right' });
      y += regularSize * 0.42 + 1;
      addText(detail, margin, contentWidth, Math.max(6, regularSize - 1));
    } else {
      const nameLines = pdf.splitTextToSize(item.name, contentWidth * 0.48);
      const detailLines = pdf.splitTextToSize(detail, contentWidth * 0.34);
      const rowHeight = Math.max(nameLines.length, detailLines.length) * 4.5 + 2;
      ensureSpace(rowHeight);
      pdf.setFontSize(regularSize);
      pdf.text(nameLines, margin, y);
      pdf.text(detailLines, margin + contentWidth * 0.5, y);
      pdf.text(money(item.amount), width - margin, y, { align: 'right' });
      y += rowHeight;
    }
  }

  y += 2;
  pdf.line(margin, y, width - margin, y);
  y += 5;
  for (const row of receipt.summary) {
    ensureSpace(regularSize * 0.6 + 2);
    pdf.setFont('helvetica', row.label === 'Balance Due' ? 'bold' : 'normal');
    pdf.setFontSize(regularSize);
    pdf.text(row.label, margin, y);
    pdf.text(money(row.amount), width - margin, y, { align: 'right' });
    y += regularSize * 0.6 + 2;
  }

  if (receipt.notes) {
    y += 2;
    pdf.setFont('helvetica', 'normal');
    addText(`Notes: ${receipt.notes}`, margin, contentWidth);
  }

  if (upiUri) {
    const qrDataUrl = await QRCode.toDataURL(upiUri, { width: 256, margin: 1 });
    const qrSize = thermal ? Math.min(34, contentWidth) : 42;
    ensureSpace(qrSize + 12);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(regularSize);
    pdf.text('Scan to pay via UPI', width / 2, y + 4, { align: 'center' });
    y += 6;
    pdf.addImage(qrDataUrl, 'PNG', (width - qrSize) / 2, y, qrSize, qrSize);
    y += qrSize;
  }

  if (thermal) setPageHeight(y + margin);
  return pdf.output('blob');
}
