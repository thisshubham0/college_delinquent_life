import { describe, expect, it } from 'vitest';
import {
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  sanitizeDisplayName,
} from './index.js';

describe('room codes', () => {
  it('generates 6-character unambiguous alphanumeric codes', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(6);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[0O1I]/);
    }
  });

  it('normalizes and validates user-entered codes', () => {
    expect(normalizeRoomCode(' ab-3k9z ')).toBe('AB3K9Z');
    expect(isValidRoomCode('ab-3k9z')).toBe(true);
    expect(isValidRoomCode('AB3')).toBe(false);
  });

  it('sanitizes player display names', () => {
    expect(sanitizeDisplayName('  Aarav   Rao  ')).toBe('Aarav Rao');
    expect(sanitizeDisplayName('   ')).toBe('Student');
    expect(sanitizeDisplayName('X'.repeat(35))).toHaveLength(20);
  });
});
