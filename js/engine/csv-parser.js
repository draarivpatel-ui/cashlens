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
  const hasSplitDebitCredit = colMap.amount === -1 && (colMap.debit !== -1 || colMap.credit !== -1);
  if (colMap.date === -1 || (colMap.amount === -1 && !hasSplitDebitCredit)) {
    errors.push('CSV must contain a date column and either an amount column or debit/credit columns');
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
    const descStr = colMap.description !== -1 ? values[colMap.description]?.trim() : '';
    const catStr = colMap.category !== -1 ? values[colMap.category]?.trim() : '';
    const typeStr = colMap.type !== -1 ? values[colMap.type]?.trim() : '';

    // Parse date
    const date = parseDate(dateStr);
    if (!date) {
      errors.push(`Row ${i + 1}: invalid date "${dateStr}"`);
      continue;
    }

    // Parse amount (single column or split debit/credit columns)
    let amount = null;
    if (colMap.amount !== -1) {
      const amountStr = values[colMap.amount]?.trim();
      amount = parseAmount(amountStr);
      if (amount === null) {
        errors.push(`Row ${i + 1}: invalid amount "${amountStr}"`);
        continue;
      }
      // Apply sign negation when type column explicitly indicates debit/dr/withdrawal
      if (amount > 0 && /^(debit|dr|withdrawal)$/i.test(typeStr)) {
        amount = -amount;
      }
    } else {
      const debitStr = colMap.debit !== -1 ? values[colMap.debit]?.trim() : '';
      const creditStr = colMap.credit !== -1 ? values[colMap.credit]?.trim() : '';
      if (!debitStr && !creditStr) {
        errors.push(`Row ${i + 1}: missing debit and credit amounts`);
        continue;
      }
      let debitVal = 0;
      let creditVal = 0;
      if (debitStr) {
        const parsedDebit = parseAmount(debitStr);
        if (parsedDebit === null) {
          errors.push(`Row ${i + 1}: invalid debit amount "${debitStr}"`);
          continue;
        }
        debitVal = Math.abs(parsedDebit);
      }
      if (creditStr) {
        const parsedCredit = parseAmount(creditStr);
        if (parsedCredit === null) {
          errors.push(`Row ${i + 1}: invalid credit amount "${creditStr}"`);
          continue;
        }
        creditVal = Math.abs(parsedCredit);
      }
      amount = Math.round((creditVal - debitVal) * 100) / 100;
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
  const map = { date: -1, amount: -1, debit: -1, credit: -1, description: -1, category: -1, type: -1 };
  const assignedCols = new Set();

  const dateVariants = ['date', 'transaction date', 'trans date', 'posting date', 'posted'];
  const amountVariants = ['amount', 'transaction amount', 'value', 'sum', 'debit/credit'];
  const debitVariants = ['debit', 'withdrawal', 'withdrawals', 'outflow', 'debit amount'];
  const creditVariants = ['credit', 'deposit', 'deposits', 'inflow', 'credit amount'];
  const descVariants = ['description', 'memo', 'name', 'payee', 'merchant', 'details'];
  const catVariants = ['category', 'class'];
  const typeVariants = ['type', 'transaction type', 'dr/cr', 'direction'];

  // Helper: check if any variant matches as a whole word or exact phrase.
  // Uses word-boundary-like matching to avoid "transaction date" matching "transaction".
  function matches(header, variants) {
    return variants.some(v => {
      if (header === v) return true;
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
    if (map.debit === -1 && matches(h, debitVariants)) {
      map.debit = i;
      assignedCols.add(i);
      continue;
    }
    if (map.credit === -1 && matches(h, creditVariants)) {
      map.credit = i;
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
 * Construct a Date and verify calendar round-trip (rejects invalid dates like 2025-02-31).
 * @param {number} year
 * @param {number} month - 1-indexed (1-12)
 * @param {number} day - 1-indexed (1-31)
 * @returns {Date | null}
 */
function makeValidDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (isNaN(d.getTime())) return null;
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

/**
 * Parse a date string into a Date object with strict calendar validation.
 * Supports: YYYY-MM-DD, MM/DD/YYYY, DD/MM/YYYY, MM-DD-YYYY
 * @param {string} str
 * @returns {Date | null}
 */
export function parseDate(str) {
  if (!str) return null;
  const s = str.trim();

  // YYYY-MM-DD or YYYY/MM/DD (with optional ISO time suffix)
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    return makeValidDate(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
  }

  // MM/DD/YYYY or MM-DD-YYYY (US format, assume month first for values <= 12)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s.*)?$/);
  if (m) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    // If first value > 12, it must be day (DD/MM/YYYY)
    if (a > 12) {
      return makeValidDate(year, b, a);
    }
    return makeValidDate(year, a, b);
  }

  return null;
}

/**
 * Parse an amount string into a number.
 * Handles: $1,234.56, EUR/GBP/JPY/INR symbols, -50.00, 50.00-, (50.00), +100, DR/CR
 * Rejects malformed strings like "12.34abc".
 * @param {string} str
 * @returns {number | null}
 */
export function parseAmount(str) {
  if (!str) return null;
  let s = str.trim();
  if (!s) return null;

  // Handle parentheses as negative: (50.00) -> -50.00
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }

  // Handle trailing DR/CR
  if (/\bDR$/i.test(s) || /DR$/i.test(s)) {
    negative = true;
    s = s.replace(/DR$/i, '').trim();
  } else if (/\bCR$/i.test(s) || /CR$/i.test(s)) {
    s = s.replace(/CR$/i, '').trim();
  }

  // Handle trailing minus sign: 50.00- -> -50.00
  if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1).trim();
  }

  // Strip supported currency symbols ($, €, £, ¥, ₹), commas, and spaces
  s = s.replace(/[$€£¥₹,\s]/g, '');

  // Strict numeric validation (rejects trailing garbage like "12.34abc")
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) {
    return null;
  }

  const num = Number(s);
  if (!Number.isFinite(num)) return null;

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
 * Auto-categorize a transaction based on word-boundary description regexes.
 * @param {string} description
 * @returns {string}
 */
const CATEGORY_PATTERNS = [
  ['Rent/Mortgage', [/\brent\b/i, /\bmortgage\b/i, /\blandlord\b/i, /\bproperty management\b/i, /\bhoa\b/i]],
  ['Income', [/\bpayroll\b/i, /\bsalary\b/i, /\bdeposit\b/i, /\bpayment received\b/i, /\brefund\b/i, /\binterest\b/i, /\bdividend\b/i]],
  ['Fees', [/\bfee\b/i, /\bcharge\b/i, /\bpenalty\b/i, /\boverdraft\b/i, /\batm fee\b/i, /\blate fee\b/i, /\bservice charge\b/i, /\bannual fee\b/i, /\bmaintenance fee\b/i, /\bsurcharge\b/i]],
  ['Utilities', [/\belectric\b/i, /\bwater\b/i, /\bgas company\b/i, /\binternet\b/i, /\bcomcast\b/i, /\bverizon\b/i, /\bat&t\b/i, /\butility\b/i, /\bpower\b/i]],
  ['Health', [/\bpharmacy\b/i, /\bcvs\b/i, /\bwalgreens\b/i, /\bdoctor\b/i, /\bhospital\b/i, /\bgym\b/i, /\bfitness\b/i, /\bmedical\b/i, /\bdental\b/i]],
  ['Groceries', [/\bgrocer(?:y|ies)\b/i, /\bwhole foods\b/i, /\btrader joe'?s?\b/i, /\bsafeway\b/i, /\bkroger\b/i, /\bcostco\b/i, /\bsupermarket\b/i, /\bmarket\b/i]],
  ['Dining', [/\brestaurants?\b/i, /\bcoffee\b/i, /\bstarbucks\b/i, /\bmcdonald'?s?\b/i, /\bchipotle\b/i, /\bdoordash\b/i, /\buber eats\b/i, /\bgrubhub\b/i, /\bcafe\b/i, /\bpizza\b/i]],
  ['Transport', [/\buber\b/i, /\blyft\b/i, /\bgas\b/i, /\bshell\b/i, /\bexxon\b/i, /\bchevron\b/i, /\bparking\b/i, /\btransit\b/i, /\bmetro\b/i, /\btrain\b/i]],
  ['Subscription', [/\bnetflix\b/i, /\bspotify\b/i, /\bhulu\b/i, /\bdisney\b/i, /\bamazon prime\b/i, /\bapple music\b/i, /\byoutube\b/i, /\bsubscription\b/i, /\bannual plan\b/i]],
  ['Shopping', [/\bamazon\b/i, /\btarget\b/i, /\bwalmart\b/i, /\bbest buy\b/i, /\bclothing\b/i, /\bstores?\b/i, /\bshops?\b/i]],
  ['Entertainment', [/\bmovies?\b/i, /\btheater\b/i, /\bconcerts?\b/i, /\btickets?\b/i, /\bsteam\b/i, /\bplaystation\b/i, /\bxbox\b/i, /\bnintendo\b/i]],
  ['Transfer', [/\btransfer\b/i, /\bzelle\b/i, /\bvenmo\b/i, /\bpaypal\b/i, /\bwire\b/i]]
];

export function categorizeTransaction(description) {
  if (!description) return 'Other';
  for (const [cat, patterns] of CATEGORY_PATTERNS) {
    if (patterns.some(re => re.test(description))) return cat;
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
