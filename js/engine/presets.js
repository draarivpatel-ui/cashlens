/**
 * CashLens Deterministic Presets
 * Four realistic 6-month transaction datasets for instant demo.
 * All values are deterministic (seeded), no randomness at runtime.
 */

/**
 * Seeded pseudo-random number generator (mulberry32).
 * @param {number} seed
 * @returns {() => number} Function returning floats in [0, 1)
 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate a date string for a given month offset from a base date.
 * @param {Date} base
 * @param {number} monthOffset
 * @param {number} day
 * @returns {string} YYYY-MM-DD
 */
function dateStr(base, monthOffset, day) {
  const d = new Date(base.getFullYear(), base.getMonth() + monthOffset, day);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/**
 * Base date for all presets: 2025-01-01
 */
const BASE_DATE = new Date(2025, 0, 1);

/**
 * Preset 1: High-School Saver
 * Part-time job income, minimal expenses, one streaming subscription.
 */
export function generateHighSchoolSaver() {
  const transactions = [];
  const rng = seededRandom(42101);

  for (let m = 0; m < 6; m++) {
    // Bi-weekly part-time income
    transactions.push({ date: dateStr(BASE_DATE, m, 5), description: 'Part-Time Payroll - Local Store', amount: 320.00, category: 'Income', type: 'credit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 20), description: 'Part-Time Payroll - Local Store', amount: 320.00, category: 'Income', type: 'credit' });

    // Streaming subscription (starts at $4.99, hikes to $5.99 in month 4)
    const streamPrice = m < 3 ? 4.99 : 5.99;
    transactions.push({ date: dateStr(BASE_DATE, m, 8), description: 'StreamTube Monthly', amount: -streamPrice, category: 'Subscription', type: 'debit' });

    // Gaming subscription
    transactions.push({ date: dateStr(BASE_DATE, m, 12), description: 'GamePass Ultimate', amount: -9.99, category: 'Subscription', type: 'debit' });

    // Snacks and hobbies
    const snackCount = 3 + Math.floor(rng() * 3);
    for (let s = 0; s < snackCount; s++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(3 + rng() * 8);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'Corner Store Snacks', amount: Math.round(amt * 100) / 100, category: 'Dining', type: 'debit' });
    }

    // Occasional gift card / game purchase
    if (rng() > 0.5) {
      transactions.push({ date: dateStr(BASE_DATE, m, 15), description: 'Game Store Gift Card', amount: -25.00, category: 'Entertainment', type: 'debit' });
    }

    // Mobile game in-app purchase (duplicate charge scenario in month 3)
    transactions.push({ date: dateStr(BASE_DATE, m, 18), description: 'MobileGame Gems Pack', amount: -4.99, category: 'Entertainment', type: 'debit' });
    if (m === 2) {
      // Duplicate charge!
      transactions.push({ date: dateStr(BASE_DATE, m, 18), description: 'MobileGame Gems Pack', amount: -4.99, category: 'Entertainment', type: 'debit' });
    }
  }

  return finalizeTransactions(transactions);
}

/**
 * Preset 2: College Student Budget
 * Financial aid disbursement, rent, food, multiple subscriptions with creep.
 */
export function generateCollegeStudent() {
  const transactions = [];
  const rng = seededRandom(42102);

  for (let m = 0; m < 6; m++) {
    // Monthly income from campus job
    transactions.push({ date: dateStr(BASE_DATE, m, 1), description: 'Campus Library Payroll', amount: 850.00, category: 'Income', type: 'credit' });

    // Financial aid disbursement at start of term (months 0 and 3)
    if (m === 0 || m === 3) {
      transactions.push({ date: dateStr(BASE_DATE, m, 2), description: 'Financial Aid Disbursement', amount: 2200.00, category: 'Income', type: 'credit' });
    }

    // Rent
    transactions.push({ date: dateStr(BASE_DATE, m, 3), description: 'Campus Housing Rent', amount: -650.00, category: 'Rent/Mortgage', type: 'debit' });

    // Meal plan
    transactions.push({ date: dateStr(BASE_DATE, m, 3), description: 'Dining Hall Meal Plan', amount: -280.00, category: 'Dining', type: 'debit' });

    // Subscriptions with creep
    // Music: $4.99 -> $5.99 (month 3) -> $6.99 (month 5)
    const musicPrice = m < 2 ? 4.99 : (m < 4 ? 5.99 : 6.99);
    transactions.push({ date: dateStr(BASE_DATE, m, 7), description: 'SoundWave Student Plan', amount: -musicPrice, category: 'Subscription', type: 'debit' });

    // Video: $7.99 -> $9.99 (month 2)
    const videoPrice = m < 2 ? 7.99 : 9.99;
    transactions.push({ date: dateStr(BASE_DATE, m, 10), description: 'StreamFlix Standard', amount: -videoPrice, category: 'Subscription', type: 'debit' });

    // Cloud storage
    transactions.push({ date: dateStr(BASE_DATE, m, 14), description: 'CloudBox Storage 200GB', amount: -2.99, category: 'Subscription', type: 'debit' });

    // Groceries
    const groceryTrips = 3 + Math.floor(rng() * 2);
    for (let g = 0; g < groceryTrips; g++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(18 + rng() * 30);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'Campus Market Groceries', amount: Math.round(amt * 100) / 100, category: 'Groceries', type: 'debit' });
    }

    // Coffee runs
    const coffeeRuns = 4 + Math.floor(rng() * 4);
    for (let c = 0; c < coffeeRuns; c++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(3.5 + rng() * 4);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'Campus Cafe Coffee', amount: Math.round(amt * 100) / 100, category: 'Dining', type: 'debit' });
    }

    // Transport
    transactions.push({ date: dateStr(BASE_DATE, m, 5), description: 'City Transit Pass', amount: -35.00, category: 'Transport', type: 'debit' });

    // Late fee scenario in month 4
    if (m === 4) {
      transactions.push({ date: dateStr(BASE_DATE, m, 28), description: 'Library Late Fee', amount: -12.00, category: 'Fees', type: 'debit' });
    }

    // Textbook purchase in months 0 and 3
    if (m === 0 || m === 3) {
      transactions.push({ date: dateStr(BASE_DATE, m, 8), description: 'University Bookstore Textbooks', amount: -185.50, category: 'Shopping', type: 'debit' });
    }
  }

  return finalizeTransactions(transactions);
}

/**
 * Preset 3: Young Professional
 * Salary, rent, many subscriptions with aggressive creep, dining out, fees.
 */
export function generateYoungProfessional() {
  const transactions = [];
  const rng = seededRandom(42103);

  for (let m = 0; m < 6; m++) {
    // Salary (bi-weekly)
    transactions.push({ date: dateStr(BASE_DATE, m, 1), description: 'TechCorp Payroll Direct Deposit', amount: 2450.00, category: 'Income', type: 'credit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 15), description: 'TechCorp Payroll Direct Deposit', amount: 2450.00, category: 'Income', type: 'credit' });

    // Rent
    transactions.push({ date: dateStr(BASE_DATE, m, 2), description: 'Apartment Rent - Oakview Properties', amount: -1450.00, category: 'Rent/Mortgage', type: 'debit' });

    // Utilities
    transactions.push({ date: dateStr(BASE_DATE, m, 5), description: 'City Power & Light', amount: -(85 + rng() * 30), category: 'Utilities', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 8), description: 'NetLink Internet 500Mbps', amount: -65.00, category: 'Utilities', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 10), description: 'AquaWater Municipal', amount: -(35 + rng() * 15), category: 'Utilities', type: 'debit' });

    // Phone
    transactions.push({ date: dateStr(BASE_DATE, m, 12), description: 'VoidMobile Unlimited Plan', amount: -55.00, category: 'Utilities', type: 'debit' });

    // === SUBSCRIPTION CREEP SHOWCASE ===
    // Streaming video: $15.49 -> $17.99 (month 2) -> $19.99 (month 4)
    const videoPrice = m < 2 ? 15.49 : (m < 4 ? 17.99 : 19.99);
    transactions.push({ date: dateStr(BASE_DATE, m, 3), description: 'StreamFlix Premium 4K', amount: -videoPrice, category: 'Subscription', type: 'debit' });

    // Music: $10.99 -> $11.99 (month 3)
    const musicPrice = m < 3 ? 10.99 : 11.99;
    transactions.push({ date: dateStr(BASE_DATE, m, 6), description: 'SoundWave Individual', amount: -musicPrice, category: 'Subscription', type: 'debit' });

    // Cloud storage: $2.99 -> $3.99 (month 1) -> $4.99 (month 3) -> $5.99 (month 5)
    const cloudPrice = m < 1 ? 2.99 : (m < 3 ? 3.99 : (m < 5 ? 4.99 : 5.99));
    transactions.push({ date: dateStr(BASE_DATE, m, 9), description: 'CloudBox Storage 2TB', amount: -cloudPrice, category: 'Subscription', type: 'debit' });

    // Fitness app: $12.99 -> $14.99 (month 2)
    const fitnessPrice = m < 2 ? 12.99 : 14.99;
    transactions.push({ date: dateStr(BASE_DATE, m, 11), description: 'FitTrack Pro Coaching', amount: -fitnessPrice, category: 'Subscription', type: 'debit' });

    // News subscription: $8.00 -> $12.00 (month 3) - big hike!
    const newsPrice = m < 3 ? 8.00 : 12.00;
    transactions.push({ date: dateStr(BASE_DATE, m, 14), description: 'DailyByte News Digital', amount: -newsPrice, category: 'Subscription', type: 'debit' });

    // Gym membership
    transactions.push({ date: dateStr(BASE_DATE, m, 1), description: 'IronWorks Gym Membership', amount: -39.99, category: 'Health', type: 'debit' });

    // Software subscription (duplicate charge in month 2)
    transactions.push({ date: dateStr(BASE_DATE, m, 16), description: 'DesignPro Creative Suite', amount: -22.99, category: 'Subscription', type: 'debit' });
    if (m === 2) {
      transactions.push({ date: dateStr(BASE_DATE, m, 16), description: 'DesignPro Creative Suite', amount: -22.99, category: 'Subscription', type: 'debit' });
    }

    // Groceries
    const groceryTrips = 4 + Math.floor(rng() * 3);
    for (let g = 0; g < groceryTrips; g++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(45 + rng() * 55);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'FreshMart Supermarket', amount: Math.round(amt * 100) / 100, category: 'Groceries', type: 'debit' });
    }

    // Dining out (frequent)
    const diningOut = 6 + Math.floor(rng() * 5);
    for (let d = 0; d < diningOut; d++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(12 + rng() * 35);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'Restaurant - City Eats', amount: Math.round(amt * 100) / 100, category: 'Dining', type: 'debit' });
    }

    // Coffee
    const coffeeRuns = 8 + Math.floor(rng() * 6);
    for (let c = 0; c < coffeeRuns; c++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(4.5 + rng() * 4);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'BrewHouse Coffee', amount: Math.round(amt * 100) / 100, category: 'Dining', type: 'debit' });
    }

    // Transport
    const rides = 3 + Math.floor(rng() * 4);
    for (let r = 0; r < rides; r++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(8 + rng() * 18);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'RideShare Trip', amount: Math.round(amt * 100) / 100, category: 'Transport', type: 'debit' });
    }

    // ATM fee leaks (months 1, 3, 5)
    if (m === 1 || m === 3 || m === 5) {
      transactions.push({ date: dateStr(BASE_DATE, m, 20), description: 'Out-of-Network ATM Fee', amount: -3.50, category: 'Fees', type: 'debit' });
      transactions.push({ date: dateStr(BASE_DATE, m, 20), description: 'ATM Operator Surcharge', amount: -2.75, category: 'Fees', type: 'debit' });
    }

    // Credit card annual fee in month 0
    if (m === 0) {
      transactions.push({ date: dateStr(BASE_DATE, m, 25), description: 'Credit Card Annual Fee', amount: -95.00, category: 'Fees', type: 'debit' });
    }

    // Shopping
    const shopping = 1 + Math.floor(rng() * 3);
    for (let s = 0; s < shopping; s++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(25 + rng() * 120);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'Online Retail Purchase', amount: Math.round(amt * 100) / 100, category: 'Shopping', type: 'debit' });
    }
  }

  return finalizeTransactions(transactions);
}

/**
 * Preset 4: Family Household
 * Dual income, mortgage, many subscriptions, kid expenses, insurance.
 */
export function generateFamilyHousehold() {
  const transactions = [];
  const rng = seededRandom(42104);

  for (let m = 0; m < 6; m++) {
    // Dual income
    transactions.push({ date: dateStr(BASE_DATE, m, 1), description: 'Spouse A - Healthcare Payroll', amount: 3200.00, category: 'Income', type: 'credit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 15), description: 'Spouse B - Retail Management Payroll', amount: 2800.00, category: 'Income', type: 'credit' });

    // Mortgage
    transactions.push({ date: dateStr(BASE_DATE, m, 3), description: 'Home Mortgage - FirstNational Bank', amount: -1850.00, category: 'Rent/Mortgage', type: 'debit' });

    // Property tax escrow
    transactions.push({ date: dateStr(BASE_DATE, m, 3), description: 'Property Tax Escrow', amount: -350.00, category: 'Rent/Mortgage', type: 'debit' });

    // Utilities
    transactions.push({ date: dateStr(BASE_DATE, m, 6), description: 'City Power & Light', amount: -(120 + rng() * 60), category: 'Utilities', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 8), description: 'AquaWater Municipal', amount: -(55 + rng() * 25), category: 'Utilities', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 10), description: 'NetLink Internet Family Plan', amount: -85.00, category: 'Utilities', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 12), description: 'HeatGas Utility', amount: -(60 + rng() * 40), category: 'Utilities', type: 'debit' });

    // Phones (family plan)
    transactions.push({ date: dateStr(BASE_DATE, m, 14), description: 'VoidMobile Family Share 4 Lines', amount: -140.00, category: 'Utilities', type: 'debit' });

    // Insurance
    transactions.push({ date: dateStr(BASE_DATE, m, 5), description: 'SafeAuto Car Insurance', amount: -165.00, category: 'Insurance', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 5), description: 'HealthShield Family Plan', amount: -420.00, category: 'Insurance', type: 'debit' });

    // === FAMILY SUBSCRIPTION STACK ===
    // Streaming video
    transactions.push({ date: dateStr(BASE_DATE, m, 2), description: 'StreamFlix Family Plan', amount: -22.99, category: 'Subscription', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 4), description: 'MovieMax Premium', amount: -16.99, category: 'Subscription', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 7), description: 'KidsToon Kids Plan', amount: -7.99, category: 'Subscription', type: 'debit' });

    // Music
    transactions.push({ date: dateStr(BASE_DATE, m, 9), description: 'SoundWave Family Plan', amount: -16.99, category: 'Subscription', type: 'debit' });

    // Cloud storage: $9.99 -> $12.99 (month 3) - family plan creep
    const cloudPrice = m < 3 ? 9.99 : 12.99;
    transactions.push({ date: dateStr(BASE_DATE, m, 11), description: 'CloudBox Family Vault 5TB', amount: -cloudPrice, category: 'Subscription', type: 'debit' });

    // Meal kit subscription: $59.99 -> $69.99 (month 2) - big creep!
    const mealPrice = m < 2 ? 59.99 : 69.99;
    transactions.push({ date: dateStr(BASE_DATE, m, 13), description: 'HomeChef Weekly Meal Kit', amount: -mealPrice, category: 'Subscription', type: 'debit' });

    // Magazine subscription (forgotten, monthly)
    transactions.push({ date: dateStr(BASE_DATE, m, 17), description: 'HomeLiving Magazine Digital', amount: -4.99, category: 'Subscription', type: 'debit' });

    // Audiobook subscription
    transactions.push({ date: dateStr(BASE_DATE, m, 19), description: 'BookBeat Audiobooks', amount: -14.99, category: 'Subscription', type: 'debit' });

    // Groceries (big family shops)
    const groceryTrips = 5 + Math.floor(rng() * 3);
    for (let g = 0; g < groceryTrips; g++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(80 + rng() * 120);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'FamilyFresh Hypermarket', amount: Math.round(amt * 100) / 100, category: 'Groceries', type: 'debit' });
    }

    // Kids activities
    transactions.push({ date: dateStr(BASE_DATE, m, 7), description: 'Youth Soccer League Fee', amount: -85.00, category: 'Entertainment', type: 'debit' });
    transactions.push({ date: dateStr(BASE_DATE, m, 21), description: 'Piano Lessons Monthly', amount: -120.00, category: 'Entertainment', type: 'debit' });

    // Dining out (family restaurants)
    const diningOut = 3 + Math.floor(rng() * 3);
    for (let d = 0; d < diningOut; d++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(35 + rng() * 50);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'Family Restaurant Dinner', amount: Math.round(amt * 100) / 100, category: 'Dining', type: 'debit' });
    }

    // Gas
    const gasTrips = 3 + Math.floor(rng() * 2);
    for (let g = 0; g < gasTrips; g++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(35 + rng() * 25);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'Highway Gas Station', amount: Math.round(amt * 100) / 100, category: 'Transport', type: 'debit' });
    }

    // Household shopping
    const shopping = 2 + Math.floor(rng() * 3);
    for (let s = 0; s < shopping; s++) {
      const day = 1 + Math.floor(rng() * 28);
      const amt = -(40 + rng() * 160);
      transactions.push({ date: dateStr(BASE_DATE, m, day), description: 'HomeGoods Superstore', amount: Math.round(amt * 100) / 100, category: 'Shopping', type: 'debit' });
    }

    // Duplicate charge scenario: streaming service double-billed in month 4
    if (m === 4) {
      transactions.push({ date: dateStr(BASE_DATE, m, 2), description: 'StreamFlix Family Plan', amount: -22.99, category: 'Subscription', type: 'debit' });
    }

    // Bank fee in month 2 (minimum balance fee)
    if (m === 2) {
      transactions.push({ date: dateStr(BASE_DATE, m, 28), description: 'Monthly Maintenance Fee', amount: -12.00, category: 'Fees', type: 'debit' });
    }
  }

  return finalizeTransactions(transactions);
}

/**
 * Finalize transactions: sort by date, add dateStr, ensure amounts are rounded.
 * @param {Array} transactions
 * @returns {Array}
 */
function finalizeTransactions(transactions) {
  const result = transactions.map(t => ({
    date: parseDateStr(t.date),
    dateStr: t.date,
    description: t.description,
    amount: Math.round(t.amount * 100) / 100,
    category: t.category,
    type: t.type
  }));
  result.sort((a, b) => a.date - b.date);
  return result;
}

/**
 * Parse YYYY-MM-DD string to Date.
 * @param {string} s
 * @returns {Date}
 */
function parseDateStr(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/**
 * All available presets.
 * Each preset includes realistic per-persona startingBalance and debts.
 * Debt scenarios are designed so the highest-APR debt is NOT always the
 * smallest balance, making Avalanche genuinely save interest over Snowball.
 */
export const PRESETS = {
  'high-school-saver': {
    id: 'high-school-saver',
    name: 'High-School Saver',
    description: 'Part-time income, minimal expenses, one or two subscriptions. Learning to save.',
    icon: 'book',
    startingBalance: 850,
    debts: [],
    generate: generateHighSchoolSaver
  },
  'college-student': {
    id: 'college-student',
    name: 'College Student Budget',
    description: 'Campus job, financial aid, rent, meal plan, and creeping student subscriptions.',
    icon: 'graduation',
    startingBalance: 1200,
    debts: [
      { name: 'Student Loan', balance: 8500, apr: 5.5, minPayment: 120 }
    ],
    generate: generateCollegeStudent
  },
  'young-professional': {
    id: 'young-professional',
    name: 'Young Professional',
    description: 'Tech salary, city rent, aggressive subscription creep, frequent dining and fee leaks.',
    icon: 'briefcase',
    startingBalance: 5000,
    debts: [
      // Highest APR is NOT the smallest balance: the 29.99% card has a much larger
      // balance than the 0% store card, so Avalanche saves significant interest.
      { name: 'Store Card (0% Promo)', balance: 600, apr: 0, minPayment: 25 },
      { name: 'Credit Card', balance: 4200, apr: 29.99, minPayment: 105 },
      { name: 'Car Loan', balance: 12000, apr: 6.5, minPayment: 220 }
    ],
    generate: generateYoungProfessional
  },
  'family-household': {
    id: 'family-household',
    name: 'Family Household',
    description: 'Dual income, mortgage, kids activities, and a heavy stack of family subscriptions.',
    icon: 'home',
    startingBalance: 8500,
    debts: [
      // Highest APR is NOT the smallest balance here either.
      { name: 'Medical Bill (0%)', balance: 500, apr: 0, minPayment: 50 },
      { name: 'Credit Card', balance: 5500, apr: 24.99, minPayment: 140 },
      { name: 'Auto Loan', balance: 18000, apr: 7.2, minPayment: 320 },
      { name: 'Mortgage', balance: 185000, apr: 6.8, minPayment: 1450 }
    ],
    generate: generateFamilyHousehold
  }
};

/**
 * Get a preset by ID.
 * @param {string} id
 * @returns {{ transactions: Array, info: object, startingBalance: number, debts: Array } | null}
 */
export function getPreset(id) {
  const preset = PRESETS[id];
  if (!preset) return null;
  return {
    transactions: preset.generate(),
    info: {
      id: preset.id,
      name: preset.name,
      description: preset.description,
      icon: preset.icon
    },
    startingBalance: preset.startingBalance,
    debts: preset.debts.map(d => ({ ...d }))
  };
}

/**
 * List all preset metadata.
 * @returns {Array}
 */
export function listPresets() {
  return Object.values(PRESETS).map(p => ({
    id: p.id,
    name: p.name,
    description: p.description,
    icon: p.icon
  }));
}
