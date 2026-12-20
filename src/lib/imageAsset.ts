export const MAX_ORG_IMAGE_DATA_URL_LENGTH = 200000;
const TARGET_ORG_IMAGE_DATA_URL_LENGTH = 160000;

export interface DecodedImageDataUrl {
  mimeType: 'image/png' | 'image/jpeg';
  bytes: Uint8Array;
}

export interface ImageCropBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function isSupportedImageDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_ORG_IMAGE_DATA_URL_LENGTH) return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed);
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return Uint8Array.from(Buffer.from(base64, 'base64'));
}

export function parseImageDataUrlBytes(dataUrl: unknown): DecodedImageDataUrl | null {
  if (typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const match = /^data:image\/(png|jpeg|jpg);base64,([a-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) return null;
  const rawSubtype = match[1].toLowerCase();
  const mimeType: 'image/png' | 'image/jpeg' = rawSubtype === 'png' ? 'image/png' : 'image/jpeg';
  const cleanBase64 = match[2].replace(/\s+/g, '');
  if (!cleanBase64) return null;
  try {
    const bytes = decodeBase64ToBytes(cleanBase64);
    return bytes.length > 0 ? { mimeType, bytes } : null;
  } catch {
    return null;
  }
}

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function findAlphaCropBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  minAlpha = 28,
  padding = 4
): ImageCropBounds {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (rgba[rowOffset + x * 4 + 3] >= minAlpha) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height };
  }

  const x = Math.max(0, minX - padding);
  const y = Math.max(0, minY - padding);
  const right = Math.min(width - 1, maxX + padding);
  const bottom = Math.min(height - 1, maxY + padding);
  return {
    x,
    y,
    width: Math.max(1, right - x + 1),
    height: Math.max(1, bottom - y + 1),
  };
}

/**
 * Strips solid, warm, or shaded paper backgrounds from an uploaded signature or common seal RGBA buffer,
 * un-blends anti-aliased edge fringes to prevent halos, and computes tight crop bounds.
 */
export function removeBackgroundFromImageRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): ImageCropBounds {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return { x: 0, y: 0, width: Math.max(1, width), height: Math.max(1, height) };
  }

  const borderWidth = Math.max(1, Math.min(3, Math.floor(Math.min(width, height) / 8)));
  let perimeterTotal = 0;
  let perimeterTransparent = 0;
  const opaqueBorderSamples: Array<{ r: number; g: number; b: number; lum: number; chroma: number }> = [];

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const isPerimeter =
        y < borderWidth ||
        y >= height - borderWidth ||
        x < borderWidth ||
        x >= width - borderWidth;
      if (!isPerimeter) continue;

      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3];
      perimeterTotal += 1;
      if (a < 28) {
        perimeterTransparent += 1;
      } else {
        const r = rgba[idx];
        const g = rgba[idx + 1];
        const b = rgba[idx + 2];
        opaqueBorderSamples.push({
          r,
          g,
          b,
          lum: luminance(r, g, b),
          chroma: Math.max(r, g, b) - Math.min(r, g, b),
        });
      }
    }
  }

  // Even if outer border has some transparent pixels (e.g. a white paper rectangle surrounded by
  // a thin transparent margin), still inspect interior bright paper pixels before skipping cleanup.
  let totalSamples = 0;
  let opaqueCount = 0;
  let opaqueBrightPaperCount = 0;
  const interiorBrightSamples: Array<{ r: number; g: number; b: number; lum: number; chroma: number }> = [];
  const sampleStep = Math.max(1, Math.floor((width * height) / 16000));

  for (let p = 0; p < width * height; p += sampleStep) {
    totalSamples += 1;
    const idx = p * 4;
    if (rgba[idx + 3] < 28) continue;
    opaqueCount += 1;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const lum = luminance(r, g, b);
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (lum >= 195 && chroma <= 50) {
      opaqueBrightPaperCount += 1;
      if (interiorBrightSamples.length < 2500) {
        interiorBrightSamples.push({ r, g, b, lum, chroma });
      }
    }
  }

  const hasMostlyTransparentBackground =
    perimeterTotal > 0 && perimeterTransparent / perimeterTotal >= 0.15;
  const opaqueBrightPaperRatio = opaqueCount > 0 ? opaqueBrightPaperCount / opaqueCount : 0;
  const canvasBrightPaperCoverage =
    totalSamples > 0 ? opaqueBrightPaperCount / totalSamples : 0;

  if (
    hasMostlyTransparentBackground &&
    !(opaqueBrightPaperRatio >= 0.65 && canvasBrightPaperCoverage >= 0.25 && opaqueBrightPaperCount >= 64)
  ) {
    return findAlphaCropBounds(rgba, width, height, 18, 4);
  }

  const seedSamples =
    opaqueBorderSamples.length >= Math.max(8, perimeterTotal * 0.2)
      ? opaqueBorderSamples
      : interiorBrightSamples;

  if (seedSamples.length === 0) {
    return findAlphaCropBounds(rgba, width, height, 18, 4);
  }

  // Estimate global background color from top ~60% brightest background samples
  const sortedSeed = [...seedSamples].sort((a, b) => a.lum - b.lum);
  const brightSlice = sortedSeed.slice(Math.floor(sortedSeed.length * 0.4));
  const bgSampleSet = brightSlice.length > 0 ? brightSlice : sortedSeed;
  const globalBgR = median(bgSampleSet.map((s) => s.r));
  const globalBgG = median(bgSampleSet.map((s) => s.g));
  const globalBgB = median(bgSampleSet.map((s) => s.b));
  const globalBgLum = luminance(globalBgR, globalBgG, globalBgB);
  const globalBgChroma = Math.max(globalBgR, globalBgG, globalBgB) - Math.min(globalBgR, globalBgG, globalBgB);

  // Dark solid background fallback (e.g. white signature photographed on black surface)
  if (globalBgLum < 80) {
    for (let i = 0; i < width * height; i += 1) {
      const idx = i * 4;
      const dist = Math.hypot(
        rgba[idx] - globalBgR,
        rgba[idx + 1] - globalBgG,
        rgba[idx + 2] - globalBgB
      );
      if (dist <= 26) {
        rgba[idx + 3] = 0;
      } else if (dist < 54) {
        const t = (dist - 26) / (54 - 26);
        rgba[idx + 3] = Math.round(rgba[idx + 3] * (t * t * (3 - 2 * t)));
      }
    }
    return findAlphaCropBounds(rgba, width, height, 24, 4);
  }

  // Adaptive local paper background grid so uneven camera shadows & warm paper strip cleanly
  const cellSize = Math.max(16, Math.min(36, Math.round(Math.min(width, height) / 8)));
  const cols = Math.max(1, Math.min(16, Math.ceil(width / cellSize)));
  const rows = Math.max(1, Math.min(16, Math.ceil(height / cellSize)));
  const cellW = width / cols;
  const cellH = height / rows;

  const gridR = new Float32Array(cols * rows);
  const gridG = new Float32Array(cols * rows);
  const gridB = new Float32Array(cols * rows);
  const gridValid = new Uint8Array(cols * rows);

  const minPaperLum = Math.max(70, globalBgLum - 85);
  const maxPaperChroma = Math.max(65, globalBgChroma + 35);

  for (let row = 0; row < rows; row += 1) {
    const y0 = Math.floor(row * cellH);
    const y1 = Math.min(height, Math.ceil((row + 1) * cellH));
    for (let col = 0; col < cols; col += 1) {
      const x0 = Math.floor(col * cellW);
      const x1 = Math.min(width, Math.ceil((col + 1) * cellW));
      const candidates: Array<{ r: number; g: number; b: number; lum: number }> = [];

      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const idx = (y * width + x) * 4;
          if (rgba[idx + 3] < 20) continue;
          const r = rgba[idx];
          const g = rgba[idx + 1];
          const b = rgba[idx + 2];
          const lum = luminance(r, g, b);
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          if (lum >= minPaperLum && chroma <= maxPaperChroma) {
            candidates.push({ r, g, b, lum });
          }
        }
      }

      const cellIdx = row * cols + col;
      if (candidates.length >= 6) {
        candidates.sort((a, b) => a.lum - b.lum);
        const topSlice = candidates.slice(Math.floor(candidates.length * 0.65));
        gridR[cellIdx] = median(topSlice.map((c) => c.r));
        gridG[cellIdx] = median(topSlice.map((c) => c.g));
        gridB[cellIdx] = median(topSlice.map((c) => c.b));
        gridValid[cellIdx] = 1;
      }
    }
  }

  // Fill cells dominated by solid seal artwork from adjacent paper cells
  for (let pass = 0; pass < Math.max(cols, rows); pass += 1) {
    let filledAny = false;
    const nextR = new Float32Array(gridR);
    const nextG = new Float32Array(gridG);
    const nextB = new Float32Array(gridB);
    const nextValid = new Uint8Array(gridValid);

    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const cellIdx = row * cols + col;
        if (gridValid[cellIdx]) continue;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nr = row + dy;
            const nc = col + dx;
            if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
            const nIdx = nr * cols + nc;
            if (!gridValid[nIdx]) continue;
            sumR += gridR[nIdx];
            sumG += gridG[nIdx];
            sumB += gridB[nIdx];
            count += 1;
          }
        }
        if (count > 0) {
          nextR[cellIdx] = sumR / count;
          nextG[cellIdx] = sumG / count;
          nextB[cellIdx] = sumB / count;
          nextValid[cellIdx] = 1;
          filledAny = true;
        }
      }
    }

    gridR.set(nextR);
    gridG.set(nextG);
    gridB.set(nextB);
    gridValid.set(nextValid);
    if (!filledAny) break;
  }

  for (let i = 0; i < cols * rows; i += 1) {
    if (!gridValid[i]) {
      gridR[i] = globalBgR;
      gridG[i] = globalBgG;
      gridB[i] = globalBgB;
    }
  }

  // Strip paper background using bilinearly interpolated local paper + ink contrast
  const lowSignal = 26;
  const highSignal = 62;

  for (let y = 0; y < height; y += 1) {
    const gy = cols === 1 && rows === 1 ? 0 : Math.min(rows - 1, Math.max(0, (y + 0.5) / cellH - 0.5));
    const r0 = Math.floor(gy);
    const r1 = Math.min(rows - 1, r0 + 1);
    const wy = gy - r0;

    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const origA = rgba[idx + 3];
      if (origA === 0) continue;

      const gx = cols === 1 && rows === 1 ? 0 : Math.min(cols - 1, Math.max(0, (x + 0.5) / cellW - 0.5));
      const c0 = Math.floor(gx);
      const c1 = Math.min(cols - 1, c0 + 1);
      const wx = gx - c0;

      const i00 = r0 * cols + c0;
      const i10 = r0 * cols + c1;
      const i01 = r1 * cols + c0;
      const i11 = r1 * cols + c1;

      const w00 = (1 - wx) * (1 - wy);
      const w10 = wx * (1 - wy);
      const w01 = (1 - wx) * wy;
      const w11 = wx * wy;

      const bgR = gridR[i00] * w00 + gridR[i10] * w10 + gridR[i01] * w01 + gridR[i11] * w11;
      const bgG = gridG[i00] * w00 + gridG[i10] * w10 + gridG[i01] * w01 + gridG[i11] * w11;
      const bgB = gridB[i00] * w00 + gridB[i10] * w10 + gridB[i01] * w01 + gridB[i11] * w11;

      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];

      const lum = luminance(r, g, b);
      const bgLum = luminance(bgR, bgG, bgB);
      const lumDiff = Math.max(0, bgLum - lum);
      const colorDist = Math.hypot(r - bgR, g - bgG, b - bgB);
      const inkSignal = Math.max(lumDiff * 1.15, colorDist * 0.85);

      if (inkSignal <= lowSignal) {
        rgba[idx + 3] = 0;
        continue;
      }

      if (inkSignal < highSignal) {
        const t = (inkSignal - lowSignal) / (highSignal - lowSignal);
        const alphaFactor = t * t * (3 - 2 * t);
        const newAlpha = Math.round(origA * alphaFactor);
        if (newAlpha < 10) {
          rgba[idx + 3] = 0;
          continue;
        }
        const unblendA = Math.max(0.24, alphaFactor);
        rgba[idx] = Math.max(0, Math.min(255, Math.round((r - bgR * (1 - unblendA)) / unblendA)));
        rgba[idx + 1] = Math.max(0, Math.min(255, Math.round((g - bgG * (1 - unblendA)) / unblendA)));
        rgba[idx + 2] = Math.max(0, Math.min(255, Math.round((b - bgB * (1 - unblendA)) / unblendA)));
        rgba[idx + 3] = newAlpha;
      }
    }
  }

  return findAlphaCropBounds(rgba, width, height, 28, 4);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read the selected image file.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the uploaded file.'));
    reader.readAsDataURL(file);
  });
}

async function stripBackgroundViaBrowserCanvas(
  rawDataUrl: string,
  kind: 'signature' | 'seal'
): Promise<string> {
  if (typeof document === 'undefined') return rawDataUrl;

  const img = await loadImageElement(rawDataUrl);
  const naturalWidth = Math.max(1, img.naturalWidth || img.width || 320);
  const naturalHeight = Math.max(1, img.naturalHeight || img.height || 160);

  const workMaxW = kind === 'signature' ? 960 : 720;
  const workMaxH = kind === 'signature' ? 540 : 720;
  const workScale = Math.min(1, workMaxW / naturalWidth, workMaxH / naturalHeight);
  const workW = Math.max(1, Math.round(naturalWidth * workScale));
  const workH = Math.max(1, Math.round(naturalHeight * workScale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const workCtx = workCanvas.getContext('2d');
  if (!workCtx) {
    throw new Error('Browser canvas is unavailable for image processing.');
  }

  workCtx.clearRect(0, 0, workW, workH);
  workCtx.drawImage(img, 0, 0, workW, workH);

  const imageData = workCtx.getImageData(0, 0, workW, workH);
  const crop = removeBackgroundFromImageRgba(imageData.data, workW, workH);
  workCtx.putImageData(imageData, 0, 0);

  const finalMaxW = kind === 'signature' ? 720 : 420;
  const finalMaxH = kind === 'signature' ? 320 : 420;
  const finalScale = Math.min(1, finalMaxW / crop.width, finalMaxH / crop.height);
  const targetW = Math.max(1, Math.round(crop.width * finalScale));
  const targetH = Math.max(1, Math.round(crop.height * finalScale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('Browser canvas is unavailable for image export.');
  }

  outCtx.clearRect(0, 0, targetW, targetH);
  outCtx.drawImage(
    workCanvas,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    targetW,
    targetH
  );

  for (const factor of [1, 0.82, 0.68, 0.54, 0.42]) {
    const candidateW = Math.max(1, Math.round(targetW * factor));
    const candidateH = Math.max(1, Math.round(targetH * factor));
    let candidateCanvas = outCanvas;
    if (factor < 1) {
      candidateCanvas = document.createElement('canvas');
      candidateCanvas.width = candidateW;
      candidateCanvas.height = candidateH;
      const cCtx = candidateCanvas.getContext('2d');
      if (!cCtx) continue;
      cCtx.clearRect(0, 0, candidateW, candidateH);
      cCtx.drawImage(outCanvas, 0, 0, candidateW, candidateH);
    }

    const pngDataUrl = candidateCanvas.toDataURL('image/png');
    if (pngDataUrl.length <= TARGET_ORG_IMAGE_DATA_URL_LENGTH) {
      return pngDataUrl;
    }
    if (factor === 0.42 && pngDataUrl.length <= MAX_ORG_IMAGE_DATA_URL_LENGTH) {
      return pngDataUrl;
    }
  }

  throw new Error('The image is too detailed to store. Please upload a cleaner or cropped image.');
}

/**
 * Ensures any signature or common seal Data URL (including previously saved opaque assets)
 * has its solid/paper background stripped and is tightly cropped before rendering or stamping.
 */
export async function ensureTransparentSignOrSealDataUrl(
  dataUrl: string,
  kind: 'signature' | 'seal'
): Promise<string> {
  const trimmed = String(dataUrl || '').trim();
  if (!trimmed || typeof document === 'undefined') return trimmed;
  try {
    return await stripBackgroundViaBrowserCanvas(trimmed, kind);
  } catch {
    return trimmed;
  }
}

export async function processUploadedSignatureOrSealFile(
  file: File,
  kind: 'signature' | 'seal'
): Promise<string> {
  const mime = String(file.type || '').toLowerCase();
  const isImageByExt = /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name || '');
  if (!mime.startsWith('image/') && !isImageByExt) {
    throw new Error('Please upload an image file (PNG, JPEG, WebP, or SVG).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  return stripBackgroundViaBrowserCanvas(rawDataUrl, kind);
}
