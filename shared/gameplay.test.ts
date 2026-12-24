import { describe, expect, it } from 'vitest';
import {
  PROXIMITY_CHAT_RADIUS_METERS,
  SHOP_ITEMS,
  SHOPS,
  SHOWROOM_CARS,
  formatGameClock,
  getActiveTimetableSlot,
} from './index.js';

describe('gameplay catalog & clock', () => {
  it('formats 24-hour floats as 12-hour clock strings', () => {
    expect(formatGameClock(8.75)).toBe('8:45 AM');
    expect(formatGameClock(12)).toBe('12:00 PM');
    expect(formatGameClock(0.25)).toBe('12:15 AM');
    expect(formatGameClock(17.5)).toBe('5:30 PM');
  });

  it('resolves active class timetable slots including overnight wrap', () => {
    expect(getActiveTimetableSlot(9.5).id).toBe('web_dev');
    expect(getActiveTimetableSlot(11.5).id).toBe('java_oop');
    expect(getActiveTimetableSlot(13.5).id).toBe('lunch');
    expect(getActiveTimetableSlot(23).id).toBe('night');
    expect(getActiveTimetableSlot(2).id).toBe('night');
  });

  it('ensures every shop item exists and uses positive prices', () => {
    expect(PROXIMITY_CHAT_RADIUS_METERS).toBe(35);
    expect(SHOWROOM_CARS.length).toBe(3);
    for (const shop of Object.values(SHOPS)) {
      expect(shop.itemIds.length).toBeGreaterThan(0);
      for (const itemId of shop.itemIds) {
        expect(SHOP_ITEMS[itemId]).toBeDefined();
        expect(SHOP_ITEMS[itemId].price).toBeGreaterThan(0);
      }
    }
  });
});
