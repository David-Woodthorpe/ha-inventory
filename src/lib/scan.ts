/** Reading the app's own QR labels, in the browser. */

const LOCATION_ID = /\/locations\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:[/?#]|$)/i;

/**
 * Pick the location out of a scanned label. Only the ID is used, never the
 * scanned address itself, so an old address still works and a foreign code can
 * never send someone to another site.
 */
export function locationIdFromScan(text: string): string | null {
  return LOCATION_ID.exec(text)?.[1].toLowerCase() ?? null;
}

interface Detector {
  detect(source: HTMLCanvasElement): Promise<Array<{ rawValue: string }>>;
}
type DetectorClass = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};

export type QrReader = (canvas: HTMLCanvasElement) => Promise<string | null>;

async function nativeDetector(): Promise<Detector | null> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!Native) return null;
  try {
    return (await Native.getSupportedFormats()).includes('qr_code')
      ? new Native({ formats: ['qr_code'] })
      : null;
  } catch {
    return null;
  }
}

async function readWithLibrary(canvas: HTMLCanvasElement): Promise<string | null> {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || !canvas.width || !canvas.height) return null;
  const { default: jsQR } = await import('jsqr');
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(data, width, height)?.data || null;
}

/** Use the browser's own reader when it has one; otherwise load the decoder on demand. */
export async function createQrReader(): Promise<QrReader> {
  let detector = await nativeDetector();
  return async (canvas) => {
    if (detector) {
      try {
        return (await detector.detect(canvas))[0]?.rawValue ?? null;
      } catch {
        // Some browsers advertise the reader but cannot run it.
        detector = null;
      }
    }
    return readWithLibrary(canvas);
  };
}

export function drawScaled(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  width: number,
  height: number,
  longest: number
): void {
  const scale = Math.min(1, longest / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas
    .getContext('2d', { willReadFrequently: true })
    ?.drawImage(source, 0, 0, canvas.width, canvas.height);
}

/** Read a label from a photo, trying a few sizes because sharpness varies. */
export async function readQrFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const read = await createQrReader();
    for (const longest of [1000, 1800, 500]) {
      drawScaled(canvas, image, image.naturalWidth, image.naturalHeight, longest);
      const text = (await read(canvas)) ?? (await readWithLibrary(canvas));
      if (text) return text;
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
