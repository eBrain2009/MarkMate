export type FeedbackScoreTone = 'full' | 'partial' | 'wrong' | 'none';

export interface StructuredFeedback {
  why?: string;
  fix?: string;
  raw: string;
}

/**
 * Classifies a mark score into a consistent semantic color tone for the sidebar:
 * - full: green (all marks awarded)
 * - partial: amber (some marks awarded, some lost)
 * - wrong: red (0 marks awarded out of >0)
 * - none: neutral (ungraded / 0 total)
 */
export function getScoreTone(
  awarded?: number | null,
  total?: number | null
): FeedbackScoreTone {
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) {
    return 'none';
  }
  const safeAwarded =
    typeof awarded === 'number' && Number.isFinite(awarded) ? awarded : 0;
  if (safeAwarded >= total) return 'full';
  if (safeAwarded <= 0) return 'wrong';
  return 'partial';
}

/**
 * Parses examiner feedback formatted as "Why: ...\nFix: ..." into structured lines
 * so the Studio sidebar can present mistakes and fixes cleanly without a wall of text.
 * Falls back gracefully to `{ raw }` for older single-paragraph notes.
 */
export function parseStructuredFeedback(input: string): StructuredFeedback {
  const raw = (input || '').trim();
  if (!raw) return { raw: '' };

  let why: string | undefined;
  let fix: string | undefined;

  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  // Handle inline "Why: ... Fix: ..." on a single line first
  if (lines.length === 1) {
    const inlineMatch = lines[0].match(
      /^(?:why|reason|mistake|issue)\s*[:\-–]\s*(.+?)\s+(?:fix|correct|answer|should be|instead|do this)\s*[:\-–]\s*(.+)$/i
    );
    if (inlineMatch) {
      return {
        why: inlineMatch[1].trim(),
        fix: inlineMatch[2].trim(),
        raw,
      };
    }
  }

  for (const line of lines) {
    const whyMatch = line.match(/^(?:why|reason|mistake|issue)\s*[:\-–]\s*(.+)$/i);
    if (whyMatch && !why) {
      why = whyMatch[1].trim();
      continue;
    }
    const fixMatch = line.match(
      /^(?:fix|correct|answer|should be|instead|do this)\s*[:\-–]\s*(.+)$/i
    );
    if (fixMatch && !fix) {
      fix = fixMatch[1].trim();
    }
  }

  return { why, fix, raw };
}
