export type CheckingStepId = 'scheme' | 'ocr' | 'grade' | 'ink';

export type CheckingStepStatus = 'done' | 'active' | 'pending';

export interface CheckingStepView {
  id: CheckingStepId;
  indexLabel: string;
  label: string;
  detail: string;
  status: CheckingStepStatus;
}

export interface CheckingPagePill {
  pageNumber: number;
  status: CheckingStepStatus;
}

export interface CheckingUiState {
  activeStep: CheckingStepId;
  headline: string;
  subline: string;
  percent: number;
  steps: CheckingStepView[];
  pageStates: CheckingPagePill[];
  isCompositingOnly: boolean;
}

interface StepDef {
  id: CheckingStepId;
  indexLabel: string;
  label: string;
  detail: string;
}

const STEP_DEFS: readonly StepDef[] = [
  {
    id: 'scheme',
    indexLabel: '01.',
    label: 'Mark scheme',
    detail: 'Matching rubric points',
  },
  {
    id: 'ocr',
    indexLabel: '02.',
    label: 'Scan pages',
    detail: 'Reading handwriting & layout',
  },
  {
    id: 'grade',
    indexLabel: '03.',
    label: 'Grade work',
    detail: 'Checking step by step',
  },
  {
    id: 'ink',
    indexLabel: '04.',
    label: 'Red ink',
    detail: 'Drawing ticks, circles & notes',
  },
];

export const EXAMINER_LIVE_TIPS: readonly string[] = [
  'Reading every step of your working — not just the final answer.',
  'Checking method marks (M1), accuracy marks (A1), and units.',
  'Spotting sign slips, missing labels, and rounding errors.',
  'Pinning red-ink comments right next to each question part.',
];

function classifyActiveStep(
  stageText: string | undefined,
  checking: boolean,
  renderingComposite: boolean
): CheckingStepId {
  if (!checking && renderingComposite) return 'ink';
  const normalized = (stageText ?? '').toLowerCase();
  if (
    normalized.includes('drawing') ||
    normalized.includes('compositing') ||
    normalized.includes('saving all') ||
    normalized.includes('saving result') ||
    normalized.includes('saving annotated')
  ) {
    return 'ink';
  }
  if (
    normalized.includes('scanning ocr') ||
    normalized.includes('ocr word') ||
    normalized.includes('reading page')
  ) {
    return 'ocr';
  }
  if (
    normalized.includes('preparing') ||
    normalized.includes('mark scheme') ||
    normalized.includes('marking scheme') ||
    normalized.includes('saving worksheet') ||
    normalized.includes('saving draft')
  ) {
    return 'scheme';
  }
  return 'grade';
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 8;
  return Math.max(6, Math.min(100, Math.round(value)));
}

/**
 * Pure helper translating live Studio checking state into structured UI data
 * for the handwritten examiner overlay.
 */
export function deriveCheckingUiState(input: {
  checking: boolean;
  renderingComposite: boolean;
  stage?: string;
  current?: number;
  total?: number;
  pageNumbers?: number[];
  fallbackPageNumber?: number;
}): CheckingUiState {
  const {
    checking,
    renderingComposite,
    stage,
    current = 0,
    total = 0,
    pageNumbers,
    fallbackPageNumber = 1,
  } = input;

  const isCompositingOnly = !checking && renderingComposite;
  const activeStep = classifyActiveStep(stage, checking, renderingComposite);
  const activeIdx = STEP_DEFS.findIndex((s) => s.id === activeStep);

  const steps: CheckingStepView[] = STEP_DEFS.map((def, idx) => ({
    ...def,
    status:
      idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'pending',
  }));

  const safeTotal = Math.max(0, Math.floor(total));
  const safeCurrent = Math.max(0, Math.min(safeTotal || current, Math.floor(current)));

  let percent = 14;
  if (isCompositingOnly) {
    percent = 84;
  } else if (safeTotal > 0) {
    const ratio = safeCurrent / safeTotal;
    if (activeStep === 'scheme') {
      percent = 10 + ratio * 10;
    } else if (activeStep === 'ocr') {
      percent = 22 + ratio * 28;
    } else if (activeStep === 'grade') {
      percent = 36 + ratio * 46;
    } else {
      const normalized = (stage ?? '').toLowerCase();
      percent = normalized.includes('saving') ? 96 : Math.max(72, 62 + ratio * 30);
    }
  } else {
    percent =
      activeStep === 'scheme'
        ? 18
        : activeStep === 'ocr'
          ? 38
          : activeStep === 'grade'
            ? 64
            : 88;
  }

  const orderedPages =
    pageNumbers && pageNumbers.length > 0
      ? pageNumbers
      : safeTotal > 0
        ? Array.from({ length: safeTotal }, (_, i) => i + 1)
        : [fallbackPageNumber];

  const pageStates: CheckingPagePill[] = orderedPages.map((pageNumber, idx) => {
    if (isCompositingOnly) {
      return { pageNumber, status: 'active' };
    }
    if (safeTotal === 0) {
      return {
        pageNumber,
        status: pageNumber === fallbackPageNumber ? 'active' : 'pending',
      };
    }
    if (idx < safeCurrent) return { pageNumber, status: 'done' };
    if (idx === safeCurrent && safeCurrent < safeTotal) {
      return { pageNumber, status: 'active' };
    }
    if (safeCurrent >= safeTotal && activeStep === 'ink') {
      return { pageNumber, status: 'done' };
    }
    return { pageNumber, status: 'pending' };
  });

  const headline = isCompositingOnly
    ? 'Compositing examiner red ink...'
    : stage?.trim() || 'Checking answers & writing feedback...';

  const subline = isCompositingOnly
    ? 'Applying crisp ticks, circles, and margin annotations onto the page.'
    : safeTotal > 1
      ? `${safeCurrent} of ${safeTotal} pages processed`
      : 'Analyzing question page & preparing red-ink annotations';

  return {
    activeStep,
    headline,
    subline,
    percent: clampPercent(percent),
    steps,
    pageStates,
    isCompositingOnly,
  };
}

export function formatElapsedSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}
