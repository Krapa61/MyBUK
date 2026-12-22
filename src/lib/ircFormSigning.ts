import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { ensureTransparentSignOrSealDataUrl, parseImageDataUrlBytes } from './imageAsset';

export type IrcFormPdfType = 'gst' | 'paye' | 'paye_s6' | 'paye_s1' | 'income_tax';
export type IrcEntityType = 'business' | 'company';

interface PlacementBox {
  x: number;
  y: number;
  maxWidth: number;
  maxHeight: number;
  align?: 'bottom-left' | 'bottom-center' | 'center';
}

export interface TinDigitBoxSpec {
  startX: number;
  boxWidth: number;
  count: number;
  y: number;
  size?: number;
}

export const IRC_TIN_BOX_SPECS: Record<
  'gst' | 'paye' | 'paye_s1' | 'paye_s6' | 'income_tax_company' | 'income_tax_business',
  TinDigitBoxSpec
> = {
  gst: { startX: 422.5, boxWidth: 15.8, count: 9, y: 717.5, size: 10 },
  paye: { startX: 401.5, boxWidth: 15.05, count: 9, y: 693.0, size: 9.5 },
  paye_s1: { startX: 420.5, boxWidth: 16.5, count: 9, y: 705.0, size: 10 },
  paye_s6: { startX: 420.5, boxWidth: 16.5, count: 9, y: 705.0, size: 10 },
  income_tax_company: { startX: 426.0, boxWidth: 14.2, count: 9, y: 689.5, size: 9.5 },
  income_tax_business: { startX: 429.5, boxWidth: 14.67, count: 9, y: 706.0, size: 9.5 },
};

export function formatCurrentComputationDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function drawTinDigitsInBoxes(
  page: PDFPage | undefined,
  tinNumber: string,
  spec: TinDigitBoxSpec,
  font: PDFFont
): void {
  if (!page) return;
  const normalized = String(tinNumber || '').replace(/[\s-]+/g, '').trim();
  if (!normalized) return;

  const fontSize = spec.size || 9.5;
  const color = rgb(0.05, 0.05, 0.05);

  if (normalized.length <= spec.count) {
    for (let i = 0; i < normalized.length; i += 1) {
      const ch = normalized[i];
      const charWidth = font.widthOfTextAtSize(ch, fontSize);
      const x = spec.startX + i * spec.boxWidth + Math.max(1, (spec.boxWidth - charWidth) / 2);
      page.drawText(ch, { x, y: spec.y, size: fontSize, font, color });
    }
    return;
  }

  // Fallback for unusually long identifiers so text never overflows outside the TIN grid
  page.drawText(normalized, {
    x: spec.startX + 2,
    y: spec.y,
    size: 8,
    font,
    color,
  });
}

function resolveIndividualFormI(
  pdf: PDFDocument,
  entityType?: IrcEntityType
): boolean {
  return entityType === 'business' || (entityType === undefined && pdf.getPageCount() === 20);
}

async function embedSignOrSealImage(
  pdf: PDFDocument,
  dataUrl: string | undefined,
  kind: 'signature' | 'seal'
): Promise<PDFImage | null> {
  if (!dataUrl || !String(dataUrl).trim()) return null;
  const cleanedDataUrl = await ensureTransparentSignOrSealDataUrl(dataUrl, kind);
  const decoded = parseImageDataUrlBytes(cleanedDataUrl);
  if (!decoded) return null;
  try {
    return decoded.mimeType === 'image/png'
      ? await pdf.embedPng(decoded.bytes)
      : await pdf.embedJpg(decoded.bytes);
  } catch {
    return null;
  }
}

function drawContainedImage(
  page: PDFPage,
  image: PDFImage,
  box: PlacementBox
) {
  const dims = image.scale(1);
  if (!dims.width || !dims.height) return;
  const scale = Math.min(box.maxWidth / dims.width, box.maxHeight / dims.height);
  const width = dims.width * scale;
  const height = dims.height * scale;
  const align = box.align || 'bottom-left';
  const x =
    align === 'center' || align === 'bottom-center'
      ? box.x + (box.maxWidth - width) / 2
      : box.x;
  const y =
    align === 'center'
      ? box.y + (box.maxHeight - height) / 2
      : box.y;
  page.drawImage(image, { x, y, width, height });
}

export async function stampComputationDateOnPdf(params: {
  pdf: PDFDocument;
  taxType: IrcFormPdfType;
  entityType?: IrcEntityType;
  computationDate?: string;
}): Promise<void> {
  const dateText = String(params.computationDate || '').trim() || formatCurrentComputationDate();
  if (!dateText) return;

  const font = await params.pdf.embedFont(StandardFonts.Helvetica);
  const pages = params.pdf.getPages();
  const color = rgb(0.05, 0.05, 0.05);

  const drawDate = (page: PDFPage | undefined, x: number, y: number, size = 9) => {
    if (!page) return;
    page.drawText(dateText, { x, y, size, font, color });
  };

  if (params.taxType === 'gst') {
    drawDate(pages[1] || pages[0], 406, 354, 9);
    return;
  }
  if (params.taxType === 'paye') {
    drawDate(pages[0], 394, 191, 9);
    return;
  }
  if (params.taxType === 'paye_s6') {
    drawDate(pages[0], 402, 77, 9);
    return;
  }
  if (params.taxType === 'paye_s1') {
    drawDate(pages[0], 402, 233, 9);
    return;
  }
  if (resolveIndividualFormI(params.pdf, params.entityType)) {
    drawDate(pages[1] || pages[0], 408, 744, 9);
    return;
  }
  drawDate(pages[0], 408, 92, 9);
}

export async function stampEntitySignAndSealOnPdf(params: {
  pdf: PDFDocument;
  taxType: IrcFormPdfType;
  entityType?: IrcEntityType;
  eSignatureDataUrl?: string;
  commonSealDataUrl?: string;
}): Promise<void> {
  const [sigImage, sealImage] = await Promise.all([
    embedSignOrSealImage(params.pdf, params.eSignatureDataUrl, 'signature'),
    embedSignOrSealImage(params.pdf, params.commonSealDataUrl, 'seal'),
  ]);

  if (!sigImage && !sealImage) return;

  const pages = params.pdf.getPages();
  const stampAt = (
    page: PDFPage | undefined,
    sigBox: PlacementBox,
    sealBox: PlacementBox
  ) => {
    if (!page) return;
    if (sigImage) drawContainedImage(page, sigImage, { ...sigBox, align: sigBox.align || 'bottom-left' });
    if (sealImage) drawContainedImage(page, sealImage, { ...sealBox, align: sealBox.align || 'center' });
  };

  // IRC Form G1 (Goods & Services Tax Return): SIGNATURE OF PUBLIC OFFICER is on Page 2
  // Signature sits on SIGNED: line (84..269); Common Seal sits right next to it (274..350) before DATE: (370+)
  if (params.taxType === 'gst') {
    stampAt(
      pages[1] || pages[0],
      { x: 84, y: 345, maxWidth: 185, maxHeight: 48, align: 'bottom-left' },
      { x: 274, y: 342, maxWidth: 76, maxHeight: 56, align: 'center' }
    );
    return;
  }

  // IRC Form S2 (Remittance by Group Employer): SIGNATURE OF PUBLIC OFFICER is on Page 1 (Page 2 is Notes/Example)
  // Signature sits on SIGNED: line (102..264); Common Seal sits right next to it (270..348) before DATE: (360+)
  if (params.taxType === 'paye') {
    stampAt(
      pages[0],
      { x: 102, y: 178, maxWidth: 162, maxHeight: 52, align: 'bottom-left' },
      { x: 270, y: 162, maxWidth: 78, maxHeight: 68, align: 'center' }
    );
    return;
  }

  // IRC Form S6 (Group Employer Reconciliation Statement): DECLARATION is at bottom of Page 1
  // Signature sits on SIGNED: line (76..262); Common Seal sits right next to it (268..344) before DATE: (368+)
  if (params.taxType === 'paye_s6') {
    stampAt(
      pages[0],
      { x: 76, y: 66, maxWidth: 186, maxHeight: 48, align: 'bottom-left' },
      { x: 268, y: 64, maxWidth: 76, maxHeight: 54, align: 'center' }
    );
    return;
  }

  // IRC Form S1 (Salary and Wages Statement of Earnings): SIGNATURE OF AUTHORISED PERSON is on Page 1
  // Signature sits on SIGNED: line (74..259); Common Seal sits right next to it (266..342) before DATE: (368+)
  if (params.taxType === 'paye_s1') {
    stampAt(
      pages[0],
      { x: 74, y: 224, maxWidth: 185, maxHeight: 48, align: 'bottom-left' },
      { x: 266, y: 221, maxWidth: 76, maxHeight: 56, align: 'center' }
    );
    return;
  }

  // Income Tax Returns:
  // - Company -> IRC Form C (24 pages): PUBLIC OFFICER'S / TRUSTEE'S DECLARATION is on Page 1
  // - Business / Individual -> IRC Form I (20 pages): DECLARATION BY TAXPAYER is on Page 2
  if (resolveIndividualFormI(params.pdf, params.entityType)) {
    stampAt(
      pages[1] || pages[0],
      { x: 82, y: 734, maxWidth: 196, maxHeight: 46, align: 'bottom-left' },
      { x: 284, y: 733, maxWidth: 76, maxHeight: 50, align: 'center' }
    );
    return;
  }

  stampAt(
    pages[0],
    { x: 92, y: 80, maxWidth: 190, maxHeight: 46, align: 'bottom-left' },
    { x: 288, y: 78, maxWidth: 74, maxHeight: 52, align: 'center' }
  );
}

export async function buildFilledOfficialIrcPdfBytes(params: {
  templateBytes: ArrayBuffer | Uint8Array;
  taxType: 'gst' | 'paye' | 'paye_s1' | 'paye_s6' | 'income_tax';
  entityType?: IrcEntityType;
  orgName: string;
  tinNumber: string;
  emailAddress?: string;
  phoneNumber?: string;
  province?: string;
  country?: string;
  mailingAddress?: string;
  poBox?: string;
  city?: string;
  postalCode?: string;
  streetAddress?: string;
  employeeName?: string;
  employeeTin?: string;
  employeeEmail?: string;
  employeePhone?: string;
  employeeAddress?: string;
  employeePoBox?: string;
  dependantCount?: number;
  taxResidency?: 'resident' | 'non_resident';
  grossCents?: number;
  payeCents?: number;
  allowancesCents?: number;
  benefitsCents?: number;
  terminationCents?: number;
  filing: {
    startDate?: string;
    endDate?: string;
    outputTaxCents?: number;
    inputTaxCents?: number;
    estimatedLiabilityCents?: number;
    previewData?: Record<string, any>;
  };
  computationDate?: string;
  eSignatureDataUrl?: string;
  commonSealDataUrl?: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(params.templateBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  const first = pages[0];
  const name = params.orgName;
  const tin = params.tinNumber;
  const periodStart = params.filing.startDate || '';
  const periodEnd = params.filing.endDate || '';
  const previewData = params.filing.previewData || {};
  const computationDate =
    String(params.computationDate || '').trim() || formatCurrentComputationDate();
  const pgk = (cents: number) =>
    (Number(cents) / 100).toLocaleString('en-PG', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const liability = pgk(params.filing.estimatedLiabilityCents || 0);
  const draw = (page: typeof first, text: string, x: number, y: number, size = 8) => {
    if (!page) return;
    page.drawText(String(text || ''), { x, y, size, font, color: rgb(0.05, 0.05, 0.05) });
  };
  const drawFit = (page: typeof first, text: string, x: number, y: number, maxWidth: number, preferredSize = 8) => {
    if (!page) return;
    let value = String(text || '');
    let size = preferredSize;
    while (value.length > 0 && font.widthOfTextAtSize(value, size) > maxWidth) {
      value = value.slice(0, -1);
    }
    while (size > 4.5 && font.widthOfTextAtSize(value, size) > maxWidth) {
      size -= 0.5;
    }
    page.drawText(value, { x, y, size, font, color: rgb(0.05, 0.05, 0.05) });
  };
  const clearAndDrawFit = (page: typeof first, text: string, x: number, y: number, maxWidth: number, maxHeight: number, preferredSize = 8) => {
    if (!page) return;
    void maxHeight;
    drawFit(page, text, x, y, maxWidth, preferredSize);
  };
  const drawInS1Box = (
    page: typeof first,
    text: string,
    x: number,
    y: number,
    boxWidth: number,
    boxHeight: number,
    preferredSize = 8,
    align: 'left' | 'right' = 'left'
  ) => {
    if (!page) return;
    const padding = 4;
    const maxWidth = Math.max(12, boxWidth - padding * 2);
    let value = String(text || '').trim();
    let size = preferredSize;
    while (value.length > 0 && font.widthOfTextAtSize(value, size) > maxWidth) {
      size -= 0.25;
      if (size <= 5.5) break;
    }
    if (font.widthOfTextAtSize(value, size) > maxWidth) {
      while (value.length > 0 && font.widthOfTextAtSize(`${value}...`, size) > maxWidth) {
        value = value.slice(0, -1);
      }
      value = `${value}...`;
    }
    const textWidth = font.widthOfTextAtSize(value, size);
    const baselineY = y + Math.max(2, (boxHeight - size) / 2);
    page.drawText(value, {
      x: align === 'right'
        ? x + boxWidth - padding - textWidth
        : x + padding,
      y: baselineY,
      size,
      font,
      color: rgb(0.05, 0.05, 0.05),
    });
  };
  const drawRightFitInGstBox = (page: typeof first, text: string, x: number, y: number, boxWidth: number, boxHeight: number, preferredSize = 8.5) => {
    if (!page) return;
    const horizontalPadding = 6;
    const maxTextWidth = boxWidth - horizontalPadding * 2;
    let value = String(text || '');
    let size = preferredSize;
    while (value.length > 0 && font.widthOfTextAtSize(value, size) > maxTextWidth) {
      value = value.slice(0, -1);
    }
    while (size > 6 && font.widthOfTextAtSize(value, size) > maxTextWidth) {
      size -= 0.5;
    }
    const textWidth = font.widthOfTextAtSize(value, size);
    void boxHeight;
    page.drawText(value, {
      x: x + boxWidth - horizontalPadding - textWidth,
      y,
      size,
      font,
      color: rgb(0.05, 0.05, 0.05),
    });
  };

  if (params.taxType === 'gst') {
    drawFit(first, name, 212, 657, 390, 9);
    drawTinDigitsInBoxes(first, tin, IRC_TIN_BOX_SPECS.gst, font);
    drawFit(first, params.phoneNumber || '', 212, 601, 390, 8);
    drawFit(first, params.emailAddress || '', 212, 579, 390, 8);
    drawFit(first, params.streetAddress || params.mailingAddress || '', 212, 544, 390, 8);
    drawFit(first, params.poBox || '', 212, 526, 390, 8);
    drawFit(first, params.country || 'Papua New Guinea', 212, 488, 190, 8);
    drawFit(first, params.province || previewData.province || '', 400, 488, 155, 8);
    drawFit(first, params.city || '', 212, 451, 180, 8);
    drawFit(first, params.postalCode || '', 440, 451, 115, 8);
    drawFit(first, periodStart.slice(5, 7), 205, 447, 42, 9);
    drawFit(first, periodEnd.slice(0, 4), 420, 447, 80, 9);
    drawRightFitInGstBox(first, pgk(previewData.totalSalesCents || previewData.taxableSalesCents || 0), 445, 402, 108, 18);
    drawRightFitInGstBox(first, pgk(previewData.exemptSalesCents || 0), 445, 382, 108, 18);
    drawRightFitInGstBox(first, pgk(previewData.zeroRatedSalesCents || 0), 445, 362, 108, 18);
    drawRightFitInGstBox(first, pgk(previewData.taxableSalesCents || 0), 445, 323, 108, 18);
    drawRightFitInGstBox(first, pgk(params.filing.outputTaxCents || 0), 445, 303, 108, 18);
    drawRightFitInGstBox(first, pgk(previewData.deferredImportLiabilitiesCents || 0), 445, 283, 108, 18);
    drawRightFitInGstBox(first, pgk(previewData.gstPaidOnInputsCents || params.filing.inputTaxCents || 0), 445, 249, 108, 18);
    const gstPaidExemptCents = Number(previewData.gstPaidExemptSalesCents || 0);
    const gstPaidPrivateCents = Number(previewData.gstPaidPrivatePurposesCents || 0);
    drawRightFitInGstBox(first, pgk(gstPaidExemptCents), 445, 229, 108, 20);
    drawRightFitInGstBox(first, pgk(gstPaidPrivateCents), 445, 209, 108, 20);
    const gstInputCreditsCents = Math.max(
      0,
      Number(params.filing.inputTaxCents || 0) - gstPaidExemptCents - gstPaidPrivateCents
    );
    drawRightFitInGstBox(first, pgk(gstInputCreditsCents), 445, 169, 108, 20);
    drawRightFitInGstBox(first, pgk(params.filing.outputTaxCents || 0), 445, 138, 108, 18);
    drawRightFitInGstBox(first, pgk(params.filing.inputTaxCents || 0), 445, 118, 108, 18);
    drawRightFitInGstBox(first, liability, 445, 94, 108, 18);
    drawRightFitInGstBox(first, pgk(previewData.section65aCreditCents || 0), 445, 69, 108, 18);
  } else if (params.taxType === 'paye') {
    clearAndDrawFit(first, name, 212, 638, 390, 18, 9);
    drawTinDigitsInBoxes(first, tin, IRC_TIN_BOX_SPECS.paye, font);
    clearAndDrawFit(first, params.phoneNumber || '', 212, 601, 390, 18, 8);
    clearAndDrawFit(first, params.emailAddress || '', 212, 579, 390, 18, 8);
    clearAndDrawFit(first, params.streetAddress || params.mailingAddress || '', 212, 544, 390, 18, 8);
    clearAndDrawFit(first, params.poBox || '', 212, 526, 390, 18, 8);
    clearAndDrawFit(first, params.country || 'Papua New Guinea', 212, 488, 190, 18, 8);
    clearAndDrawFit(first, params.province || previewData.province || '', 400, 488, 155, 18, 8);
    clearAndDrawFit(first, params.city || '', 212, 451, 180, 18, 8);
    clearAndDrawFit(first, previewData.establishment || 'Head Office', 315, 452, 180, 18, 8);
    clearAndDrawFit(first, periodEnd.slice(5, 7), 350, 427, 42, 18, 9);
    clearAndDrawFit(first, periodEnd.slice(0, 4), 470, 427, 80, 18, 9);
    clearAndDrawFit(first, String(previewData.employeeCount || 0), 365, 393, 55, 18, 9);
    clearAndDrawFit(first, pgk(previewData.totalGrossCents || 0), 390, 375, 150, 18, 9);
    clearAndDrawFit(first, String(previewData.employeesWithPayeCount || 0), 365, 353, 55, 18, 9);
    clearAndDrawFit(first, pgk(previewData.totalSalaryWithPayeCents || previewData.totalGrossCents || 0), 390, 313, 150, 18, 9);
    clearAndDrawFit(first, pgk(previewData.payeDeductionsCents || params.filing.estimatedLiabilityCents || 0), 390, 282, 150, 18, 9);
    if (pages[1]) {
      clearAndDrawFit(pages[1], name, 212, 638, 390, 18, 9);
      drawTinDigitsInBoxes(pages[1], tin, IRC_TIN_BOX_SPECS.paye, font);
      clearAndDrawFit(pages[1], periodEnd.slice(5, 7), 350, 427, 42, 18, 9);
      clearAndDrawFit(pages[1], periodEnd.slice(0, 4), 470, 427, 80, 18, 9);
      clearAndDrawFit(pages[1], String(previewData.employeeCount || 0), 365, 393, 55, 18, 9);
      clearAndDrawFit(pages[1], pgk(previewData.totalGrossCents || 0), 390, 375, 150, 18, 9);
      clearAndDrawFit(pages[1], String(previewData.employeesWithPayeCount || 0), 365, 353, 55, 18, 9);
      clearAndDrawFit(pages[1], pgk(previewData.totalSalaryWithPayeCents || previewData.totalGrossCents || 0), 390, 313, 150, 18, 9);
      clearAndDrawFit(pages[1], pgk(previewData.payeDeductionsCents || params.filing.estimatedLiabilityCents || 0), 390, 282, 150, 18, 9);
    }
  } else if (params.taxType === 'paye_s1') {
    drawTinDigitsInBoxes(first, tin, IRC_TIN_BOX_SPECS.paye_s1, font);
    drawInS1Box(first, params.orgName, 212, 626, 390, 24, 8.5);
    drawInS1Box(first, params.streetAddress || params.mailingAddress || '', 212, 604, 390, 22, 7.5);
    drawInS1Box(first, params.phoneNumber || '', 212, 578, 390, 20, 7.5);
    drawInS1Box(first, params.emailAddress || '', 212, 556, 390, 20, 7.5);
    drawInS1Box(first, params.employeeTin || previewData.tinNumber || '', 212, 528, 390, 20, 8);
    drawInS1Box(first, params.employeeName || previewData.fullName || 'Employee', 212, 506, 390, 22, 8.5);
    drawInS1Box(first, params.employeeAddress || params.streetAddress || params.mailingAddress || '', 212, 484, 390, 22, 7.5);
    drawInS1Box(first, String(params.dependantCount ?? previewData.dependantCount ?? 0), 160, 448, 55, 18, 8);
    drawInS1Box(first, periodStart.slice(5, 7), 170, 430, 48, 18, 8);
    drawInS1Box(first, periodStart.slice(0, 4), 300, 430, 72, 18, 8);
    drawInS1Box(first, periodEnd.slice(5, 7), 405, 430, 48, 18, 8);
    drawInS1Box(first, periodEnd.slice(0, 4), 500, 430, 72, 18, 8);
    drawInS1Box(first, pgk(Number(params.grossCents ?? previewData.grossCents ?? 0)), 475, 370, 85, 24, 8.5, 'right');
    drawInS1Box(first, pgk(Number(params.allowancesCents ?? previewData.allowancesCents ?? 0)), 475, 338, 85, 24, 8.5, 'right');
    drawInS1Box(first, pgk(Number(params.benefitsCents ?? previewData.benefitsCents ?? 0)), 475, 306, 85, 24, 8.5, 'right');
    drawInS1Box(first, pgk(Number(params.terminationCents ?? previewData.terminationCents ?? 0)), 475, 274, 85, 24, 8.5, 'right');
    drawInS1Box(first, pgk(Number(params.payeCents ?? previewData.payeCents ?? 0)), 475, 242, 85, 24, 8.5, 'right');
  } else if (params.taxType === 'paye_s6') {
    clearAndDrawFit(first, name, 180, 610, 300, 18, 9);
    drawTinDigitsInBoxes(first, tin, IRC_TIN_BOX_SPECS.paye_s6, font);
    clearAndDrawFit(first, params.phoneNumber || '', 180, 590, 300, 18, 8);
    clearAndDrawFit(first, params.emailAddress || '', 180, 572, 300, 18, 8);
    clearAndDrawFit(first, params.streetAddress || params.mailingAddress || '', 180, 554, 300, 18, 8);
    clearAndDrawFit(first, params.poBox || '', 180, 536, 300, 18, 8);
    clearAndDrawFit(first, params.city || '', 180, 518, 180, 18, 8);
    clearAndDrawFit(first, params.province || previewData.province || '', 410, 518, 150, 18, 8);
    clearAndDrawFit(first, '1 January', 245, 430, 100, 18, 8);
    clearAndDrawFit(first, `31 December ${periodEnd.slice(0, 4)}`, 400, 430, 150, 18, 8);
    clearAndDrawFit(first, periodEnd.slice(0, 4), 500, 430, 60, 18, 8);
    const monthly = Array.isArray(previewData.monthly) ? previewData.monthly : [];
    const amountByMonth = new Map<number, number>(
      monthly.map((row: any) => [Number(row.month), Number(row.amountCents || 0)])
    );
    for (let month = 1; month <= 6; month += 1) {
      clearAndDrawFit(first, pgk(amountByMonth.get(month) || 0), 125, 352 - (month - 1) * 18, 115, 18, 8);
    }
    for (let month = 7; month <= 12; month += 1) {
      clearAndDrawFit(first, pgk(amountByMonth.get(month) || 0), 445, 352 - (month - 7) * 18, 115, 18, 8);
    }
    clearAndDrawFit(first, pgk(previewData.totalDeductionsCents || params.filing.estimatedLiabilityCents || 0), 445, 214, 115, 18, 9);
  } else if (params.taxType === 'income_tax') {
    const isFormI = resolveIndividualFormI(pdf, params.entityType);
    clearAndDrawFit(first, name, 172, isFormI ? 614 : 606, 260, 18, 9);
    clearAndDrawFit(first, params.phoneNumber || '', 172, isFormI ? 596 : 588, 260, 18, 8);
    clearAndDrawFit(first, params.emailAddress || '', 172, isFormI ? 578 : 570, 260, 18, 8);
    clearAndDrawFit(first, params.streetAddress || params.mailingAddress || '', 172, isFormI ? 560 : 552, 260, 18, 8);
    clearAndDrawFit(first, params.poBox || '', 172, isFormI ? 542 : 534, 260, 18, 8);
    clearAndDrawFit(first, params.city || '', 172, isFormI ? 524 : 516, 180, 18, 8);
    clearAndDrawFit(first, params.province || previewData.province || '', 410, isFormI ? 524 : 516, 150, 18, 8);
    drawTinDigitsInBoxes(
      first,
      tin,
      isFormI ? IRC_TIN_BOX_SPECS.income_tax_business : IRC_TIN_BOX_SPECS.income_tax_company,
      font
    );
    clearAndDrawFit(first, periodStart, 175, isFormI ? 376 : 381, 100, 18, 8);
    clearAndDrawFit(first, periodEnd, 428, isFormI ? 376 : 381, 100, 18, 8);
    clearAndDrawFit(first, pgk(previewData.assessableIncomeCents || params.filing.outputTaxCents || 0), 470, isFormI ? 650 : 630, 110, 18, 8);
    clearAndDrawFit(first, pgk(previewData.allowableDeductionsCents || params.filing.inputTaxCents || 0), 470, isFormI ? 625 : 605, 110, 18, 8);
    clearAndDrawFit(first, pgk(previewData.taxableProfitCents || 0), 470, isFormI ? 600 : 580, 110, 18, 8);
    clearAndDrawFit(first, liability, 470, isFormI ? 575 : 555, 110, 18, 9);
  }

  await stampComputationDateOnPdf({
    pdf,
    taxType: params.taxType,
    entityType: params.entityType,
    computationDate,
  });

  await stampEntitySignAndSealOnPdf({
    pdf,
    taxType: params.taxType,
    entityType: params.entityType,
    eSignatureDataUrl: params.eSignatureDataUrl,
    commonSealDataUrl: params.commonSealDataUrl,
  });

  return pdf.save();
}
