import { describe, expect, it } from 'vitest';
import { DEFAULT_AVATAR_CONFIG, hexStringToInt, sanitizeAvatarConfig } from './index.js';

describe('avatar config sanitization', () => {
  it('returns default preset for empty or invalid input', () => {
    const clean = sanitizeAvatarConfig(null);
    expect(clean.hairStyle).toBe(DEFAULT_AVATAR_CONFIG.hairStyle);
    expect(clean.isPreset).toBe(true);
    expect(clean.storagePath).toBeNull();
  });

  it('clamps alignment values and strips unsafe storage paths', () => {
    const bad = sanitizeAvatarConfig({
      skinTone: 'not-a-color',
      hairStyle: 'parted',
      outfitId: 'sage',
      alignment: { offsetX: 99, offsetY: -99, zoom: 10 },
      storagePath: 'https://evil.example/photo.png',
    });
    expect(bad.skinTone).toBe(DEFAULT_AVATAR_CONFIG.skinTone);
    expect(bad.hairStyle).toBe('parted');
    expect(bad.outfitId).toBe('sage');
    expect(bad.alignment).toEqual({ offsetX: 0.4, offsetY: -0.4, zoom: 1.8 });
    expect(bad.storagePath).toBeNull();
    expect(bad.isPreset).toBe(true);
  });

  it('accepts valid private bucket path and converts hex color', () => {
    const ok = sanitizeAvatarConfig({
      storagePath: 'user_123/face.webp',
      consentAt: '2026-12-24T12:00:00Z',
      isPreset: false,
    });
    expect(ok.storagePath).toBe('user_123/face.webp');
    expect(ok.isPreset).toBe(false);
    expect(hexStringToInt('#c85a32')).toBe(0xc85a32);
  });
});
