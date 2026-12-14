import PDFDocument from 'pdfkit';

export interface InvoiceData {
  number: string;
  /** `credit_note` for a refund, with the number of the invoice it corrects. */
  kind?: string;
  against?: string | null;
  issuedAt: Date;
  currency: string;
  seller: {
    legalName: string;
    address: string;
    stateCode: string;
    gstin: string;
    pan: string;
    sac: string;
  };
  customer: { name: string; address: string; stateCode: string; gstin?: string };
  lines: { description: string; sac: string; amount: string }[];
  tax: { ratePercent: number; taxable: string; cgst?: string; sgst?: string; igst?: string };
  total: string;
}

/**
 * What the invoice says, as label and value. `INR` is spelt out: the built-in PDF fonts have no
 * rupee sign.
 */
export function invoiceRows(invoice: InvoiceData, timeZone: string): [string, string][] {
  const { seller, customer, tax, currency } = invoice;
  // ponytail: two decimal places; a currency with none or three needs its own rule.
  const money = (minor: string) =>
    `${currency} ${String(BigInt(minor) / 100n)}.${String(BigInt(minor) % 100n).padStart(2, '0')}`;
  const taxes: [string, string | undefined, number][] = [
    ['CGST', tax.cgst, tax.ratePercent / 2],
    ['SGST', tax.sgst, tax.ratePercent / 2],
    ['IGST', tax.igst, tax.ratePercent],
  ];
  return [
    [invoice.kind === 'credit_note' ? 'Credit note number' : 'Invoice number', invoice.number],
    ...(invoice.against ? [['Against invoice', invoice.against] as [string, string]] : []),
    [
      'Date',
      new Intl.DateTimeFormat('en-GB', {
        timeZone,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(invoice.issuedAt),
    ],
    ['Seller', seller.legalName],
    ['Seller address', seller.address],
    ['Seller GSTIN', seller.gstin],
    ['Seller PAN', seller.pan],
    ['Billed to', customer.name],
    ['Address', customer.address],
    ['Customer GSTIN', customer.gstin ?? 'Not registered'],
    ['Place of supply (state code)', customer.stateCode],
    ['Reverse charge', 'No'],
    ...invoice.lines.map((line): [string, string] => [
      `${line.description} (SAC ${line.sac})`,
      money(line.amount),
    ]),
    ['Taxable value', money(tax.taxable)],
    ...taxes.flatMap(([name, amount, rate]): [string, string][] =>
      amount === undefined ? [] : [[`${name} ${String(rate)}%`, money(amount)]],
    ),
    ['Total', money(invoice.total)],
  ];
}

export async function renderInvoice(invoice: InvoiceData, timeZone: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: invoice.number } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);
  });
  doc
    .fontSize(18)
    .text(invoice.kind === 'credit_note' ? 'Credit Note' : 'Tax Invoice')
    .moveDown();
  doc.fontSize(10);
  for (const [label, value] of invoiceRows(invoice, timeZone)) {
    doc.font('Helvetica-Bold').text(`${label}: `, { continued: true });
    doc.font('Helvetica').text(value);
    doc.moveDown(0.4);
  }
  doc.moveDown().fontSize(8).text('This is a computer generated invoice.');
  doc.end();
  return await done;
}
