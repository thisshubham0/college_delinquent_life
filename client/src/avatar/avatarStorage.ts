import { getSupabaseClient } from '../net/supabaseAuth.js';
import { canvasToBlob } from './faceLandmarker.js';

/**
 * Uploads ONLY the final cropped 256x256 face texture (never the original photo)
 * to the user's private folder in Supabase Storage (`avatars/<userId>/face.webp`).
 * Returns null if running in OFFLINE=true guest mode.
 */
export async function uploadCroppedFaceTexture(
  userId: string,
  croppedCanvas: HTMLCanvasElement
): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client || !userId) return null;

  const blob = await canvasToBlob(croppedCanvas);
  const path = `${userId}/face.webp`;
  const { error } = await client.storage.from('avatars').upload(path, blob, {
    contentType: 'image/webp',
    upsert: true,
    cacheControl: '300',
  });
  if (error) {
    throw new Error(`Could not upload face texture: ${error.message}`);
  }
  return path;
}
