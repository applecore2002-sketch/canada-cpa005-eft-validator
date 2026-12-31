# canada-cpa005-eft-validator

Zero-dependency MIT JavaScript validator and builder for **Payments Canada Standard 005 (CPA-005)** fixed-width **1,464-byte** Electronic Funds Transfer (EFT) direct deposit & vendor payment files.

- **Live 100% Browser-Local Tool (`CSP: connect-src 'none'`, zero file upload)**: https://canada-cpa005-eft.applecore-mcp.workers.dev/
- **License**: MIT (`v1.0.0`, zero external dependencies, Node 20+)

## What It Validates & Builds

- Exact **1,464-byte** physical record framing across Header (`A`), Credit (`C`), Debit (`D`), and Trailer (`Z`) records (up to 6 segments of 240 bytes per logical record + 24-byte control header)
- Canadian **Julian date (`0YYDDD`)** encoding (e.g., `026365` for 2026-12-31)
- **3-digit Financial Institution** (`001` BMO, `002` Scotiabank, `003` RBC, `004` TD, `010` CIBC, etc.) and **5-digit Transit** routing checks + 7–12 digit account validation
- Integer-cent control totals for trailer verification

## Quick Start

```js
import { toCanadianJulianDate, evaluateCpa005Batch, buildCpa005Stream } from './src/engine.js';

console.log(toCanadianJulianDate('2026-12-31')); // "026365"
```

## Run Tests

```bash
npm test
```

## Scope & Honest Boundaries

- Generates standard Payments Canada 1,464-byte CPA-005 test/batch files offline.
- Individual Canadian banks (RBC Express, TD Web Business Banking, BMO Online Banking for Business, CIBC Cash Management) enforce bank-specific Originator IDs, Data Centre codes, and File Creation Numbers (FCN) — always validate a test file in your bank's staging portal before live payroll/AP transmission.
