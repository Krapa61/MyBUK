import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import {
  MAX_ORG_IMAGE_DATA_URL_LENGTH,
  findAlphaCropBounds,
  isSupportedImageDataUrl,
  parseImageDataUrlBytes,
  removeBackgroundFromImageRgba,
} from './imageAsset';
import {
  IRC_TIN_BOX_SPECS,
  buildFilledOfficialIrcPdfBytes,
  drawTinDigitsInBoxes,
  formatCurrentComputationDate,
  stampComputationDateOnPdf,
  stampEntitySignAndSealOnPdf,
} from './ircFormSigning';

const SAMPLE_1X1_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SAMPLE_PNG_DATA_URL = `data:image/png;base64,${SAMPLE_1X1_PNG_BASE64}`;

describe('imageAsset helpers', () => {
  it('validates supported image data URLs and rejects invalid or oversized payloads', () => {
    assert.equal(isSupportedImageDataUrl(SAMPLE_PNG_DATA_URL), true);
    assert.equal(isSupportedImageDataUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
    assert.equal(isSupportedImageDataUrl('data:image/webp;base64,UklGRh4='), true);
    assert.equal(isSupportedImageDataUrl(''), false);
    assert.equal(isSupportedImageDataUrl('https://example.com/sig.png'), false);
    assert.equal(isSupportedImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);

    const oversized = `data:image/png;base64,${'A'.repeat(MAX_ORG_IMAGE_DATA_URL_LENGTH)}`;
    assert.equal(isSupportedImageDataUrl(oversized), false);
  });

  it('decodes PNG and JPEG data URLs into binary bytes and returns null for invalid inputs', () => {
    const decoded = parseImageDataUrlBytes(SAMPLE_PNG_DATA_URL);
    assert.ok(decoded);
    assert.equal(decoded.mimeType, 'image/png');
    assert.ok(decoded.bytes.length > 0);
    assert.deepEqual(Array.from(decoded.bytes.slice(0, 4)), [137, 80, 78, 71]);

    const jpeg = parseImageDataUrlBytes('data:image/jpg;base64,/9j/4AAQSkZJRg==');
    assert.ok(jpeg);
    assert.equal(jpeg.mimeType, 'image/jpeg');

    assert.equal(parseImageDataUrlBytes(''), null);
    assert.equal(parseImageDataUrlBytes('data:image/webp;base64,UklGRh4='), null);
    assert.equal(parseImageDataUrlBytes('not-a-data-url'), null);
  });

  it('removes solid/shaded paper backgrounds while preserving dark signatures and colored seals and crops tightly', () => {
    const w = 64;
    const h = 48;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4;
        rgba[idx] = 246 - Math.round(x * 0.15);
        rgba[idx + 1] = 243 - Math.round(y * 0.15);
        rgba[idx + 2] = 235;
        rgba[idx + 3] = 255;
      }
    }
    // Draw dark ink signature stroke inside [18..42, 16..30]
    for (let x = 18; x <= 42; x += 1) {
      const y = 22 + Math.round(Math.sin(x * 0.3) * 4);
      const idx = (y * w + x) * 4;
      rgba[idx] = 15;
      rgba[idx + 1] = 24;
      rgba[idx + 2] = 60;
    }

    const crop = removeBackgroundFromImageRgba(rgba, w, h);

    // Top-left paper background must now be transparent
    assert.equal(rgba[3], 0);
    // Signature stroke pixel at x=25 (y = 22 + round(sin(25 * 0.3) * 4) = 26) stays opaque
    const centerIdx = (26 * w + 25) * 4;
    assert.equal(rgba[centerIdx + 3], 255);
    // Crop tightly wraps signature instead of keeping full 64x48 sheet
    assert.ok(crop.x >= 12 && crop.x <= 18);
    assert.ok(crop.width < 36);
    assert.ok(crop.height < 24);
  });

  it('preserves colored stamp ink and existing alpha transparency when computing crop bounds', () => {
    const w = 48;
    const h = 48;
    // Shaded paper + blue common seal ring
    const seal = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4;
        const d = Math.hypot(x - 24, y - 24);
        if (d >= 11 && d <= 14) {
          seal[idx] = 24;
          seal[idx + 1] = 82;
          seal[idx + 2] = 198;
          seal[idx + 3] = 255;
        } else {
          seal[idx] = 242;
          seal[idx + 1] = 240;
          seal[idx + 2] = 236;
          seal[idx + 3] = 255;
        }
      }
    }
    const crop = removeBackgroundFromImageRgba(seal, w, h);
    assert.equal(seal[3], 0);
    const ringIdx = (11 * w + 24) * 4;
    assert.equal(seal[ringIdx + 3], 255);
    assert.ok(crop.width <= 38 && crop.height <= 38);

    // Already-transparent PNG keeps interior pixels untouched
    const transparentPng = new Uint8ClampedArray(20 * 20 * 4);
    const dotIdx = (10 * 20 + 10) * 4;
    transparentPng[dotIdx] = 255;
    transparentPng[dotIdx + 1] = 255;
    transparentPng[dotIdx + 2] = 255;
    transparentPng[dotIdx + 3] = 255;
    const alphaCrop = findAlphaCropBounds(transparentPng, 20, 20, 20, 2);
    assert.deepEqual(alphaCrop, { x: 8, y: 8, width: 5, height: 5 });
    removeBackgroundFromImageRgba(transparentPng, 20, 20);
    assert.equal(transparentPng[dotIdx + 3], 255);

    // Signature drawn on white paper box inside a 2px transparent PNG border
    const bordered = new Uint8ClampedArray(30 * 24 * 4);
    for (let y = 2; y < 22; y += 1) {
      for (let x = 2; x < 28; x += 1) {
        const idx = (y * 30 + x) * 4;
        bordered[idx] = 248;
        bordered[idx + 1] = 248;
        bordered[idx + 2] = 246;
        bordered[idx + 3] = 255;
      }
    }
    for (let x = 8; x <= 20; x += 1) {
      const idx = (12 * 30 + x) * 4;
      bordered[idx] = 15;
      bordered[idx + 1] = 20;
      bordered[idx + 2] = 40;
    }
    const borderedCrop = removeBackgroundFromImageRgba(bordered, 30, 24);
    assert.equal(bordered[(4 * 30 + 4) * 4 + 3], 0);
    assert.equal(bordered[(12 * 30 + 14) * 4 + 3], 255);
    assert.ok(borderedCrop.height < 16);
  });
});

function pageHasXObjectImages(pdf: PDFDocument, pageIndex: number): boolean {
  const page = pdf.getPages()[pageIndex];
  if (!page) return false;
  const xObject = page.node.Resources()?.lookup(PDFName.of('XObject'));
  return Boolean(xObject);
}

describe('ircFormSigning helpers', () => {
  it('formats current local computation date as YYYY-MM-DD', () => {
    const sampleDate = new Date(2026, 11, 20, 9, 30, 0);
    assert.equal(formatCurrentComputationDate(sampleDate), '2026-12-20');
  });

  it('embeds entity e-signature and common seal onto multi-page and single-page PDFs', async () => {
    for (const taxType of ['gst', 'paye', 'paye_s6', 'paye_s1', 'income_tax'] as const) {
      const unsignedPdf = await PDFDocument.create();
      unsignedPdf.addPage([595, 842]);
      unsignedPdf.addPage([595, 842]);
      unsignedPdf.addPage([595, 842]);
      const unsignedBytes = await unsignedPdf.save();

      const signedPdf = await PDFDocument.load(unsignedBytes);
      await stampEntitySignAndSealOnPdf({
        pdf: signedPdf,
        taxType,
        eSignatureDataUrl: SAMPLE_PNG_DATA_URL,
        commonSealDataUrl: SAMPLE_PNG_DATA_URL,
      });
      const signedBytes = await signedPdf.save();

      assert.ok(
        signedBytes.length > unsignedBytes.length,
        `Expected ${taxType} PDF with embedded signature & seal to be larger than unsigned PDF`
      );
    }
  });

  it('places TIN digits, computation dates, signatures, and adjacent seals only on official declaration pages', async () => {
    const readTemplate = (name: string) =>
      fs.readFileSync(path.resolve(process.cwd(), 'public', 'official-forms', name));

    // Form G1: declaration is on Page 2 (index 1) ONLY, not Page 3 Notes (index 2)
    const g1Doc = await PDFDocument.load(readTemplate('IRC-G1-Goods-and-Services-Tax-Return.pdf'));
    const g1P2Before = g1Doc.getPages()[1].node.Contents()?.toString() || '';
    const g1P3Before = g1Doc.getPages()[2].node.Contents()?.toString() || '';
    await stampComputationDateOnPdf({ pdf: g1Doc, taxType: 'gst', computationDate: '2026-12-20' });
    await stampEntitySignAndSealOnPdf({
      pdf: g1Doc,
      taxType: 'gst',
      eSignatureDataUrl: SAMPLE_PNG_DATA_URL,
      commonSealDataUrl: SAMPLE_PNG_DATA_URL,
    });
    assert.notEqual(g1Doc.getPages()[1].node.Contents()?.toString() || '', g1P2Before);
    assert.equal(g1Doc.getPages()[2].node.Contents()?.toString() || '', g1P3Before);
    assert.equal(pageHasXObjectImages(g1Doc, 1), true);

    // Form S2: declaration is on Page 1 (index 0) ONLY, not Page 2 Example (index 1)
    const s2Doc = await PDFDocument.load(readTemplate('IRC-S2-Salary-Wages-Tax-Remittance.pdf'));
    const s2P2Before = s2Doc.getPages()[1].node.Contents()?.toString() || '';
    await stampComputationDateOnPdf({ pdf: s2Doc, taxType: 'paye', computationDate: '2026-12-20' });
    await stampEntitySignAndSealOnPdf({
      pdf: s2Doc,
      taxType: 'paye',
      eSignatureDataUrl: SAMPLE_PNG_DATA_URL,
      commonSealDataUrl: SAMPLE_PNG_DATA_URL,
    });
    assert.equal(s2Doc.getPages()[1].node.Contents()?.toString() || '', s2P2Before);

    // Form S1 & Form S6: declaration + date are on Page 1 (index 0)
    const s1Doc = await PDFDocument.load(readTemplate('IRC-S1-Salary-Wages-Statement.pdf'));
    const s1P1Before = s1Doc.getPages()[0].node.Contents()?.toString() || '';
    const s1Font = await s1Doc.embedFont('Helvetica');
    drawTinDigitsInBoxes(s1Doc.getPages()[0], '500123456', IRC_TIN_BOX_SPECS.paye_s1, s1Font);
    await stampComputationDateOnPdf({ pdf: s1Doc, taxType: 'paye_s1', computationDate: '2026-12-20' });
    assert.notEqual(s1Doc.getPages()[0].node.Contents()?.toString() || '', s1P1Before);

    const s6Doc = await PDFDocument.load(readTemplate('IRC-S6-Annual-Reconciliation.pdf'));
    const s6P1Before = s6Doc.getPages()[0].node.Contents()?.toString() || '';
    await stampComputationDateOnPdf({ pdf: s6Doc, taxType: 'paye_s6', computationDate: '2026-12-20' });
    assert.notEqual(s6Doc.getPages()[0].node.Contents()?.toString() || '', s6P1Before);

    // Form C (company): PUBLIC OFFICER'S DECLARATION is on Page 1 (index 0)
    const formCDoc = await PDFDocument.load(readTemplate('IRC-Form-C-2023.pdf'));
    const fcP1Before = formCDoc.getPages()[0].node.Contents()?.toString() || '';
    const fcP2Before = formCDoc.getPages()[1].node.Contents()?.toString() || '';
    await stampComputationDateOnPdf({
      pdf: formCDoc,
      taxType: 'income_tax',
      entityType: 'company',
      computationDate: '2026-12-20',
    });
    await stampEntitySignAndSealOnPdf({
      pdf: formCDoc,
      taxType: 'income_tax',
      entityType: 'company',
      eSignatureDataUrl: SAMPLE_PNG_DATA_URL,
      commonSealDataUrl: SAMPLE_PNG_DATA_URL,
    });
    assert.notEqual(formCDoc.getPages()[0].node.Contents()?.toString() || '', fcP1Before);
    assert.equal(formCDoc.getPages()[1].node.Contents()?.toString() || '', fcP2Before);

    // Form I (business): DECLARATION BY TAXPAYER is on Page 2 (index 1), not Page 1
    const formIDoc = await PDFDocument.load(readTemplate('IRC-Form-I-2023.pdf'));
    const fiP1Before = formIDoc.getPages()[0].node.Contents()?.toString() || '';
    const fiP2Before = formIDoc.getPages()[1].node.Contents()?.toString() || '';
    await stampComputationDateOnPdf({
      pdf: formIDoc,
      taxType: 'income_tax',
      entityType: 'business',
      computationDate: '2026-12-20',
    });
    await stampEntitySignAndSealOnPdf({
      pdf: formIDoc,
      taxType: 'income_tax',
      entityType: 'business',
      eSignatureDataUrl: SAMPLE_PNG_DATA_URL,
      commonSealDataUrl: SAMPLE_PNG_DATA_URL,
    });
    assert.equal(formIDoc.getPages()[0].node.Contents()?.toString() || '', fiP1Before);
    assert.notEqual(formIDoc.getPages()[1].node.Contents()?.toString() || '', fiP2Before);
  });

  it('fills IRC form fields including TIN boxes and computation date via buildFilledOfficialIrcPdfBytes', async () => {
    const templatePdf = await PDFDocument.create();
    templatePdf.addPage([595, 842]);
    templatePdf.addPage([595, 842]);
    const templateBytes = await templatePdf.save();

    const unsignedFilled = await buildFilledOfficialIrcPdfBytes({
      templateBytes,
      taxType: 'gst',
      orgName: 'Pacific Traders Ltd',
      tinNumber: '500-123-456',
      computationDate: '2026-12-20',
      filing: {
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        outputTaxCents: 110000,
        inputTaxCents: 50000,
        estimatedLiabilityCents: 60000,
        previewData: { taxableSalesCents: 1210000 },
      },
    });

    const signedFilled = await buildFilledOfficialIrcPdfBytes({
      templateBytes,
      taxType: 'gst',
      orgName: 'Pacific Traders Ltd',
      tinNumber: '500-123-456',
      computationDate: '2026-12-20',
      filing: {
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        outputTaxCents: 110000,
        inputTaxCents: 50000,
        estimatedLiabilityCents: 60000,
        previewData: { taxableSalesCents: 1210000 },
      },
      eSignatureDataUrl: SAMPLE_PNG_DATA_URL,
      commonSealDataUrl: SAMPLE_PNG_DATA_URL,
    });

    assert.ok(signedFilled.length > unsignedFilled.length);
    const unsignedPdf = await PDFDocument.load(unsignedFilled);
    assert.equal(unsignedPdf.getPageCount(), 2);
  });
});
