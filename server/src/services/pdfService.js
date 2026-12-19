import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

function fmtMoney(amount, symbol = '৳') {
  const num = Number(amount || 0);
  return `${symbol} ${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toISOString().slice(0, 10);
}

const DOC_LABELS = {
  QUOTATION: { title: 'QUOTATION', subtitle: 'Commercial Proposal & Price Estimate', badgeColor: '#1D4ED8' },
  BILL: { title: 'TAX INVOICE / BILL', subtitle: 'Final Sales Tax Invoice', badgeColor: '#047857' },
  CHALLAN: { title: 'DELIVERY CHALLAN', subtitle: 'Goods Dispatch & Serial Manifest', badgeColor: '#7C3AED' }
};

export async function generateDocumentPdfBuffer(docData, org, options = {}) {
  const includeSerialManifest = options.includeSerialManifest !== false;
  const hidePrices = docData.doc_type === 'CHALLAN' && (options.hidePrices ?? docData.hide_prices_on_print);
  const meta = DOC_LABELS[docData.doc_type] || DOC_LABELS.QUOTATION;
  const currency = org.currency_symbol || 'BDT ';

  const qrPayload = JSON.stringify({
    org: org.slug,
    tender: docData.tender_code,
    doc: docData.doc_number,
    type: docData.doc_type,
    ver: docData.current_version,
    status: docData.status,
    total: hidePrices ? 'CHALLAN' : docData.grand_total
  });
  const qrDataUrl = await QRCode.toDataURL(qrPayload, { margin: 1, width: 110 });
  const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');

  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
    const chunks = [];
    pdf.on('data', (c) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    const pageWidth = pdf.page.width - 80;

    // Header Accent Bar
    pdf.rect(0, 0, pdf.page.width, 8).fill(org.accent_color || '#2563EB');

    // Company Branding (Left)
    pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(18).text(org.name || 'S-Tender Systems', 40, 28);
    pdf.fillColor('#475569').font('Helvetica').fontSize(8.5);
    if (org.tagline) pdf.text(org.tagline, 40, 50);
    const contactLines = [org.address, [org.phone, org.email].filter(Boolean).join(' | '), org.tax_id ? `Tax/BIN: ${org.tax_id}` : ''].filter(Boolean);
    pdf.text(contactLines.join('\n'), 40, 62, { width: 280 });

    // Document Badge & QR (Right)
    pdf.roundedRect(360, 26, 195, 52, 4).fill(meta.badgeColor);
    pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13).text(meta.title, 370, 34, { width: 175 });
    pdf.font('Helvetica').fontSize(8).text(`${docData.doc_number}  •  v${docData.current_version}  •  ${docData.status}`, 370, 52, { width: 175 });
    pdf.text(meta.subtitle, 370, 64, { width: 175 });

    pdf.image(qrBuffer, 488, 86, { width: 66 });

    // Watermark for DRAFT or CANCELLED
    if (docData.status === 'DRAFT' || docData.status === 'CANCELLED') {
      pdf.save();
      pdf.rotate(-30, { origin: [300, 420] });
      pdf.fillColor(docData.status === 'CANCELLED' ? '#EF4444' : '#94A3B8').opacity(0.12);
      pdf.font('Helvetica-Bold').fontSize(72).text(docData.status, 140, 390, { align: 'center', width: 350 });
      pdf.restore();
      pdf.opacity(1);
    }

    // Divider
    pdf.moveTo(40, 114).lineTo(480, 114).strokeColor('#CBD5E1').lineWidth(0.8).stroke();

    // Two-column info block: Client/Tender vs Doc Metadata
    const topInfoY = 124;
    pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text('CLIENT & PROJECT DETAILS', 40, topInfoY);
    pdf.font('Helvetica-Bold').fontSize(10).text(docData.client_name || '', 40, topInfoY + 14);
    pdf.fillColor('#334155').font('Helvetica').fontSize(8.5);
    const clientLines = [
      `Tender ID: ${docData.tender_code} — ${docData.tender_title}`,
      docData.client_code ? `Client Code: ${docData.client_code}` : null,
      docData.billing_address ? `Billing: ${docData.billing_address}` : null,
      docData.delivery_address ? `Delivery: ${docData.delivery_address}` : null,
      docData.client_tax_id ? `Client Tax ID: ${docData.client_tax_id}` : null
    ].filter(Boolean);
    pdf.text(clientLines.join('\n'), 40, topInfoY + 28, { width: 250 });

    pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text('DOCUMENT METADATA', 310, topInfoY);
    pdf.fillColor('#334155').font('Helvetica').fontSize(8.5);
    const metaLines = [
      `Issue Date: ${fmtDate(docData.issue_date)}`,
      docData.doc_type === 'QUOTATION' ? `Valid Until: ${fmtDate(docData.valid_until)}` : null,
      docData.doc_type === 'BILL' ? `Due Date: ${fmtDate(docData.due_date)}` : null,
      docData.doc_type === 'BILL' ? `Payment Status: ${docData.payment_status}` : null,
      docData.doc_type === 'CHALLAN' ? `Dispatch Date: ${fmtDate(docData.dispatch_date)}` : null,
      docData.vehicle_no ? `Vehicle / Courier: ${docData.vehicle_no}` : null,
      docData.driver_name ? `Driver / Carrier: ${docData.driver_name}` : null,
      docData.recipient_name ? `Recipient: ${docData.recipient_name}` : null,
      docData.po_reference ? `PO Ref: ${docData.po_reference}` : null,
      docData.payment_terms ? `Payment Terms: ${docData.payment_terms}` : null,
      docData.source_doc_number ? `Source Doc: ${docData.source_doc_number}` : null
    ].filter(Boolean);
    pdf.text(metaLines.join('\n'), 310, topInfoY + 14, { width: 170 });

    // Subject Banner
    let cursorY = Math.max(pdf.y, topInfoY + 95) + 10;
    if (docData.subject) {
      pdf.roundedRect(40, cursorY, pageWidth, 24, 3).fill('#F1F5F9');
      pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text(`Subject: ${docData.subject}`, 48, cursorY + 7, { width: pageWidth - 16 });
      cursorY += 34;
    }

    // Items Table Header
    const drawTableHeader = (y) => {
      pdf.rect(40, y, pageWidth, 22).fill('#0F172A');
      pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
      pdf.text('#', 46, y + 7, { width: 20 });
      pdf.text('SKU & Item Description', 68, y + 7, { width: hidePrices ? 340 : 210 });
      pdf.text('Qty', hidePrices ? 420 : 282, y + 7, { width: 45, align: 'right' });
      pdf.text('Unit', hidePrices ? 475 : 332, y + 7, { width: 40 });
      if (!hidePrices) {
        pdf.text('Rate', 372, y + 7, { width: 58, align: 'right' });
        pdf.text('Disc', 432, y + 7, { width: 42, align: 'right' });
        pdf.text('Tax%', 476, y + 7, { width: 32, align: 'right' });
        pdf.text('Total', 508, y + 7, { width: 44, align: 'right' });
      }
      return y + 26;
    };

    cursorY = drawTableHeader(cursorY);

    const serializedItems = [];
    docData.items.forEach((item, idx) => {
      const serials = Array.isArray(item.serial_numbers) ? item.serial_numbers : [];
      if (serials.length > 0) {
        serializedItems.push({ sku: item.sku, name: item.product_name, serials });
      }

      const inlineSerialText = serials.length > 0 ? `\nSerials (${serials.length}): ${serials.slice(0, 6).join(', ')}${serials.length > 6 ? ` (+${serials.length - 6} more — see manifest)` : ''}` : '';
      const descText = `${item.product_name} [${item.sku}]${item.description ? `\n${item.description}` : ''}${inlineSerialText}`;
      const textHeight = pdf.heightOfString(descText, { width: hidePrices ? 340 : 210, fontSize: 8 });
      const rowHeight = Math.max(22, textHeight + 10);

      if (cursorY + rowHeight > 740) {
        pdf.addPage();
        cursorY = drawTableHeader(40);
      }

      if (idx % 2 === 1) {
        pdf.rect(40, cursorY - 3, pageWidth, rowHeight).fill('#F8FAFC');
      }

      pdf.fillColor('#0F172A').font('Helvetica').fontSize(8);
      pdf.text(String(idx + 1), 46, cursorY + 2, { width: 20 });
      pdf.font('Helvetica-Bold').text(item.product_name, 68, cursorY + 2, { width: hidePrices ? 340 : 210 });
      const afterNameY = pdf.y;
      pdf.font('Helvetica').fillColor('#475569').fontSize(7.5).text(
        `SKU: ${item.sku}${item.description ? ` — ${item.description}` : ''}${inlineSerialText}`,
        68,
        afterNameY,
        { width: hidePrices ? 340 : 210 }
      );

      pdf.fillColor('#0F172A').font('Helvetica').fontSize(8);
      pdf.text(String(item.quantity), hidePrices ? 420 : 282, cursorY + 2, { width: 45, align: 'right' });
      pdf.text(item.unit || 'pcs', hidePrices ? 475 : 332, cursorY + 2, { width: 40 });

      if (!hidePrices) {
        pdf.text(Number(item.unit_price).toFixed(2), 372, cursorY + 2, { width: 58, align: 'right' });
        pdf.text(Number(item.line_discount).toFixed(2), 432, cursorY + 2, { width: 42, align: 'right' });
        pdf.text(`${Number(item.tax_rate).toFixed(0)}%`, 476, cursorY + 2, { width: 32, align: 'right' });
        pdf.font('Helvetica-Bold').text(Number(item.line_total).toFixed(2), 508, cursorY + 2, { width: 44, align: 'right' });
      }

      cursorY += rowHeight + 2;
      pdf.moveTo(40, cursorY - 2).lineTo(40 + pageWidth, cursorY - 2).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
    });

    // Totals Block (unless hidden on Challan)
    if (!hidePrices) {
      if (cursorY + 95 > 760) {
        pdf.addPage();
        cursorY = 40;
      }
      cursorY += 8;
      const boxX = 345;
      const boxW = 210;
      pdf.roundedRect(boxX, cursorY, boxW, 74, 4).fill('#F8FAFC').stroke('#CBD5E1');
      pdf.fillColor('#334155').font('Helvetica').fontSize(8.5);
      pdf.text('Subtotal:', boxX + 10, cursorY + 10);
      pdf.text(fmtMoney(docData.subtotal, currency), boxX + 90, cursorY + 10, { width: 110, align: 'right' });
      pdf.text('Document Discount:', boxX + 10, cursorY + 25);
      pdf.text(`- ${fmtMoney(docData.discount_total, currency)}`, boxX + 90, cursorY + 25, { width: 110, align: 'right' });
      pdf.text('Tax Total:', boxX + 10, cursorY + 40);
      pdf.text(fmtMoney(docData.tax_total, currency), boxX + 90, cursorY + 40, { width: 110, align: 'right' });
      pdf.moveTo(boxX + 10, cursorY + 54).lineTo(boxX + boxW - 10, cursorY + 54).strokeColor('#CBD5E1').stroke();
      pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10);
      pdf.text('Grand Total:', boxX + 10, cursorY + 58);
      pdf.text(fmtMoney(docData.grand_total, currency), boxX + 90, cursorY + 58, { width: 110, align: 'right' });
      cursorY += 84;
    } else {
      cursorY += 16;
      pdf.fillColor('#475569').font('Helvetica-Oblique').fontSize(8.5).text(
        'Note: Commercial pricing intentionally omitted on Delivery Challan.',
        40,
        cursorY
      );
      cursorY += 20;
    }

    // Notes & Terms
    if (docData.notes || docData.terms_conditions) {
      if (cursorY + 70 > 760) {
        pdf.addPage();
        cursorY = 40;
      }
      pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text('NOTES & TERMS', 40, cursorY);
      cursorY += 12;
      pdf.fillColor('#475569').font('Helvetica').fontSize(8);
      if (docData.notes) {
        pdf.text(`Notes: ${docData.notes}`, 40, cursorY, { width: pageWidth });
        cursorY = pdf.y + 4;
      }
      if (docData.terms_conditions) {
        pdf.text(`Terms: ${docData.terms_conditions}`, 40, cursorY, { width: pageWidth });
        cursorY = pdf.y + 8;
      }
    }

    // Signatures
    if (cursorY + 60 > 770) {
      pdf.addPage();
      cursorY = 40;
    }
    const sigY = Math.max(cursorY + 18, 690);
    pdf.moveTo(40, sigY).lineTo(185, sigY).strokeColor('#64748B').lineWidth(0.7).stroke();
    pdf.moveTo(395, sigY).lineTo(550, sigY).stroke();
    pdf.fillColor('#475569').font('Helvetica').fontSize(8);
    pdf.text('Authorized Signatory', 40, sigY + 5, { width: 145, align: 'center' });
    pdf.text('Client Acceptance / Receiver', 395, sigY + 5, { width: 155, align: 'center' });

    // Appended Serial Number Manifest Page (when serialized units exist)
    if (includeSerialManifest && serializedItems.length > 0) {
      pdf.addPage();
      pdf.rect(0, 0, pdf.page.width, 8).fill(org.accent_color || '#2563EB');
      pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(14).text('APPENDED SERIAL NUMBER MANIFEST', 40, 28);
      pdf.fillColor('#475569').font('Helvetica').fontSize(9).text(
        `Document: ${docData.doc_number} (v${docData.current_version})  •  Tender: ${docData.tender_code}  •  Client: ${docData.client_name}`,
        40,
        48
      );
      let my = 74;
      for (const entry of serializedItems) {
        if (my + 50 > 760) {
          pdf.addPage();
          my = 40;
        }
        pdf.roundedRect(40, my, pageWidth, 22, 3).fill('#F1F5F9');
        pdf.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text(`${entry.name} [${entry.sku}] — ${entry.serials.length} Serialized Unit(s)`, 48, my + 6);
        my += 28;
        pdf.fillColor('#334155').font('Courier').fontSize(8.5).text(entry.serials.join('   |   '), 48, my, { width: pageWidth - 16 });
        my = pdf.y + 14;
      }
    }

    // Footer with page numbers
    const range = pdf.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      pdf.switchToPage(i);
      pdf.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
        `${org.footer_note || 'Generated by S-Tender'}   •   Page ${i + 1} of ${range.count}`,
        40,
        pdf.page.height - 30,
        { width: pageWidth, align: 'center' }
      );
    }

    pdf.end();
  });
}
