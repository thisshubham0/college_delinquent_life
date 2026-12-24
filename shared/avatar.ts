export type HairStyleId = 'short' | 'parted' | 'bob' | 'ponytail' | 'cap';

export type OutfitId = 'terracotta' | 'sage' | 'indigo' | 'marigold' | 'charcoal';

export interface AvatarAlignment {
  offsetX: number; // -0.4 .. 0.4
  offsetY: number; // -0.4 .. 0.4
  zoom: number; // 0.7 .. 1.8
}

export interface AvatarConfig {
  skinTone: string;
  hairStyle: HairStyleId;
  hairColor: string;
  outfitId: OutfitId;
  alignment: AvatarAlignment;
  storagePath: string | null; // Private Supabase Storage path (<user_id>/face.png)
  signedFaceUrl?: string | null; // Short-lived server-minted URL (never persisted to DB)
  consentAt: string | null;
  isPreset: boolean;
}

export const SKIN_TONES = ['#f0c9a8', '#e0b08a', '#d8a37c', '#bc825c', '#986342', '#6f452d'] as const;

export const HAIR_COLORS = ['#1d1714', '#2e221b', '#4d3626', '#7b5333', '#9d7649', '#3b3d42'] as const;

export const HAIR_STYLES: ReadonlyArray<{ id: HairStyleId; label: string }> = [
  { id: 'short', label: 'Short' },
  { id: 'parted', label: 'Parted' },
  { id: 'bob', label: 'Bob' },
  { id: 'ponytail', label: 'Ponytail' },
  { id: 'cap', label: 'Cap' },
];

export const OUTFIT_PRESETS: ReadonlyArray<{ id: OutfitId; label: string; shirtHex: number; bagHex: number }> = [
  { id: 'terracotta', label: 'Terracotta', shirtHex: 0xc85a32, bagHex: 0x3b6e5c },
  { id: 'sage', label: 'Campus Sage', shirtHex: 0x2d7a64, bagHex: 0x6b5b47 },
  { id: 'indigo', label: 'Indigo', shirtHex: 0x35699e, bagHex: 0xc85a32 },
  { id: 'marigold', label: 'Marigold', shirtHex: 0xcf8c26, bagHex: 0x2f3c4f },
  { id: 'charcoal', label: 'Charcoal', shirtHex: 0x3d444d, bagHex: 0x3b6e5c },
];

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  skinTone: '#d8a37c',
  hairStyle: 'short',
  hairColor: '#231b17',
  outfitId: 'terracotta',
  alignment: { offsetX: 0, offsetY: 0, zoom: 1 },
  storagePath: null,
  signedFaceUrl: null,
  consentAt: null,
  isPreset: true,
};

export function hexStringToInt(hex: string, fallback = 0xd8a37c): number {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return parseInt(clean, 16);
}

export function getOutfitColors(outfitId: OutfitId): { shirtHex: number; bagHex: number } {
  const found = OUTFIT_PRESETS.find((o) => o.id === outfitId);
  return found ?? OUTFIT_PRESETS[0];
}

function clampVal(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function sanitizeAvatarConfig(raw: Partial<AvatarConfig> | null | undefined): AvatarConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AVATAR_CONFIG, alignment: { ...DEFAULT_AVATAR_CONFIG.alignment } };
  }
  const skinTone =
    typeof raw.skinTone === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.skinTone)
      ? raw.skinTone
      : DEFAULT_AVATAR_CONFIG.skinTone;
  const hairColor =
    typeof raw.hairColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.hairColor)
      ? raw.hairColor
      : DEFAULT_AVATAR_CONFIG.hairColor;
  const hairStyle: HairStyleId = HAIR_STYLES.some((h) => h.id === raw.hairStyle)
    ? (raw.hairStyle as HairStyleId)
    : DEFAULT_AVATAR_CONFIG.hairStyle;
  const outfitId: OutfitId = OUTFIT_PRESETS.some((o) => o.id === raw.outfitId)
    ? (raw.outfitId as OutfitId)
    : DEFAULT_AVATAR_CONFIG.outfitId;

  const align = raw.alignment ?? DEFAULT_AVATAR_CONFIG.alignment;
  const offsetX = Number.isFinite(align.offsetX) ? clampVal(align.offsetX, -0.4, 0.4) : 0;
  const offsetY = Number.isFinite(align.offsetY) ? clampVal(align.offsetY, -0.4, 0.4) : 0;
  const zoom = Number.isFinite(align.zoom) ? clampVal(align.zoom, 0.7, 1.8) : 1;

  // Accept only safe bucket paths (<folder>/<file>) — never raw external URLs
  const storagePath =
    typeof raw.storagePath === 'string' && /^[a-zA-Z0-9_-]{1,80}\/[a-zA-Z0-9._-]{1,64}$/.test(raw.storagePath)
      ? raw.storagePath
      : null;

  const consentAt = typeof raw.consentAt === 'string' && raw.consentAt.length > 0 ? raw.consentAt : null;

  return {
    skinTone,
    hairStyle,
    hairColor,
    outfitId,
    alignment: { offsetX, offsetY, zoom },
    storagePath,
    signedFaceUrl: null,
    consentAt,
    isPreset: Boolean(raw.isPreset) || !storagePath,
  };
}
