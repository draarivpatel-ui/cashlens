/**
 * CashLens CSV Parser
 * Parses bank/card CSV statements into normalized transaction objects.
 * Zero external dependencies. Fully deterministic.
 */

/**
 * Parse a CSV string into an array of transaction objects.
 * Expected columns (flexible naming): date, description, amount, category, type
 * @param {string} csvText - Raw CSV text
 * @returns {{ transactions: Array, errors: Array }} Parsed result
 */
export function parseCSV(csvText) {
  const errors = [];
  const transactions = [];

  if (!csvText || typeof csvText !== 'string') {
    errors.push('CSV input is empty or not a string');
    return { transactions, errors };
  }

  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) {
    errors.push('CSV must have at least a header row and one data row');
    return { transactions, errors };
  }

  // Parse header
  const headerLine = lines[0];
  const headers = parseCSVLine(headerLine).map(h => h.trim().toLowerCase());

  // Map common column name variants
  const colMap = mapColumns(headers);
  if (colMap.date === -1 || colMap.amount === -1) {
    errors.push('CSV must contain at least a date and amount column');
    return { transactions, errors };
  }

  // Parse data rows
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const values = parseCSVLine(line);
    if (values.length !== headers.length) {
      errors.push(`Row ${i + 1}: column count mismatch (expected ${headers.length}, got ${values.length})`);
      continue;
    }

    const dateStr = values[colMap.date]?.trim();
    const amountStr = values[colMap.amount]?.trim();
    const descStr = colMap.description !== -1 ? values[colMap.description]?.trim() : '';
    const catStr = colMap.category !== -1 ? values[colMap.category]?.trim() : '';
    const typeStr = colMap.type !== -1 ? values[colMap.type]?.trim() : '';

    // Parse date
    const date = parseDate(dateStr);
    if (!date) {
      errors.push(`Row ${i + 1}: invalid date "${dateStr}"`);
      continue;
    }

    // Parse amount
    const amount = parseAmount(amountStr);
    if (amount === null) {
      errors.push(`Row ${i + 1}: invalid amount "${amountStr}"`);
      continue;
    }

    transactions.push({
      date,
      dateStr: formatDate(date),
      description: descStr || 'Unknown',
      amount,
      category: catStr || categorizeTransaction(descStr),
      type: typeStr || (amount < 0 ? 'debit' : 'credit'),
      raw: values
    });
  }

  // Sort by date ascending
  transactions.sort((a, b) => a.date - b.date);

  return { transactions, errors };
}

/**
 * Parse a single CSV line handling quoted fields.
 * @param {string} line
 * @returns {string[]}
 */
export function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const nextChar = line[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        current += '"';
        i++; // skip next quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

/**
 * Map header names to column indices.
 * Each column index is assigned to at most one field to prevent collisions
 * (e.g. "Transaction Date" matching both date and description variants).
 * Priority order: date > amount > description > category > type.
 *
 * @param {string[]} headers
 * @returns {{ date: number, amount: number, description: number, category: number, type: number }}
 */
function mapColumns(headers) {
  const map = { date: -1, amount: -1, description: -1, category: -1, type: -1 };
  const assignedCols = new Set();

  const dateVariants = ['date', 'transaction date', 'trans date', 'posting date', 'posted'];
  const amountVariants = ['amount', 'transaction amount', 'value', 'sum', 'debit/credit'];
  const descVariants = ['description', 'memo', 'name', 'payee', 'merchant', 'details'];
  const catVariants = ['category', 'class'];
  const typeVariants = ['type', 'transaction type', 'dr/cr', 'direction'];

  // Helper: check if any variant matches as a whole word or exact phrase.
  // Uses word-boundary-like matching to avoid "transaction date" matching "transaction".
  function matches(header, variants) {
    return variants.some(v => {
      // Exact match or header starts/ends with the variant as a distinct phrase
      if (header === v) return true;
      // Check word-boundary containment: " transaction date " contains " date " but
      // we want the most specific match. Use padded string contains.
      const padded = ' ' + header + ' ';
      return padded.includes(' ' + v + ' ');
    });
  }

  for (let i = 0; i < headers.length; i++) {
    if (assignedCols.has(i)) continue;
    const h = headers[i];

    // Date has highest priority. "transaction date" should map to date, not description.
    if (map.date === -1 && matches(h, dateVariants)) {
      map.date = i;
      assignedCols.add(i);
      continue;
    }
    if (map.amount === -1 && matches(h, amountVariants)) {
      map.amount = i;
      assignedCols.add(i);
      continue;
    }
    if (map.description === -1 && matches(h, descVariants)) {
      map.description = i;
      assignedCols.add(i);
      continue;
    }
    if (map.category === -1 && matches(h, catVariants)) {
      map.category = i;
      assignedCols.add(i);
      continue;
    }
    if (map.type === -1 && matches(h, typeVariants)) {
      map.type = i;
      assignedCols.add(i);
      continue;
    }
  }

  return map;
}

/**
 * Parse a date string into a Date object.
 * Supports: YYYY-MM-DD, MM/DD/YYYY, DD/MM/YYYY, MM-DD-YYYY
 * @param {string} str
 * @returns {Date | null}
 */
export function parseDate(str) {
  if (!str) return null;
  const s = str.trim();

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const d = new Date(parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  // MM/DD/YYYY or MM-DD-YYYY (US format, assume month first for values <= 12)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (m) {
    let a = parseInt(m[1]);
    let b = parseInt(m[2]);
    // If first value > 12, it must be day (DD/MM/YYYY)
    if (a > 12) {
      const d = new Date(parseInt(m[3]), b - 1, a);
      return isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(parseInt(m[3]), a - 1, b);
    return isNaN(d.getTime()) ? null : d;
  }

  return null;
}

/**
 * Parse an amount string into a number.
 * Handles: $1,234.56, -50.00, (50.00), +100
 * @param {string} str
 * @returns {number | null}
 */
export function parseAmount(str) {
  if (!str) return null;
  let s = str.trim();

  // Handle parentheses as negative: (50.00) -> -50.00
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }

  // Remove currency symbols, commas, spaces
  s = s.replace(/[$,\s]/g, '');

  // Handle trailing DR/CR
  if (/DR$/i.test(s)) { negative = true; s = s.replace(/DR$/i, ''); }
  if (/CR$/i.test(s)) { s = s.replace(/CR$/i, ''); }

  const num = parseFloat(s);
  if (isNaN(num)) return null;

  return negative ? -Math.abs(num) : num;
}

/**
 * Format a Date as YYYY-MM-DD.
 * @param {Date} date
 * @returns {string}
 */
export function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Auto-categorize a transaction based on description keywords.
 * @param {string} description
 * @returns {string}
 */
export function categorizeTransaction(description) {
  if (!description) return 'Other';
  // Pad with spaces for whole-word matching of short keywords like "fee"
  const d = ' ' + description.toLowerCase() + ' ';

  // Order matters: more specific categories come first.
  // Subscription before Shopping so "Amazon Prime" matches Subscription, not Shopping.
  const categories = {
    'Rent/Mortgage': ['rent', 'mortgage', 'landlord', 'property management', 'hoa'],
    'Income': ['payroll', 'salary', 'deposit', 'payment received', 'refund', 'interest', 'dividend'],
    'Fees': [' fee ', 'charge', 'penalty', 'overdraft', 'atm fee', 'late fee', 'service charge', 'annual fee', 'maintenance fee', 'surcharge'],
    'Utilities': ['electric', 'water', 'gas company', 'internet', 'comcast', 'verizon', 'at&t', 'utility', 'power'],
    'Health': ['pharmacy', 'cvs', 'walgreens', 'doctor', 'hospital', 'gym', 'fitness', 'medical', 'dental'],
    'Groceries': ['grocery', 'whole foods', 'trader joe', 'safeway', 'kroger', 'costco', 'supermarket', 'market'],
    'Dining': ['restaurant', 'coffee', 'starbucks', 'mcdonald', 'chipotle', 'doordash', 'uber eats', 'grubhub', 'cafe', 'pizza'],
    'Transport': ['uber', 'lyft', 'gas', 'shell', 'exxon', 'chevron', 'parking', 'transit', 'metro', 'train'],
    'Subscription': ['netflix', 'spotify', 'hulu', 'disney', 'amazon prime', 'apple music', 'youtube', 'subscription', 'annual plan'],
    'Shopping': ['amazon', 'target', 'walmart', 'best buy', 'clothing', 'store', 'shop'],
    'Entertainment': ['movie', 'theater', 'concert', 'ticket', 'steam', 'playstation', 'xbox', 'nintendo'],
    'Transfer': ['transfer', 'zelle', 'venmo', 'paypal', 'wire']
  };

  for (const [cat, keywords] of Object.entries(categories)) {
    if (keywords.some(kw => d.includes(kw))) return cat;
  }
  return 'Other';
}

/**
 * Generate a CSV template string for download.
 * @returns {string}
 */
export function generateCSVTemplate() {
  const header = 'date,description,amount,category,type';
  const examples = [
    '2025-01-01,Payroll Deposit,3500.00,Income,credit',
    '2025-01-02,Whole Foods Market,-85.32,Groceries,debit',
    '2025-01-03,Netflix Subscription,-15.49,Subscription,debit',
    '2025-01-05,Shell Gas Station,-42.00,Transport,debit',
    '2025-01-07,Starbucks Coffee,-5.75,Dining,debit',
    '2025-01-10,Monthly Rent,-1200.00,Rent/Mortgage,debit',
    '2025-01-15,Spotify Premium,-10.99,Subscription,debit',
    '2025-01-20,ATM Fee,-3.50,Fees,debit'
  ];
  return [header, ...examples].join('\n');
}
