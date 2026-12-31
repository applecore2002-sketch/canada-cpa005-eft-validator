/**
 * G-07 Canada Payments Standard 005 (CPA-005) 1464-Byte EFT Core Engine — Zero Dependencies
 *
 * Implements Payments Canada Standard 005 fixed-width 1,464-byte ASCII layout:
 * - Julian date converter: YYYY-MM-DD -> 0YYDDD (day of year 001..366)
 * - Canadian 3-digit Institution ID lookup (RBC 003, TD 004, BMO 001, Scotia 002, CIBC 010, National 006, etc.)
 * - 5-digit Transit Number, 12-char Account Number, and 3-digit CPA Transaction Code (200 Payroll, 460 AP, 400 PAD) validation
 * - Exact 1,464-byte A Header, 6-segment x 240-byte C (Credit) & D (Debit) records, and Z Balancing Trailer
 * - Built-in structural verifier checking every line length === 1464 bytes & exact debit/credit totals
 */

export const CANADIAN_INSTITUTIONS = {
  '001': 'Bank of Montreal (BMO)',
  '002': 'Bank of Nova Scotia (Scotiabank)',
  '003': 'Royal Bank of Canada (RBC)',
  '004': 'Toronto-Dominion Bank (TD)',
  '006': 'National Bank of Canada',
  '010': 'Canadian Imperial Bank of Commerce (CIBC)',
  '016': 'HSBC Bank Canada / RBC',
  '030': 'Canadian Western Bank',
  '039': 'Laurentian Bank',
  '219': 'ATB Financial',
  '326': 'President\'s Choice Financial',
  '540': 'Manulife Bank',
  '614': 'Tangerine Bank',
  '809': 'Credit Union Central of BC',
  '815': 'Desjardins (Québec)',
  '828': 'Central 1 Credit Union (Ontario)',
  '837': 'Credit Union Central of Manitoba',
  '839': 'Credit Union Central of Alberta',
  '879': 'Credit Union Central of Saskatchewan',
  '899': 'Credit Union Central of Canada',
};

export const CPA_TRANSACTION_CODES = {
  '200': 'Payroll Deposit',
  '201': 'Special Payroll',
  '230': 'Pension',
  '250': 'Dividend',
  '400': 'Pre-Authorized Debit (PAD - Rent/Lease)',
  '430': 'Insurance',
  '450': 'Miscellaneous Payment',
  '460': 'Accounts Payable (Vendor / Contractor)',
  '470': 'Fees / Dues',
};

export function toJulian0YYDDD(isoDate) {
  const m = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const jan1 = Date.UTC(y, 0, 1);
  const doy = Math.floor((dt.getTime() - jan1) / 86400000) + 1;
  return `0${String(y % 100).padStart(2, '0')}${String(doy).padStart(3, '0')}`;
}

export function padLeft(val, len, ch = '0') {
  const s = String(val ?? '').replace(/[^\x20-\x7E]/g, ' ');
  return s.length >= len ? s.slice(s.length - len) : ch.repeat(len - s.length) + s;
}

export function padRight(val, len, ch = ' ') {
  const s = String(val ?? '').replace(/[^\x20-\x7E]/g, ' ');
  return s.length >= len ? s.slice(0, len) : s + ch.repeat(len - s.length);
}

export function parseCadCents(raw) {
  const s = String(raw ?? '').trim().replace(/[$,\sCAD]/gi, '');
  if (!s || !/^\d+(?:\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export function formatCad(cents) {
  const abs = Math.abs(Math.round(cents));
  return `$${Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(abs % 100).padStart(2, '0')}`;
}

export function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { headers: [], records: [] };
  const splitLine = (line) => {
    const out = []; let f = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { out.push(f.trim()); f = ''; }
      else f += c;
    }
    out.push(f.trim());
    return out;
  };
  const headers = splitLine(lines[0]);
  return {
    headers,
    records: lines.slice(1).map((ln, i) => {
      const cells = splitLine(ln);
      const o = { __line: i + 2 };
      headers.forEach((h, idx) => { o[h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')] = cells[idx] ?? ''; });
      return o;
    }),
  };
}

export function validateCpa005Batch(csvText, originator = {}) {
  const orig = {
    originatorId: padRight(String(originator.originatorId || '1234567890').replace(/\s+/g, ''), 10),
    shortName: padRight(originator.shortName || 'ACME CAN INC', 15),
    longName: padRight(originator.longName || 'ACME CANADA CONSTRUCTION INC', 30),
    dataCentre: padLeft(String(originator.dataCentre || '00100').replace(/\D/g, ''), 5),
    fcn: padLeft(String(originator.fcn || '0001').replace(/\D/g, ''), 4),
    creationDate: originator.creationDate || '2026-12-31',
    returnInstitution: padLeft(String(originator.returnInstitution || '003').replace(/\D/g, ''), 3),
    returnTransit: padLeft(String(originator.returnTransit || '00122').replace(/\D/g, ''), 5),
    returnAccount: padRight(String(originator.returnAccount || '1234567').replace(/\s+/g, ''), 12),
    currency: String(originator.currency || 'CAD').toUpperCase() === 'USD' ? 'USD' : 'CAD',
  };

  const { records } = parseCsv(csvText);
  const validPayments = [];
  const quarantined = [];

  for (const r of records) {
    const issues = [];
    const direction = String(r.direction || r.record_type || 'C').trim().toUpperCase();
    const dir = direction.startsWith('D') ? 'D' : direction.startsWith('C') ? 'C' : '';
    if (!dir) issues.push({ code: 'CPA-DIR', message: `Invalid direction "${direction}" (use C for Credit or D for Debit)` });

    const cpaCode = String(r.cpa_code || r.transaction_code || '460').replace(/\D/g, '');
    if (!/^\d{3}$/.test(cpaCode)) issues.push({ code: 'CPA-CODE', message: `Invalid 3-digit CPA code "${cpaCode}"` });

    const instRaw = String(r.institution_id || r.institution || '').replace(/\D/g, '');
    const inst = instRaw.length <= 3 && instRaw.length > 0 ? instRaw.padStart(3, '0') : instRaw;
    if (!/^\d{3}$/.test(inst)) issues.push({ code: 'CPA-INST', message: `Institution ID "${instRaw}" must be 3 digits (e.g., 003 RBC, 004 TD)` });

    const transitRaw = String(r.transit_number || r.transit || '').replace(/\D/g, '');
    if (!/^\d{5}$/.test(transitRaw)) issues.push({ code: 'CPA-TRANSIT', message: `Transit number "${transitRaw}" must be exactly 5 digits` });

    const accountRaw = String(r.account_number || r.account || '').replace(/[\s-]+/g, '');
    if (!/^[A-Z0-9]{5,12}$/i.test(accountRaw)) issues.push({ code: 'CPA-ACCOUNT', message: `Account number "${accountRaw}" must be 5-12 alphanumeric chars` });

    const cents = parseCadCents(r.amount || r.amount_cad);
    if (cents === null || cents <= 0 || cents > 9999999999) issues.push({ code: 'CPA-AMOUNT', message: `Invalid positive amount "${r.amount || r.amount_cad}"` });

    const dueDate = String(r.due_date || r.payment_date || orig.creationDate).trim();
    const julianDue = toJulian0YYDDD(dueDate);
    if (!julianDue) issues.push({ code: 'CPA-DATE', message: `Invalid due date "${dueDate}" (use YYYY-MM-DD)` });

    const payeeName = String(r.payee_name || r.name || '').trim();
    if (!payeeName) issues.push({ code: 'CPA-NAME', message: 'Missing payee / employee name' });

    const crossRef = String(r.reference || r.cross_reference || `REF-${r.__line}`).trim();

    if (issues.length > 0) {
      quarantined.push({ lineNo: r.__line, payeeName, inst, transit: transitRaw, account: accountRaw, rawAmount: r.amount || r.amount_cad, issues });
    } else {
      validPayments.push({
        lineNo: r.__line,
        direction: dir,
        cpaCode,
        institutionId: inst,
        bankName: CANADIAN_INSTITUTIONS[inst] || `Institution ${inst}`,
        transit: transitRaw,
        account: accountRaw.toUpperCase(),
        cents,
        dueDate,
        julianDue,
        payeeName,
        crossRef,
      });
    }
  }

  const creditRows = validPayments.filter((p) => p.direction === 'C');
  const debitRows = validPayments.filter((p) => p.direction === 'D');
  const totalCreditCents = creditRows.reduce((s, p) => s + p.cents, 0);
  const totalDebitCents = debitRows.reduce((s, p) => s + p.cents, 0);

  return {
    originator: orig,
    rowCount: records.length,
    validCount: validPayments.length,
    failCount: quarantined.length,
    validPayments,
    quarantined,
    totals: {
      creditCount: creditRows.length,
      creditCents: totalCreditCents,
      debitCount: debitRows.length,
      debitCents: totalDebitCents,
    },
  };
}

/**
 * Build a Payments Canada Standard 005 1464-byte ASCII record stream from a payment list.
 * (Used for 3-payment Free Preview & Full Unlimited Pro Export.)
 */
export function buildCpa005RecordStream(payments, orig) {
  const julianCreation = toJulian0YYDDD(orig.creationDate) || '026365';
  const lines = [];
  let logicalSeq = 1;

  // Record A (Logical Header) — exact 1,464 bytes
  const headerA =
    'A' +
    padLeft(logicalSeq++, 9) +
    padRight(orig.originatorId, 10) +
    padLeft(orig.fcn, 4) +
    julianCreation +
    padLeft(orig.dataCentre, 5) +
    ' '.repeat(20) +
    padRight(orig.currency, 3) +
    ' '.repeat(1464 - (1 + 9 + 10 + 4 + 6 + 5 + 20 + 3));
  lines.push(headerA);

  const packType = (dir, list) => {
    for (let i = 0; i < list.length; i += 6) {
      const chunk = list.slice(i, i + 6);
      let rec = dir + padLeft(logicalSeq++, 9) + padRight(orig.originatorId, 10) + padLeft(orig.fcn, 4);
      for (let s = 0; s < 6; s++) {
        if (s < chunk.length) {
          const p = chunk[s];
          const seg =
            padLeft(p.cpaCode, 3) +
            padLeft(p.cents, 10) +
            p.julianDue +
            '0' + padLeft(p.institutionId, 3) + padLeft(p.transit, 5) +
            padRight(p.account, 12) +
            padLeft('0', 22) +
            padLeft('0', 3) +
            padRight(orig.shortName, 15) +
            padRight(p.payeeName, 30) +
            padRight(orig.longName, 30) +
            padRight(orig.originatorId, 10) +
            padRight(p.crossRef, 19) +
            '0' + padLeft(orig.returnInstitution, 3) + padLeft(orig.returnTransit, 5) +
            padRight(orig.returnAccount, 12) +
            padRight('', 15) +
            ' '.repeat(22) +
            '00000000000';
          rec += padRight(seg, 240);
        } else {
          rec += ' '.repeat(240);
        }
      }
      lines.push(rec);
    }
  };

  const credits = payments.filter((p) => p.direction === 'C');
  const debits = payments.filter((p) => p.direction === 'D');
  packType('C', credits);
  packType('D', debits);

  const totDebitCents = debits.reduce((s, p) => s + p.cents, 0);
  const totCreditCents = credits.reduce((s, p) => s + p.cents, 0);

  // Record Z (Logical Trailer) — exact 1,464 bytes
  const trailerZ =
    'Z' +
    padLeft(logicalSeq++, 9) +
    padRight(orig.originatorId, 10) +
    padLeft(orig.fcn, 4) +
    padLeft(totDebitCents, 14) +
    padLeft(debits.length, 8) +
    padLeft(totCreditCents, 14) +
    padLeft(credits.length, 8) +
    padLeft(0, 14) +
    padLeft(0, 8) +
    padLeft(0, 14) +
    padLeft(0, 8) +
    ' '.repeat(1464 - (1 + 9 + 10 + 4 + 14 + 8 + 14 + 8 + 14 + 8 + 14 + 8));
  lines.push(trailerZ);

  return {
    text: lines.join('\r\n') + '\r\n',
    recordCount: lines.length,
    allLinesExact1464: lines.every((l) => l.length === 1464),
    creditCount: credits.length,
    creditCents: totCreditCents,
    debitCount: debits.length,
    debitCents: totDebitCents,
  };
}
