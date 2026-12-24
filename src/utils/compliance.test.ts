import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDmcaMailtoHref,
  COPYRIGHT_EMAIL_PLACEHOLDER,
  isValidEmailFormat,
  validateComplianceReportPayload,
} from './compliance.ts';

test('isValidEmailFormat validates email strings cleanly', () => {
  assert.equal(isValidEmailFormat('legal@cambridge.org'), true);
  assert.equal(isValidEmailFormat('bad-email'), false);
  assert.equal(isValidEmailFormat(''), false);
});

test('validateComplianceReportPayload accepts valid paper reports and rejects bad inputs', () => {
  const valid = validateComplianceReportPayload(
    {
      kind: 'paper_report',
      paperId: 'paper-123',
      paperTitle: 'Mathematics 9709/12',
      reason: 'copyright',
      reporterEmail: 'rights@publisher.org',
      note: 'Unauthorized upload of exam booklet.',
    },
    '2026-12-23T12:00:00.000Z'
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.record.reason, 'copyright');
    assert.equal(valid.record.paperId, 'paper-123');
    assert.equal(valid.record.createdAt, '2026-12-23T12:00:00.000Z');
  }

  const invalidReason = validateComplianceReportPayload({
    kind: 'paper_report',
    paperId: 'paper-123',
    reason: 'unknown_reason',
  });
  assert.equal(invalidReason.ok, false);

  const invalidEmail = validateComplianceReportPayload({
    kind: 'paper_report',
    paperId: 'paper-123',
    reason: 'spam',
    reporterEmail: 'not-an-email',
  });
  assert.equal(invalidEmail.ok, false);
});

test('validateComplianceReportPayload enforces required DMCA notice fields', () => {
  const missingFaith = validateComplianceReportPayload({
    kind: 'dmca_takedown',
    claimantName: 'Jane Legal',
    reporterEmail: 'dmca@publisher.org',
    paperUrl: 'https://markmate.app/studio/p-1',
    workDescription: '2024 Physics Question Paper 11',
    goodFaithConfirmed: false,
  });
  assert.equal(missingFaith.ok, false);

  const ok = validateComplianceReportPayload({
    kind: 'dmca_takedown',
    claimantName: 'Jane Legal',
    organization: 'Exam Rights Dept',
    reporterEmail: 'dmca@publisher.org',
    paperUrl: 'https://markmate.app/studio/p-1',
    workDescription: '2024 Physics Question Paper 11',
    goodFaithConfirmed: true,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.record.kind, 'dmca_takedown');
    assert.equal(ok.record.reason, 'copyright');
  }
});

test('buildDmcaMailtoHref builds prefilled mailto with copyright placeholder', () => {
  const href = buildDmcaMailtoHref({
    paperId: 'p-42',
    paperTitle: 'Biology 0610',
    claimantName: 'Rights Counsel',
    reporterEmail: 'legal@example.org',
    description: 'Unauthorized PDF copy',
  });
  assert.ok(href.startsWith(`mailto:${COPYRIGHT_EMAIL_PLACEHOLDER}?subject=`));
  assert.match(href, /Biology%200610/);
  assert.match(href, /Unauthorized%20PDF%20copy/);
});
