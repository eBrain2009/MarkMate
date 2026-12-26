import assert from 'node:assert/strict';
import test from 'node:test';
import type { PastPaper } from '../types.ts';
import {
  MAX_EMAIL_PDF_ATTACHMENT_BYTES,
  buildCheckedPaperEmailContent,
  buildMailtoFallbackUrl,
  escapeHtml,
  isValidPdfBase64Payload,
  isValidRecipientEmail,
  normalizeRecipientEmail,
  sanitizeAttachmentFilename,
  sanitizeEmailHeaderValue,
  sanitizeEmailPaperPayload,
  summarizePaperForEmail,
  uint8ArrayToBase64,
} from './resultEmail.ts';

function makeSamplePaper(): PastPaper {
  return {
    id: 'paper-123',
    title: 'Pure Maths <Script> Test',
    board: 'Cambridge CAIE',
    subject: 'Mathematics',
    paperCode: '9709/12',
    session: 'May/June 2024',
    level: 'A-Level',
    ownerId: 'uid_1',
    sharedBy: 'Student Name',
    isCommunityShared: false,
    totalMarks: 75,
    checkCount: 1,
    likeCount: 0,
    commentCount: 0,
    createdAt: '2024-06-01T12:00:00.000Z',
    markSchemeSummary: 'M1 for chain rule\nA1 for <exact> answer',
    pages: [
      {
        pageNumber: 1,
        originalImageUrl: 'https://example.com/p1.png',
        annotatedImageUrl: 'https://example.com/p1-ann.png',
        pageScoreAwarded: 6,
        pageScoreTotal: 8,
        annotations: [
          {
            id: 'a1',
            kind: 'tick',
            markCode: 'M1',
            label: 'Correct derivative <b>step</b>',
            correction: 'Show + C',
            x: 200,
            y: 300,
            tone: 'awarded',
          },
        ],
        criteria: [
          {
            question: 'Q1(a)',
            awardedMarks: 6,
            maxMarks: 8,
            schemePoints: ['M1', 'A1'],
            examinerNote: 'Missing constant of integration',
          },
        ],
      },
    ],
  };
}

test('normalizeRecipientEmail and isValidRecipientEmail validate strictly and block CRLF injection', () => {
  assert.equal(normalizeRecipientEmail('  Student@Example.COM  '), 'student@example.com');
  assert.equal(isValidRecipientEmail('student@example.com'), true);
  assert.equal(isValidRecipientEmail('bad-email'), false);
  assert.equal(isValidRecipientEmail('student@example.com\r\nBcc: evil@attacker.com'), false);
  assert.equal(isValidRecipientEmail('student@example.com\0'), false);
  assert.equal(isValidRecipientEmail(`${'a'.repeat(160)}@example.com`), false);
});

test('sanitizeEmailHeaderValue strips control characters and caps length', () => {
  const cleaned = sanitizeEmailHeaderValue('Hello\r\nBcc: attacker@evil.com\tWorld', 60);
  assert.equal(cleaned, 'Hello Bcc: attacker@evil.com World');
  assert.equal(cleaned.includes('\r'), false);
  assert.equal(cleaned.includes('\n'), false);
  assert.equal(sanitizeEmailHeaderValue('x'.repeat(200), 20).length, 20);
});

test('sanitizeAttachmentFilename enforces safe lowercase .pdf filename', () => {
  assert.equal(
    sanitizeAttachmentFilename('../../My Paper (9709/12)!!\r\n'),
    'my-paper-9709-12.pdf'
  );
  assert.equal(sanitizeAttachmentFilename('report.pdf'), 'report.pdf');
  assert.equal(sanitizeAttachmentFilename('   '), 'markmate-checked-paper.pdf');
});

test('escapeHtml neutralizes HTML special characters', () => {
  assert.equal(
    escapeHtml(`<script>alert("xss") & 'test'</script>`),
    '&lt;script&gt;alert(&quot;xss&quot;) &amp; &#39;test&#39;&lt;/script&gt;'
  );
});

test('isValidPdfBase64Payload accepts real %PDF- payload and rejects non-PDF or oversized data', () => {
  const validPdfBytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
  const validBase64 = uint8ArrayToBase64(validPdfBytes);
  assert.equal(isValidPdfBase64Payload(validBase64), true);

  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(isValidPdfBase64Payload(uint8ArrayToBase64(pngBytes)), false);

  assert.equal(isValidPdfBase64Payload('not-valid-base64!!!'), false);
  assert.equal(isValidPdfBase64Payload(''), false);

  // Exceeding custom tiny cap
  assert.equal(isValidPdfBase64Payload(validBase64, 10), false);
  assert.ok(MAX_EMAIL_PDF_ATTACHMENT_BYTES === 8 * 1024 * 1024);
});

test('buildCheckedPaperEmailContent escapes untrusted HTML fields and builds summary + safe link', () => {
  const paper = makeSamplePaper();
  const sanitized = sanitizeEmailPaperPayload(summarizePaperForEmail(paper));
  assert.ok(sanitized);

  const built = buildCheckedPaperEmailContent({
    paper: sanitized,
    studentName: 'Sara <img>',
    hasPdfAttachment: true,
    appUrl: 'https://markmate.pages.dev',
  });

  assert.match(built.subject, /Checked Paper: 9709\/12/);
  assert.match(built.subject, /6\/8/);
  assert.equal(built.html.includes('<Script>'), false);
  assert.equal(built.html.includes('&lt;Script&gt;'), true);
  assert.equal(built.html.includes('<img>'), false);
  assert.equal(built.html.includes('Sara &lt;img&gt;'), true);
  assert.equal(built.html.includes('&lt;exact&gt;'), true);
  assert.match(built.html, /annotated red-ink PDF report is attached/i);
  assert.match(built.html, /https:\/\/markmate\.pages\.dev\/\?paper=paper-123/);
  assert.match(built.text, /Total Score: 6\/8 \(75%/);
});

test('buildCheckedPaperEmailContent rejects non-http appUrl links', () => {
  const paper = sanitizeEmailPaperPayload(summarizePaperForEmail(makeSamplePaper()));
  assert.ok(paper);
  const built = buildCheckedPaperEmailContent({
    paper,
    appUrl: 'javascript:alert(1)',
  });
  assert.equal(built.html.includes('javascript:'), false);
  assert.equal(built.html.includes('Open Checked Paper in MarkMate'), false);
});

test('buildMailtoFallbackUrl produces properly encoded mailto URI with recipient, subject, and summary', () => {
  const url = buildMailtoFallbackUrl({
    recipientEmail: 'student@example.com',
    paper: makeSamplePaper(),
    studentName: 'Ali',
  });
  assert.ok(url.startsWith('mailto:student%40example.com?subject='));
  assert.match(decodeURIComponent(url), /Checked Paper: 9709\/12/);
  assert.match(decodeURIComponent(url), /Hi Ali,/);
  assert.match(decodeURIComponent(url), /Summary counts: 1 awarded, 0 deducted, 0 guidance notes/);
});
