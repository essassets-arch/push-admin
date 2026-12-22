/**
 * Optimizes promotional notification banner images right in the browser before upload so
 * every uploaded banner is strictly under Android Firebase Messaging's hard 1 MB (1,048,576-byte)
 * download ceiling and uses universally supported baseline JPEG (works on Android API 21–37 + iOS).
 */
export interface OptimizedNotificationImage {
  file: File;
  originalBytes: number;
  optimizedBytes: number;
  width: number;
  height: number;
  wasOptimized: boolean;
}

const MAX_INPUT_BYTES = 15 * 1024 * 1024; // Accept up to 15 MB source files from designers/phones
const TARGET_MAX_WIDTH = 1024;
const TARGET_MAX_HEIGHT = 512;
const TARGET_MAX_BYTES = 450 * 1024; // 450 KB target (less than half of Android's 1 MB ceiling)
const HARD_SERVER_BYTES = 950 * 1024; // 950 KB hard server ceiling

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode image. Please choose a valid JPG, PNG, or WebP file.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Browser image compression failed.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality,
    );
  });
}

export async function optimizeNotificationImageForMobile(
  inputFile: File,
): Promise<OptimizedNotificationImage> {
  if (!inputFile) {
    throw new Error('Please select an image file.');
  }
  if (inputFile.size > MAX_INPUT_BYTES) {
    throw new Error('Source image is larger than 15 MB. Please choose a smaller file.');
  }

  const lower = inputFile.name.toLowerCase();
  const isSvg = inputFile.type === 'image/svg+xml' || lower.endsWith('.svg');
  if (isSvg) {
    throw new Error('SVG files are not supported for mobile push banners. Please use JPG, PNG, or WebP.');
  }

  const looksLikeImage =
    inputFile.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|bmp|gif)$/i.test(lower);
  if (!looksLikeImage) {
    throw new Error('Unsupported file format. Please choose a JPG, PNG, or WebP image.');
  }

  // Decode in browser and resize/compress to crisp mobile-safe JPEG <= 450 KB
  const img = await loadImageElement(inputFile);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('Selected image has invalid dimensions.');
  }

  // Keep original untouched ONLY if it is already a small standard JPEG/PNG well within Android's safe bounds
  const isAlreadyMobileSafeFormat =
    inputFile.type === 'image/jpeg' || inputFile.type === 'image/png';
  if (
    isAlreadyMobileSafeFormat &&
    inputFile.size <= TARGET_MAX_BYTES &&
    srcW <= TARGET_MAX_WIDTH &&
    srcH <= TARGET_MAX_HEIGHT
  ) {
    return {
      file: inputFile,
      originalBytes: inputFile.size,
      optimizedBytes: inputFile.size,
      width: srcW,
      height: srcH,
      wasOptimized: false,
    };
  }

  const scale = Math.min(1, TARGET_MAX_WIDTH / srcW, TARGET_MAX_HEIGHT / srcH);
  let outW = Math.max(1, Math.round(srcW * scale));
  let outH = Math.max(1, Math.round(srcH * scale));

  const renderAt = async (w: number, h: number, quality: number): Promise<Blob> => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas rendering unavailable in this browser.');
    }
    // White backdrop prevents transparent PNGs from turning black in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return canvasToBlob(canvas, 'image/jpeg', quality);
  };

  let blob = await renderAt(outW, outH, 0.86);
  const qualitySteps = [0.78, 0.7, 0.6, 0.5];
  for (const q of qualitySteps) {
    if (blob.size <= TARGET_MAX_BYTES) break;
    blob = await renderAt(outW, outH, q);
  }

  // Extra safety fallback for ultra-noisy images: step dimensions down slightly if still > 900 KB
  if (blob.size > HARD_SERVER_BYTES) {
    outW = Math.max(1, Math.round(outW * 0.75));
    outH = Math.max(1, Math.round(outH * 0.75));
    blob = await renderAt(outW, outH, 0.72);
  }

  if (blob.size > HARD_SERVER_BYTES) {
    throw new Error('Image could not be compressed under 950 KB. Please choose a smaller banner.');
  }

  const baseName = inputFile.name.replace(/\.[^.]+$/, '') || 'banner';
  const optimizedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });

  return {
    file: optimizedFile,
    originalBytes: inputFile.size,
    optimizedBytes: optimizedFile.size,
    width: outW,
    height: outH,
    wasOptimized: true,
  };
}
