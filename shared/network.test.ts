import { describe, expect, it } from 'vitest';
import {
  generateRoomCode,
  isGenericOrEmailDisplayName,
  isValidRoomCode,
  normalizeRoomCode,
  resolvePreferredDisplayName,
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

  it('prioritizes custom display names over Gmail prefixes and placeholders', () => {
    expect(isGenericOrEmailDisplayName('aarav.sharma99', 'aarav.sharma99@gmail.com')).toBe(true);
    expect(isGenericOrEmailDisplayName('Student', 'aarav.sharma99@gmail.com')).toBe(true);
    expect(isGenericOrEmailDisplayName('Aarav', 'aarav.sharma99@gmail.com')).toBe(false);

    // Custom requested name beats auth metadata Gmail prefix
    expect(
      resolvePreferredDisplayName({
        requested: 'Aarav',
        savedProfile: 'aarav.sharma99',
        authMetadata: 'aarav.sharma99',
        email: 'aarav.sharma99@gmail.com',
      })
    ).toBe('Aarav');

    // Saved custom profile name beats Gmail prefix when request is placeholder
    expect(
      resolvePreferredDisplayName({
        requested: 'Student',
        savedProfile: 'CampusLegend',
        authMetadata: 'aarav.sharma99',
        email: 'aarav.sharma99@gmail.com',
      })
    ).toBe('CampusLegend');

    // Falls back gracefully when nothing custom exists
    expect(
      resolvePreferredDisplayName({
        requested: 'aarav.sharma99',
        email: 'aarav.sharma99@gmail.com',
      })
    ).toBe('aarav.sharma99');
  });
});
