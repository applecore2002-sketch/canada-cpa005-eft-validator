import test from 'node:test';
import assert from 'node:assert/strict';
import { toJulian0YYDDD, validateCpa005Batch, buildCpa005RecordStream } from '../src/engine.js';
test('CPA-005 Julian date & exact 1464-byte records', () => {
  assert.equal(toJulian0YYDDD('2026-12-31'), '026365');
  assert.equal(toJulian0YYDDD('2027-01-15'), '027015');
  const csv = 'direction,cpa_code,institution_id,transit_number,account_number,amount,due_date,payee_name,reference\nC,200,003,00122,1234567,100.50,2027-01-15,Test Co,R1';
  const b = validateCpa005Batch(csv);
  const s = buildCpa005RecordStream(b.validPayments, b.originator);
  assert.equal(s.allLinesExact1464, true);
  assert.equal(s.recordCount, 3);
});
