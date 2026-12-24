import type { AvatarAlignment } from '@campus-life/shared';

export interface FaceCropBounds {
  cx: number; // Normalized 0..1
  cy: number;
  size: number; // Square crop side relative to max(w, h)
  detectedByMediaPipe: boolean;
}

let landmarkerPromise: Promise<unknown | null> | null = null;

async function getLandmarker(): Promise<{
  detect: (img: HTMLImageElement) => { faceLandmarks?: Array<Array<{ x: number; y: number }>> };
} | null> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      try {
        const visionMod = await import('@mediapipe/tasks-vision');
        const vision = await visionMod.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm'
        );
        const detector = await visionMod.FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
          numFaces: 1,
        });
        return detector;
      } catch (err) {
        console.warn('[Avatar] MediaPipe Face Landmarker unavailable (offline/blocked); using manual crop fallback:', err);
        return null;
      }
    })();
  }
  return (await landmarkerPromise) as {
    detect: (img: HTMLImageElement) => { faceLandmarks?: Array<Array<{ x: number; y: number }>> };
  } | null;
}

/**
 * Runs MediaPipe Face Landmarker STRICTLY in the browser on an uploaded front-facing photo.
 * The original photo NEVER leaves the user's device.
 */
export async function detectFaceBoundsInBrowser(img: HTMLImageElement): Promise<FaceCropBounds> {
  try {
    const landmarker = await getLandmarker();
    if (landmarker) {
      const result = landmarker.detect(img);
      const pts = result.faceLandmarks?.[0];
      if (pts && pts.length > 0) {
        let minX = 1;
        let maxX = 0;
        let minY = 1;
        let maxY = 0;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const spanW = (maxX - minX) * img.naturalWidth;
        const spanH = (maxY - minY) * img.naturalHeight;
        // Slight padding so face fits cleanly onto the low-poly head front plate
        const padSide = Math.max(spanW, spanH) * 1.18;
        const size = padSide / Math.max(img.naturalWidth, img.naturalHeight);
        return { cx, cy, size: Math.max(0.2, Math.min(1, size)), detectedByMediaPipe: true };
      }
    }
  } catch (err) {
    console.warn('[Avatar] Face landmark detection fallback:', err);
  }

  // Fallback centered square crop (adjustable with alignment sliders)
  const minDim = Math.min(img.naturalWidth, img.naturalHeight);
  return {
    cx: 0.5,
    cy: 0.45,
    size: (minDim * 0.72) / Math.max(img.naturalWidth, img.naturalHeight),
    detectedByMediaPipe: false,
  };
}

/**
 * Renders ONLY the cropped/aligned 256x256 face texture onto an offscreen canvas.
 * Applies soft rounded edge feathering blending into the chosen skin tone.
 */
export function renderCroppedFaceTexture(
  img: HTMLImageElement,
  bounds: FaceCropBounds,
  alignment: AvatarAlignment,
  skinToneHex: string,
  size = 256
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = skinToneHex;
  ctx.fillRect(0, 0, size, size);

  const maxDim = Math.max(img.naturalWidth, img.naturalHeight);
  const sidePx = (bounds.size * maxDim) / Math.max(0.4, alignment.zoom);
  const centerX = (bounds.cx + alignment.offsetX) * img.naturalWidth;
  const centerY = (bounds.cy + alignment.offsetY) * img.naturalHeight;

  ctx.save();
  // Soft rounded mask so texture edges melt naturally into the head block
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.5, size * 0.44, size * 0.48, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(
    img,
    centerX - sidePx * 0.5,
    centerY - sidePx * 0.5,
    sidePx,
    sidePx,
    0,
    0,
    size,
    size
  );
  ctx.restore();

  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not export cropped face texture.'));
      },
      'image/webp',
      0.86
    );
  });
}
