/**
 * Shared Phase 5 gameplay catalog: fictional Bengaluru shops, food items,
 * showroom display cars (no driving in v1), class timetable, and proximity chat constants.
 */

export const PROXIMITY_CHAT_RADIUS_METERS = 35;
export const DAY_LENGTH_SECONDS = 720; // 12 real min = 24 in-game hours
export const STARTING_GAME_HOUR = 8.75; // 08:45 AM (morning right before Web Dev)

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  price: number; // In-game ₹ only
  hungerGain: number;
  energyGain: number;
  xpGain: number;
  category: 'food' | 'drink' | 'stationery';
}

export interface ShopDef {
  id: 'canteen' | 'food-street' | 'campus-store';
  name: string;
  tagline: string;
  locationId: 'college' | 'food-street' | 'hostel';
  itemIds: string[];
}

export const SHOP_ITEMS: Record<string, ShopItem> = {
  filter_kaapi: {
    id: 'filter_kaapi',
    name: 'Filter Kaapi',
    description: 'Classic frothy Bengaluru brass-tumbler coffee.',
    price: 25,
    hungerGain: 8,
    energyGain: 28,
    xpGain: 2,
    category: 'drink',
  },
  chai_samosa: {
    id: 'chai_samosa',
    name: 'Masala Chai & Samosa',
    description: 'Evening hostel favorite served piping hot.',
    price: 35,
    hungerGain: 26,
    energyGain: 16,
    xpGain: 2,
    category: 'food',
  },
  idli_vada: {
    id: 'idli_vada',
    name: 'Idli Vada Sambar',
    description: 'Soft steamed idlis with crisp uddin vada.',
    price: 45,
    hungerGain: 38,
    energyGain: 12,
    xpGain: 2,
    category: 'food',
  },
  masala_dosa: {
    id: 'masala_dosa',
    name: 'Ghee Roast Masala Dosa',
    description: 'Golden crispy dosa with red chutney & palya.',
    price: 65,
    hungerGain: 52,
    energyGain: 18,
    xpGain: 3,
    category: 'food',
  },
  veg_roll: {
    id: 'veg_roll',
    name: 'Paneer Tikka Roll',
    description: 'Quick grab-and-go wrap between classes.',
    price: 80,
    hungerGain: 48,
    energyGain: 14,
    xpGain: 3,
    category: 'food',
  },
  biryani_bowl: {
    id: 'biryani_bowl',
    name: 'Campus Veg Biryani Bowl',
    description: 'Aromatic spice bowl with chilled raita.',
    price: 110,
    hungerGain: 68,
    energyGain: 24,
    xpGain: 4,
    category: 'food',
  },
  lime_soda: {
    id: 'lime_soda',
    name: 'Fresh Lime Soda',
    description: 'Sweet-and-salt cooler for warm Mysore Road afternoons.',
    price: 30,
    hungerGain: 6,
    energyGain: 20,
    xpGain: 1,
    category: 'drink',
  },
  lab_notebook: {
    id: 'lab_notebook',
    name: 'CS Lab Notebook',
    description: 'Useful for jotting HTML, CSS, JS, and Java notes.',
    price: 55,
    hungerGain: 0,
    energyGain: 0,
    xpGain: 15,
    category: 'stationery',
  },
};

export const SHOPS: Record<ShopDef['id'], ShopDef> = {
  canteen: {
    id: 'canteen',
    name: 'Global Bite Canteen',
    tagline: 'Hot South Indian plates right on S-VYASA campus.',
    locationId: 'college',
    itemIds: ['filter_kaapi', 'idli_vada', 'masala_dosa', 'biryani_bowl', 'lime_soda'],
  },
  'food-street': {
    id: 'food-street',
    name: 'RR Nagar Chai Adda',
    tagline: 'Evening bites, filter kaapi & quick rolls near Food Street.',
    locationId: 'food-street',
    itemIds: ['filter_kaapi', 'chai_samosa', 'veg_roll', 'masala_dosa', 'lime_soda'],
  },
  'campus-store': {
    id: 'campus-store',
    name: 'Sunrise Hostel Kiosk',
    tagline: 'Quick snacks, coffee & lab essentials beside Hostel Block.',
    locationId: 'hostel',
    itemIds: ['filter_kaapi', 'chai_samosa', 'lime_soda', 'lab_notebook'],
  },
};

export interface ShowroomCar {
  id: string;
  name: string;
  brand: string;
  category: string;
  priceLabel: string;
  rangeOrMileage: string;
  topSpeed: string;
  color: number;
  accent: number;
  note: string;
}

export const SHOWROOM_CARS: ShowroomCar[] = [
  {
    id: 'vayu_aero_ev',
    name: 'Aero EV GT',
    brand: 'Vayu Motors',
    category: 'Electric Sedan',
    priceLabel: '₹18.5 Lakh (ex-showroom)',
    rangeOrMileage: '510 km range',
    topSpeed: '195 km/h',
    color: 0x2c7a7b,
    accent: 0x9decf9,
    note: 'Quiet zero-emission commuter ideal for Mysore Road tech corridor.',
  },
  {
    id: 'deccan_coupe',
    name: 'Deccan Sprint R',
    brand: 'Deccan Auto',
    category: 'Sport Coupe',
    priceLabel: '₹24.9 Lakh (ex-showroom)',
    rangeOrMileage: '14.8 km/l',
    topSpeed: '232 km/h',
    color: 0xc84b31,
    accent: 0xf4e3cf,
    note: 'Low-slung weekend cruiser featured on the showroom centerpiece.',
  },
  {
    id: 'nandi_suv',
    name: 'Nandi Trail AWD',
    brand: 'Nandi Drive',
    category: 'Compact SUV',
    priceLabel: '₹15.2 Lakh (ex-showroom)',
    rangeOrMileage: '17.2 km/l',
    topSpeed: '178 km/h',
    color: 0xd9a036,
    accent: 0x2f3c4f,
    note: 'Spacious enough for a weekend trip to Nandi Hills with hostel friends.',
  },
];

export interface TimetableSlot {
  id: string;
  startHour: number;
  endHour: number;
  title: string;
  location: string;
  faculty?: string;
}

export const CLASS_TIMETABLE: TimetableSlot[] = [
  { id: 'morning_prep', startHour: 6, endHour: 9, title: 'Morning Routine & Breakfast', location: 'Hostel / Canteen' },
  {
    id: 'web_dev',
    startHour: 9,
    endHour: 11,
    title: 'Web Development (HTML, CSS, JS)',
    location: 'S-VYASA Academic Block',
    faculty: 'Deepak Gowda Sir',
  },
  {
    id: 'java_oop',
    startHour: 11,
    endHour: 13,
    title: 'Java Programming & OOP',
    location: 'S-VYASA Academic Block',
    faculty: 'Ankur Raj Sir',
  },
  { id: 'lunch', startHour: 13, endHour: 14.5, title: 'Lunch Break', location: 'Global Bite Canteen / Food Street' },
  { id: 'coding_lab', startHour: 14.5, endHour: 16.5, title: 'CS Practical Lab', location: 'S-VYASA Campus' },
  { id: 'evening', startHour: 16.5, endHour: 21, title: 'Free Time · Food Street & Showrooms', location: 'Mysore Road' },
  { id: 'night', startHour: 21, endHour: 6, title: 'Curfew · Hostel Rest Hours', location: 'Student Hostel' },
];

export function formatGameClock(hourFloat: number): string {
  const normalized = ((hourFloat % 24) + 24) % 24;
  const h24 = Math.floor(normalized);
  const mins = Math.floor((normalized - h24) * 60);
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export function getActiveTimetableSlot(hourFloat: number): TimetableSlot {
  const h = ((hourFloat % 24) + 24) % 24;
  for (const slot of CLASS_TIMETABLE) {
    if (slot.startHour < slot.endHour) {
      if (h >= slot.startHour && h < slot.endHour) return slot;
    } else {
      // Overnight wrap (21 -> 6)
      if (h >= slot.startHour || h < slot.endHour) return slot;
    }
  }
  return CLASS_TIMETABLE[0];
}
