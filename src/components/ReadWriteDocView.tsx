import {
  ArrowLeft,
  ChevronDown,
  ClipboardCheck,
  Eraser,
  FileDown,
  FilePlus2,
  Highlighter,
  Loader2,
  Minus,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  Trash2,
  Type,
  Undo2,
  X,
} from './HandIcons';
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { PastPaper } from '../types';
import { MAX_PDF_PAGES, rasterizeImageToPngDataUrl } from '../utils/pdfExtractor';
import { buildAnnotatedPdfBytes, triggerPdfDownload } from '../utils/pdfExport';
import {
  appendStrokePointIfDistinct,
  clampFontSize,
  clearPageHistory,
  commitPageElements,
  computeNormHeight,
  createBlankWorksheetDataUrl,
  createEmptyHistory,
  DEFAULT_TEXT_FORMATTING,
  findElementsHitByEraserSegment,
  getElementBounds,
  getSmoothSvgPath,
  getTextCardRect,
  hexToRgba,
  hitTestSolveElement,
  moveSolveElement,
  NORM_SPACE_WIDTH,
  redoPageHistory,
  renderSolvedPageDataUrl,
  resolveSolveFontCss,
  simplifyStrokePoints,
  SOLVE_COLORS,
  STROKE_PRESETS,
  undoPageHistory,
  wrapSolveTextLines,
  type NormPoint,
  type PageEditHistory,
  type PageGuidePattern,
  type SolveElement,
  type SolveFontFamily,
  type SolvePageItem,
  type SolvingTool,
  type StrokeSolveElement,
  type TextSolveElement,
} from '../utils/solvingEditor';
import type {
  EmbeddedSolvePaperInput,
  SolvingViewHandle,
} from './SolvingView';

interface ReadWriteDocViewProps {
  paper: EmbeddedSolvePaperInput;
  defaultAuthorName?: string;
  onBackToModes: () => void;
  onSwitchToAiCheck: () => void;
  onHasEditsChange?: (hasEdits: boolean) => void;
}

interface EditingTextState {
  pageNumber: number;
  id: string;
  x: number;
  y: number;
  width?: number;
  color: string;
  fontSize: number;
  fontFamily: SolveFontFamily;
  value: string;
}

const DOC_INK_SWATCHES = [
  SOLVE_COLORS[0], // Charcoal Black
  SOLVE_COLORS[1], // Deep Blue
  SOLVE_COLORS[2], // Examiner Red
  SOLVE_COLORS[3], // Emerald Green
  SOLVE_COLORS[4], // Amber / Highlight Gold
];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

let sharedMeasureCanvas: HTMLCanvasElement | null = null;
function createTextMeasurer(
  fontSize: number,
  fontFamily: SolveFontFamily = 'sans'
): ((sample: string) => number) | undefined {
  if (typeof document === 'undefined') return undefined;
  if (!sharedMeasureCanvas) {
    sharedMeasureCanvas = document.createElement('canvas');
  }
  const ctx = sharedMeasureCanvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.font = `500 ${fontSize}px ${resolveSolveFontCss(fontFamily)}`;
  return (sample: string) => ctx.measureText(sample).width;
}

function renderSvgElement(el: SolveElement) {
  switch (el.kind) {
    case 'pen':
    case 'highlighter': {
      return (
        <path
          d={getSmoothSvgPath(el.points)}
          fill="none"
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeOpacity={el.opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }
    case 'line':
      return (
        <line
          x1={el.x1}
          y1={el.y1}
          x2={el.x2}
          y2={el.y2}
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinecap="round"
        />
      );
    case 'arrow':
      return (
        <line
          x1={el.x1}
          y1={el.y1}
          x2={el.x2}
          y2={el.y2}
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinecap="round"
        />
      );
    case 'rect':
      return (
        <rect
          x={Math.min(el.x1, el.x2)}
          y={Math.min(el.y1, el.y2)}
          width={Math.abs(el.x2 - el.x1)}
          height={Math.abs(el.y2 - el.y1)}
          fill="none"
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'circle':
      return (
        <ellipse
          cx={(el.x1 + el.x2) / 2}
          cy={(el.y1 + el.y2) / 2}
          rx={Math.max(1, Math.abs(el.x2 - el.x1) / 2)}
          ry={Math.max(1, Math.abs(el.y2 - el.y1) / 2)}
          fill="none"
          stroke={el.color}
          strokeWidth={el.strokeWidth}
        />
      );
    case 'text': {
      const wrapLimit = el.width
        ? Math.max(48, el.width - 8)
        : Math.max(120, NORM_SPACE_WIDTH - el.x - 16);
      const measurer = createTextMeasurer(el.fontSize, el.fontFamily ?? 'sans');
      const lines = wrapSolveTextLines(
        el.text,
        wrapLimit,
        el.fontSize,
        el.fontFamily ?? 'sans',
        el.fontWeight ?? 'normal',
        measurer
      );
      const card =
        el.boxStyle === 'card' || el.boxStyle === 'tinted'
          ? getTextCardRect({ ...el, text: lines.join('\n') }, measurer)
          : null;
      return (
        <g>
          {card && (
            <rect
              x={card.x}
              y={card.y}
              width={card.width}
              height={card.height}
              rx={8}
              fill={el.boxStyle === 'tinted' ? hexToRgba(el.color, 0.08) : 'none'}
              stroke={
                el.boxStyle === 'card'
                  ? 'rgba(100, 116, 139, 0.6)'
                  : hexToRgba(el.color, 0.35)
              }
              strokeWidth={1.3}
            />
          )}
          <text
            x={el.x}
            y={el.y}
            fill={el.color}
            fontSize={el.fontSize}
            fontWeight={el.fontWeight === 'bold' ? 700 : 500}
            fontStyle={el.fontStyle === 'italic' ? 'italic' : 'normal'}
            dominantBaseline="hanging"
            style={{ fontFamily: resolveSolveFontCss(el.fontFamily ?? 'sans') }}
          >
            {lines.map((line, idx) => (
              <tspan
                key={`${el.id}-${idx}`}
                x={el.x}
                dy={idx === 0 ? 0 : el.fontSize * 1.28}
              >
                {line || ' '}
              </tspan>
            ))}
          </text>
        </g>
      );
    }
  }
}

interface PageSheetProps {
  page: SolvePageItem;
  totalPages: number;
  elements: SolveElement[];
  activeTool: SolvingTool;
  activeColor: string;
  strokeWidth: number;
  highlighterWidth: number;
  fontSize: number;
  fontFamily: SolveFontFamily;
  zoomPct: number;
  penOnly: boolean;
  editingText: EditingTextState | null;
  selectedId: string | null;
  onActivatePage: (pageNumber: number) => void;
  onCommitElements: (pageNumber: number, nextElements: SolveElement[]) => void;
  onSelectElement: (pageNumber: number, id: string | null) => void;
  onStartEditText: (state: EditingTextState) => void;
  onChangeEditingText: (value: string) => void;
  onCommitEditText: () => void;
  onCancelEditText: () => void;
  registerPageRef: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const ReadWritePageSheet = memo(function ReadWritePageSheet({
  page,
  totalPages,
  elements,
  activeTool,
  activeColor,
  strokeWidth,
  highlighterWidth,
  fontSize,
  fontFamily,
  zoomPct,
  penOnly,
  editingText,
  selectedId,
  onActivatePage,
  onCommitElements,
  onSelectElement,
  onStartEditText,
  onChangeEditingText,
  onCommitEditText,
  onCancelEditText,
  registerPageRef,
}: PageSheetProps) {
  const normHeight = useMemo(
    () => computeNormHeight(page.width, page.height),
    [page.width, page.height]
  );

  const svgRef = useRef<SVGSVGElement | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const [svgWidthPx, setSvgWidthPx] = useState(760);

  // Live in-flight gesture state (renders smoothly via rAF batching without committing history per frame)
  const [draftStroke, setDraftStroke] = useState<StrokeSolveElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const gestureRef = useRef<
    | { kind: 'stroke'; data: StrokeSolveElement }
    | { kind: 'erase'; lastPt: NormPoint; erasedIds: Set<string> }
    | { kind: 'move'; id: string; startPt: NormPoint; origElements: SolveElement[] }
    | null
  >(null);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  const isEditingOnPage = editingText?.pageNumber === page.pageNumber;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const sync = () => {
      if (svg.clientWidth > 0) setSvgWidthPx(svg.clientWidth);
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(sync);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [zoomPct]);

  useEffect(() => {
    if (isEditingOnPage && textAreaRef.current) {
      textAreaRef.current.focus();
      const len = textAreaRef.current.value.length;
      textAreaRef.current.setSelectionRange(len, len);
    }
  }, [isEditingOnPage, editingText?.id]);

  const liveScale = svgWidthPx / NORM_SPACE_WIDTH;

  useLayoutEffect(() => {
    const ta = textAreaRef.current;
    if (!ta || !isEditingOnPage || !editingText) return;
    const pxFont = Math.max(10, editingText.fontSize * liveScale);
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(Math.ceil(pxFont * 1.45), ta.scrollHeight)}px`;
  }, [isEditingOnPage, editingText?.value, editingText?.fontSize, liveScale]);

  const toNorm = useCallback(
    (clientX: number, clientY: number): NormPoint | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return {
        x: Math.max(
          0,
          Math.min(NORM_SPACE_WIDTH, ((clientX - rect.left) / rect.width) * NORM_SPACE_WIDTH)
        ),
        y: Math.max(
          0,
          Math.min(normHeight, ((clientY - rect.top) / rect.height) * normHeight)
        ),
      };
    },
    [normHeight]
  );

  function handlePointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // Palm rejection: when Pen Only is enabled, let finger touches scroll the PDF naturally
    if (penOnly && e.pointerType === 'touch' && activeTool !== 'select') return;
    onActivatePage(page.pageNumber);

    const pt = toNorm(e.clientX, e.clientY);
    if (!pt) return;

    if (editingText) {
      onCommitEditText();
    }

    if (activeTool === 'text') {
      e.preventDefault();
      const hit = hitTestSolveElement(elements, pt, 14);
      if (hit && hit.kind === 'text') {
        onStartEditText({
          pageNumber: page.pageNumber,
          id: hit.id,
          x: hit.x,
          y: hit.y,
          width: hit.width,
          color: hit.color,
          fontSize: hit.fontSize,
          fontFamily: hit.fontFamily ?? 'sans',
          value: hit.text,
        });
        return;
      }
      onStartEditText({
        pageNumber: page.pageNumber,
        id: makeId('txt'),
        x: Math.max(16, Math.min(NORM_SPACE_WIDTH - 160, pt.x)),
        y: Math.max(16, Math.min(normHeight - 40, pt.y)),
        color: activeColor,
        fontSize,
        fontFamily,
        value: '',
      });
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (activeTool === 'select') {
      const hit = hitTestSolveElement(elements, pt, 16);
      if (hit) {
        onSelectElement(page.pageNumber, hit.id);
        gestureRef.current = {
          kind: 'move',
          id: hit.id,
          startPt: pt,
          origElements: elements,
        };
      } else {
        onSelectElement(page.pageNumber, null);
      }
      return;
    }

    onSelectElement(page.pageNumber, null);

    if (activeTool === 'eraser') {
      const hits = findElementsHitByEraserSegment(elements, pt, pt, 24);
      const erasedIds = new Set(hits);
      gestureRef.current = { kind: 'erase', lastPt: pt, erasedIds };
      if (hits.length > 0) {
        onCommitElements(
          page.pageNumber,
          elements.filter((el) => !erasedIds.has(el.id))
        );
      }
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      const isHi = activeTool === 'highlighter';
      const stroke: StrokeSolveElement = {
        id: makeId(isHi ? 'hl' : 'pen'),
        kind: activeTool,
        color: activeColor,
        strokeWidth: isHi ? highlighterWidth : strokeWidth,
        opacity: isHi ? 0.34 : 1,
        points: [pt],
      };
      gestureRef.current = { kind: 'stroke', data: stroke };
      setDraftStroke({ ...stroke, points: [...stroke.points] });
    }
  }

  function handlePointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const gesture = gestureRef.current;
    if (!gesture) return;
    if (penOnly && e.pointerType === 'touch') return;

    if (gesture.kind === 'stroke') {
      const nativeEvt = e.nativeEvent as PointerEvent & {
        getCoalescedEvents?: () => PointerEvent[];
      };
      const samples =
        typeof nativeEvt.getCoalescedEvents === 'function'
          ? nativeEvt.getCoalescedEvents()
          : [];
      let added = false;
      if (samples.length > 0) {
        for (const s of samples) {
          const sp = toNorm(s.clientX, s.clientY);
          if (sp && appendStrokePointIfDistinct(gesture.data.points, sp, 0.45)) {
            added = true;
          }
        }
      } else {
        const pt = toNorm(e.clientX, e.clientY);
        if (pt && appendStrokePointIfDistinct(gesture.data.points, pt, 0.45)) {
          added = true;
        }
      }

      if (added && rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(() => {
          rafIdRef.current = null;
          if (gestureRef.current?.kind === 'stroke') {
            setDraftStroke({
              ...gestureRef.current.data,
              points: [...gestureRef.current.data.points],
            });
          }
        });
      }
      return;
    }

    const pt = toNorm(e.clientX, e.clientY);
    if (!pt) return;

    if (gesture.kind === 'erase') {
      const hits = findElementsHitByEraserSegment(
        elements,
        gesture.lastPt,
        pt,
        28
      );
      gesture.lastPt = pt;
      const newlyHit = hits.filter((id) => !gesture.erasedIds.has(id));
      if (newlyHit.length > 0) {
        for (const id of newlyHit) gesture.erasedIds.add(id);
        onCommitElements(
          page.pageNumber,
          elements.filter((el) => !gesture.erasedIds.has(el.id))
        );
      }
      return;
    }

    if (gesture.kind === 'move') {
      const dx = pt.x - gesture.startPt.x;
      const dy = pt.y - gesture.startPt.y;
      if (Math.hypot(dx, dy) < 1.5) return;
      onCommitElements(
        page.pageNumber,
        gesture.origElements.map((el) =>
          el.id === gesture.id ? moveSolveElement(el, dx, dy) : el
        )
      );
    }
  }

  function finishGesture(e: ReactPointerEvent<SVGSVGElement>) {
    const gesture = gestureRef.current;
    if (!gesture) return;
    gestureRef.current = null;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (gesture.kind === 'stroke') {
      const pt = toNorm(e.clientX, e.clientY);
      if (pt) appendStrokePointIfDistinct(gesture.data.points, pt, 0.45);
      const finished: StrokeSolveElement = {
        ...gesture.data,
        points: simplifyStrokePoints(gesture.data.points, 0.8),
      };
      setDraftStroke(null);
      onCommitElements(page.pageNumber, [...elements, finished]);
    }
  }

  function handleDoubleClick(e: React.MouseEvent<SVGSVGElement>) {
    if (activeTool !== 'select') return;
    const pt = toNorm(e.clientX, e.clientY);
    if (!pt) return;
    const hit = hitTestSolveElement(elements, pt, 16);
    if (hit && hit.kind === 'text') {
      onSelectElement(page.pageNumber, null);
      onStartEditText({
        pageNumber: page.pageNumber,
        id: hit.id,
        x: hit.x,
        y: hit.y,
        width: hit.width,
        color: hit.color,
        fontSize: hit.fontSize,
        fontFamily: hit.fontFamily ?? 'sans',
        value: hit.text,
      });
    }
  }

  const widthCss =
    zoomPct === 100 ? 'min(100%, 820px)' : `${Math.round((820 * zoomPct) / 100)}px`;

  return (
    <div
      ref={(el) => registerPageRef(page.pageNumber, el)}
      data-page-number={page.pageNumber}
      className="flex flex-col items-center gap-1.5 w-full"
    >
      <div
        className="flex items-center justify-between px-1 text-[11px] font-medium text-slate-500"
        style={{ width: widthCss, maxWidth: zoomPct <= 100 ? '100%' : 'none' }}
      >
        <span className="font-mono tabular-nums">
          Page {page.pageNumber} of {totalPages}
        </span>
        {elements.length > 0 && (
          <span className="font-mono tabular-nums text-blue-800">
            {elements.length} {elements.length === 1 ? 'note' : 'notes'}
          </span>
        )}
      </div>

      <div
        className="relative bg-white border border-slate-200/90 paper-sheet-shadow select-none shrink-0 overflow-hidden rounded-[4px]"
        style={{
          width: widthCss,
          maxWidth: zoomPct <= 100 ? '100%' : 'none',
        }}
      >
        <img
          src={page.imageDataUrl}
          alt={`Page ${page.pageNumber}`}
          loading={page.pageNumber <= 3 ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          className="block w-full h-auto pointer-events-none select-none bg-white"
        />

        {page.guide === 'lined' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                'repeating-linear-gradient(to bottom, transparent, transparent 35px, rgba(148, 163, 184, 0.25) 35px, rgba(148, 163, 184, 0.25) 36px)',
            }}
          />
        )}
        {page.guide === 'grid' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(148, 163, 184, 0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.22) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          />
        )}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${NORM_SPACE_WIDTH} ${normHeight}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishGesture}
          onPointerCancel={finishGesture}
          onDoubleClick={handleDoubleClick}
          className={`absolute inset-0 h-full w-full select-none ${
            activeTool === 'select'
              ? 'cursor-default touch-auto'
              : penOnly
                ? activeTool === 'text'
                  ? 'cursor-text touch-pan-y'
                  : 'cursor-crosshair touch-pan-y'
                : activeTool === 'text'
                  ? 'cursor-text touch-none'
                  : 'cursor-crosshair touch-none'
          }`}
        >
          {elements.map((el) => {
            if (isEditingOnPage && editingText?.id === el.id) return null;
            const isSelected = activeTool === 'select' && selectedId === el.id;
            const bounds = isSelected ? getElementBounds(el) : null;
            return (
              <g key={el.id} pointerEvents="none">
                {renderSvgElement(el)}
                {bounds && (
                  <rect
                    x={bounds.x1}
                    y={bounds.y1}
                    width={Math.max(8, bounds.x2 - bounds.x1)}
                    height={Math.max(8, bounds.y2 - bounds.y1)}
                    rx={4}
                    fill="none"
                    stroke="#1d4ed8"
                    strokeWidth={1.4}
                    strokeDasharray="5 3"
                  />
                )}
              </g>
            );
          })}
          {draftStroke && (
            <g pointerEvents="none">{renderSvgElement(draftStroke)}</g>
          )}
        </svg>

        {isEditingOnPage && editingText && (
          <div
            data-rw-text-editor="true"
            className="absolute z-20"
            style={{
              left: `${(editingText.x / NORM_SPACE_WIDTH) * 100}%`,
              top: `${(editingText.y / normHeight) * 100}%`,
              maxWidth: `calc(${((NORM_SPACE_WIDTH - editingText.x - 16) / NORM_SPACE_WIDTH) * 100}%)`,
            }}
          >
            <textarea
              ref={textAreaRef}
              aria-label={`Text note on page ${page.pageNumber}`}
              value={editingText.value}
              onChange={(e) => onChangeEditingText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  onCommitEditText();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelEditText();
                }
              }}
              onBlur={(e) => {
                const next = e.relatedTarget as HTMLElement | null;
                if (next?.closest('[role="toolbar"]')) return;
                onCommitEditText();
              }}
              placeholder="Type a note..."
              className="min-w-[140px] resize-none overflow-hidden rounded-md border border-blue-700/60 bg-white/85 px-2 py-1 text-slate-900 shadow-xs focus:border-blue-800 focus:outline-none"
              style={{
                color: editingText.color,
                fontFamily: resolveSolveFontCss(editingText.fontFamily),
                fontSize: `${Math.max(svgWidthPx < 520 ? 16 : 11, editingText.fontSize * liveScale)}px`,
                lineHeight: 1.28,
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
});

export const ReadWriteDocView = forwardRef<
  SolvingViewHandle,
  ReadWriteDocViewProps
>(function ReadWriteDocView(
  {
    paper,
    defaultAuthorName,
    onBackToModes,
    onSwitchToAiCheck,
    onHasEditsChange,
  },
  ref
) {
  const [pages, setPages] = useState<SolvePageItem[]>(paper.pages);
  const [histories, setHistories] = useState<Record<number, PageEditHistory>>(
    {}
  );
  const [activePageNum, setActivePageNum] = useState<number>(1);
  const [visiblePageNum, setVisiblePageNum] = useState<number>(1);

  // Simple Google Docs-like editing tools
  const [activeTool, setActiveTool] = useState<SolvingTool>('select');
  const [activeColor, setActiveColor] = useState<string>(SOLVE_COLORS[1].hex);
  const [strokePreset, setStrokePreset] = useState<'thin' | 'medium' | 'thick'>(
    'medium'
  );
  const [fontSize, setFontSize] = useState<number>(DEFAULT_TEXT_FORMATTING.fontSize);
  const [fontFamily, setFontFamily] = useState<SolveFontFamily>('sans');
  const [guidePattern, setGuidePattern] = useState<PageGuidePattern>('none');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [penOnly, setPenOnly] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('markmate_pen_only_v1') === '1';
    } catch {
      return false;
    }
  });
  const [showMobileOptions, setShowMobileOptions] = useState<boolean>(false);

  function handleTogglePenOnly() {
    setPenOnly((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('markmate_pen_only_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      setNotice(
        next
          ? 'Pen-only mode on: rest your palm and scroll with your finger while drawing with a stylus.'
          : 'Touch drawing enabled: draw with finger or stylus.'
      );
      return next;
    });
  }

  const [selectedRef, setSelectedRef] = useState<{
    pageNumber: number;
    id: string;
  } | null>(null);
  const [editingText, setEditingText] = useState<EditingTextState | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const initialPageCountRef = useRef(paper.pages.length);
  const syncedKeyRef = useRef(paper.paperKey);

  useEffect(() => {
    if (syncedKeyRef.current === paper.paperKey) return;
    syncedKeyRef.current = paper.paperKey;
    initialPageCountRef.current = paper.pages.length;
    setPages(paper.pages);
    setHistories({});
    setActivePageNum(1);
    setVisiblePageNum(1);
    setSelectedRef(null);
    setEditingText(null);
    setGuidePattern('none');
    setNotice(null);
    setErrorMsg(null);
  }, [paper]);

  const activePresetObj = useMemo(
    () =>
      STROKE_PRESETS.find((p) => p.id === strokePreset) ?? STROKE_PRESETS[1],
    [strokePreset]
  );

  const editedPageCount = useMemo(
    () =>
      pages.filter(
        (p) =>
          (histories[p.pageNumber]?.present.length ?? 0) > 0 ||
          p.guide !== 'none'
      ).length,
    [pages, histories]
  );

  useEffect(() => {
    onHasEditsChange?.(
      editedPageCount > 0 || pages.length !== initialPageCountRef.current
    );
  }, [editedPageCount, pages.length, onHasEditsChange]);

  // Track which page is currently centered in the viewport as user scrolls continuously
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        let bestPage = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const pNum = Number(
              (entry.target as HTMLElement).dataset.pageNumber
            );
            if (Number.isFinite(pNum)) {
              bestRatio = entry.intersectionRatio;
              bestPage = pNum;
            }
          }
        }
        if (bestPage > 0) setVisiblePageNum(bestPage);
      },
      { threshold: [0.15, 0.35, 0.6] }
    );

    pageElsRef.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [pages.length]);

  const registerPageRef = useCallback(
    (pageNumber: number, el: HTMLDivElement | null) => {
      if (el) {
        pageElsRef.current.set(pageNumber, el);
      } else {
        pageElsRef.current.delete(pageNumber);
      }
    },
    []
  );

  const handleCommitElements = useCallback(
    (pageNumber: number, nextElements: SolveElement[]) => {
      setActivePageNum(pageNumber);
      setHistories((prev) => ({
        ...prev,
        [pageNumber]: commitPageElements(prev[pageNumber], nextElements),
      }));
    },
    []
  );

  const handleSelectElement = useCallback(
    (pageNumber: number, id: string | null) => {
      setActivePageNum(pageNumber);
      setSelectedRef(id ? { pageNumber, id } : null);
    },
    []
  );

  const commitActiveTextEditor = useCallback(() => {
    if (!editingText) return;
    const targetPage = editingText.pageNumber;
    const currentList = histories[targetPage]?.present ?? [];
    const trimmed = editingText.value.trim();
    const exists = currentList.some((el) => el.id === editingText.id);

    if (!trimmed) {
      if (exists) {
        handleCommitElements(
          targetPage,
          currentList.filter((el) => el.id !== editingText.id)
        );
      }
      setEditingText(null);
      return;
    }

    const updated: TextSolveElement = {
      id: editingText.id,
      kind: 'text',
      color: editingText.color,
      fontSize: editingText.fontSize,
      fontFamily: editingText.fontFamily,
      fontWeight: 'normal',
      fontStyle: 'normal',
      boxStyle: 'plain',
      x: editingText.x,
      y: editingText.y,
      ...(editingText.width ? { width: editingText.width } : {}),
      text: editingText.value.replace(/\s+$/, ''),
    };

    if (exists) {
      handleCommitElements(
        targetPage,
        currentList.map((el) => (el.id === editingText.id ? updated : el))
      );
    } else {
      handleCommitElements(targetPage, [...currentList, updated]);
    }
    setEditingText(null);
  }, [editingText, histories, handleCommitElements]);

  const targetHistoryPage =
    histories[activePageNum]?.past.length ||
    histories[activePageNum]?.future.length
      ? activePageNum
      : visiblePageNum;
  const activeHistory = histories[targetHistoryPage] ?? createEmptyHistory();

  const handleUndo = useCallback(() => {
    setSelectedRef(null);
    setHistories((prev) => {
      const h = prev[targetHistoryPage];
      if (!h || h.past.length === 0) return prev;
      return { ...prev, [targetHistoryPage]: undoPageHistory(h) };
    });
  }, [targetHistoryPage]);

  const handleRedo = useCallback(() => {
    setSelectedRef(null);
    setHistories((prev) => {
      const h = prev[targetHistoryPage];
      if (!h || h.future.length === 0) return prev;
      return { ...prev, [targetHistoryPage]: redoPageHistory(h) };
    });
  }, [targetHistoryPage]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedRef) return;
    const list = histories[selectedRef.pageNumber]?.present ?? [];
    handleCommitElements(
      selectedRef.pageNumber,
      list.filter((el) => el.id !== selectedRef.id)
    );
    setSelectedRef(null);
  }, [selectedRef, histories, handleCommitElements]);

  const handleClearCurrentPage = useCallback(() => {
    const pNum = visiblePageNum;
    const list = histories[pNum]?.present ?? [];
    if (list.length === 0) return;
    setSelectedRef(null);
    setHistories((prev) => ({
      ...prev,
      [pNum]: clearPageHistory(prev[pNum]),
    }));
  }, [visiblePageNum, histories]);

  // Apply paper ruling pattern cleanly across all pages
  function handleChangeGuide(nextGuide: PageGuidePattern) {
    setGuidePattern(nextGuide);
    setPages((prev) => prev.map((p) => ({ ...p, guide: nextGuide })));
  }

  function handleJumpToPage(pageNumber: number) {
    const el = pageElsRef.current.get(pageNumber);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setVisiblePageNum(pageNumber);
      setActivePageNum(pageNumber);
    }
  }

  function handleAddBlankPage() {
    if (pages.length >= MAX_PDF_PAGES) {
      setErrorMsg(`Maximum ${MAX_PDF_PAGES} pages per document reached.`);
      return;
    }
    const blank = createBlankWorksheetDataUrl(
      guidePattern === 'none' ? 'lined' : guidePattern
    );
    const nextNum = pages.length + 1;
    setPages((prev) => [
      ...prev,
      {
        pageNumber: nextNum,
        imageDataUrl: blank.imageDataUrl,
        width: blank.width,
        height: blank.height,
        guide: 'none',
      },
    ]);
    setNotice(`Added blank page ${nextNum}. Scroll down to write on it.`);
    setTimeout(() => {
      pageElsRef.current
        .get(nextNum)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }

  const buildFlattenedPages = useCallback(
    async (compressForFirestore: boolean) => {
      const output: Array<{ pageNumber: number; originalImageUrl: string }> =
        [];
      for (const page of pages) {
        const elements = histories[page.pageNumber]?.present ?? [];
        if (elements.length === 0 && page.guide === 'none') {
          let imgUrl = page.imageDataUrl;
          if (!imgUrl.startsWith('data:image/')) {
            imgUrl = await rasterizeImageToPngDataUrl(imgUrl, 1000);
          }
          output.push({
            pageNumber: page.pageNumber,
            originalImageUrl: imgUrl,
          });
        } else {
          const rendered = await renderSolvedPageDataUrl({
            imageDataUrl: page.imageDataUrl,
            elements,
            guide: page.guide,
            targetWidth: compressForFirestore ? 980 : 1200,
            compressForFirestore,
          });
          output.push({
            pageNumber: page.pageNumber,
            originalImageUrl: rendered,
          });
        }
      }
      return output;
    },
    [pages, histories]
  );

  useImperativeHandle(ref, () => ({
    hasUnsavedEdits: () => {
      const added = pages.length !== initialPageCountRef.current;
      return (
        editedPageCount > 0 ||
        added ||
        Boolean(editingText && editingText.value.trim().length > 0)
      );
    },
    commitTextEditor: () => {
      if (editingText) commitActiveTextEditor();
    },
    exportFlattenedPages: async (compressForFirestore: boolean) => {
      if (editingText) commitActiveTextEditor();
      return buildFlattenedPages(compressForFirestore);
    },
    clearEdits: () => {
      setHistories({});
      setSelectedRef(null);
      setEditingText(null);
      initialPageCountRef.current = pages.length;
    },
  }));

  // Clean keyboard shortcuts (Undo/Redo/Delete/Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingText) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedRef
      ) {
        e.preventDefault();
        handleDeleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingText, selectedRef, handleUndo, handleRedo, handleDeleteSelected]);

  async function handleDownloadPdf() {
    if (editingText) commitActiveTextEditor();
    setErrorMsg(null);
    setNotice(null);
    setExportingPdf(true);
    try {
      const renderedPages = await buildFlattenedPages(false);
      const exportPaper: PastPaper = {
        id: 'read-write-export',
        title: paper.title,
        board: paper.board,
        subject: paper.subject,
        paperCode: paper.paperCode,
        session: paper.session,
        level: paper.level,
        sharedBy: defaultAuthorName || 'MarkMate Member',
        isCommunityShared: false,
        createdAt: new Date().toISOString(),
        totalMarks: paper.totalMarks,
        checkCount: 0,
        pages: renderedPages.map((rp) => ({
          pageNumber: rp.pageNumber,
          originalImageUrl: rp.originalImageUrl,
          annotations: [],
          criteria: [],
        })),
      };
      const bytes = await buildAnnotatedPdfBytes({
        paper: exportPaper,
        rasterizeFallback: (url) => rasterizeImageToPngDataUrl(url, 1100),
        documentKind: 'solved',
      });
      const slug = (paper.title || 'past-paper')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      triggerPdfDownload(bytes, `${slug || 'past-paper'}-notes.pdf`);
      setNotice(`Downloaded ${renderedPages.length}-page PDF with your notes.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not export PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  return (
    <section aria-label="Read and write editor" className="space-y-3">
      {/* Sticky Paper-and-Ink Editing Bar (larger touch targets on phone & tablet) */}
      <div className="sticky top-12 lg:top-[5.75rem] z-20 space-y-2">
        <div
          role="toolbar"
          aria-label="Document editing tools"
          className="paper-card rounded-2xl px-2 py-1.5 sm:px-2.5 touch-manipulation"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
            {/* Left: Back + Undo/Redo */}
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (editingText) commitActiveTextEditor();
                  onBackToModes();
                }}
                className="inline-flex h-[34px] min-w-[34px] sm:h-8 sm:min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 sm:px-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap touch-manipulation"
                title="Back to Read & Write / AI Check"
              >
                <ArrowLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Modes</span>
              </button>

              <span aria-hidden="true" className="mx-0.5 sm:mx-1 h-4 w-px bg-slate-200" />

              <button
                type="button"
                onClick={handleUndo}
                disabled={activeHistory.past.length === 0}
                aria-label="Undo"
                title="Undo (Ctrl+Z)"
                className="inline-flex h-[34px] w-[34px] sm:h-8 sm:w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 transition-colors touch-manipulation"
              >
                <Undo2 className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={activeHistory.future.length === 0}
                aria-label="Redo"
                title="Redo (Ctrl+Y)"
                className="inline-flex h-[34px] w-[34px] sm:h-8 sm:w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 transition-colors touch-manipulation"
              >
                <Redo2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Center: Core Simple Tools + Color + Font/Size + Zoom + Pen Only */}
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <div className="studio-toolbar-track inline-flex items-center gap-0.5 rounded-xl bg-slate-100 p-0.5 ring-1 ring-inset ring-slate-200/70">
                {(
                  [
                    { id: 'select', label: 'Select', icon: MousePointer2 },
                    { id: 'pen', label: 'Pen', icon: PenTool },
                    { id: 'highlighter', label: 'Highlight', icon: Highlighter },
                    { id: 'text', label: 'Text', icon: Type },
                    { id: 'eraser', label: 'Erase', icon: Eraser },
                  ] as const
                ).map((tool) => {
                  const Icon = tool.icon;
                  const active = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      aria-label={tool.label}
                      aria-pressed={active}
                      title={tool.label}
                      onClick={() => {
                        if (editingText) commitActiveTextEditor();
                        setActiveTool(tool.id);
                        if (tool.id !== 'select') setSelectedRef(null);
                      }}
                      className={`inline-flex h-[32px] min-w-[32px] sm:h-7 sm:min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 sm:px-2 text-xs font-semibold transition-all whitespace-nowrap touch-manipulation ${
                        active
                          ? 'bg-white text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.12)]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                      <span className="hidden 2xl:inline">{tool.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Mobile Compact Color & Zoom Drawer Trigger */}
              <button
                type="button"
                onClick={() => setShowMobileOptions((prev) => !prev)}
                aria-expanded={showMobileOptions}
                aria-label="Ink color and zoom options"
                title="Color & zoom"
                className="sm:hidden inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-slate-200 bg-white touch-manipulation"
              >
                <span
                  aria-hidden="true"
                  className="h-4 w-4 rounded-full ring-2 ring-slate-900/20 dark:ring-white/30"
                  style={{ backgroundColor: activeColor }}
                />
              </button>

              {/* Minimal Color Dots (Tablet & Desktop) */}
              <div
                role="group"
                aria-label="Ink and text color"
                className="hidden sm:inline-flex items-center gap-1.5 px-1"
              >
                {DOC_INK_SWATCHES.map((swatch) => {
                  const active = activeColor === swatch.hex;
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      aria-label={swatch.label}
                      aria-pressed={active}
                      title={swatch.label}
                      onClick={() => {
                        setActiveColor(swatch.hex);
                        if (editingText) {
                          setEditingText({ ...editingText, color: swatch.hex });
                        }
                      }}
                      className={`h-5 w-5 rounded-full transition-transform touch-manipulation ${
                        active
                          ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-1 scale-105'
                          : 'ring-1 ring-slate-300/80 hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
              </div>

              {/* Palm Rejection / Stylus-Only Toggle */}
              <button
                type="button"
                data-testid="pen-only-toggle"
                onClick={handleTogglePenOnly}
                aria-pressed={penOnly}
                title={
                  penOnly
                    ? 'Pen-only mode ON (palm scrolls, stylus draws)'
                    : 'Turn on Pen-only mode for stylus palm rejection'
                }
                className={`inline-flex h-[38px] sm:h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 touch-manipulation ${
                  penOnly
                    ? 'paper-btn-ink'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <PenTool className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline">Pen Only</span>
              </button>

            {/* Context Control: Font size for Text, Stroke thickness for Pen/Highlighter */}
            {activeTool === 'text' ? (
              <div className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-1">
                <div className="relative">
                  <select
                    aria-label="Font family"
                    value={fontFamily}
                    onChange={(e) => {
                      const next = e.target.value as SolveFontFamily;
                      setFontFamily(next);
                      if (editingText) {
                        setEditingText({ ...editingText, fontFamily: next });
                      }
                    }}
                    className="h-6.5 appearance-none bg-transparent pl-1.5 pr-5 text-xs font-medium text-slate-700 focus:outline-none"
                  >
                    <option value="sans">Sans</option>
                    <option value="serif">Serif</option>
                    <option value="mono">Mono</option>
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-0.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                </div>
                <span aria-hidden="true" className="h-4 w-px bg-slate-200 mx-0.5" />
                <button
                  type="button"
                  aria-label="Decrease font size"
                  onClick={() => {
                    const next = clampFontSize(fontSize - 2);
                    setFontSize(next);
                    if (editingText) {
                      setEditingText({ ...editingText, fontSize: next });
                    }
                  }}
                  className="inline-flex h-6.5 w-6.5 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
                >
                  <Minus className="h-3 w-3" aria-hidden="true" />
                </button>
                <span className="min-w-[26px] text-center font-mono text-xs tabular-nums text-slate-800">
                  {fontSize}
                </span>
                <button
                  type="button"
                  aria-label="Increase font size"
                  onClick={() => {
                    const next = clampFontSize(fontSize + 2);
                    setFontSize(next);
                    if (editingText) {
                      setEditingText({ ...editingText, fontSize: next });
                    }
                  }}
                  className="inline-flex h-6.5 w-6.5 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            ) : activeTool === 'pen' || activeTool === 'highlighter' ? (
              <div className="relative">
                <select
                  aria-label="Stroke thickness"
                  value={strokePreset}
                  onChange={(e) =>
                    setStrokePreset(
                      e.target.value as 'thin' | 'medium' | 'thick'
                    )
                  }
                  className="h-8 appearance-none rounded-lg border border-slate-200 bg-white pl-2.5 pr-6 text-xs font-medium text-slate-700 focus:outline-none"
                >
                  <option value="thin">Thin</option>
                  <option value="medium">Medium</option>
                  <option value="thick">Thick</option>
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
              </div>
            ) : null}

            {/* Zoom Controls (Tablet & Desktop) */}
            <div className="hidden sm:inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-0.5">
              <button
                type="button"
                aria-label="Zoom out"
                disabled={zoomPct <= 60}
                onClick={() => setZoomPct((z) => Math.max(60, z - 15))}
                className="inline-flex h-6.5 w-6.5 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setZoomPct(100)}
                title="Reset zoom"
                className="min-w-[42px] h-6.5 rounded px-1 font-mono text-xs font-medium tabular-nums text-slate-700 hover:bg-slate-100"
              >
                {zoomPct}%
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                disabled={zoomPct >= 160}
                onClick={() => setZoomPct((z) => Math.min(160, z + 15))}
                className="inline-flex h-6.5 w-6.5 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Subtle Paper Guide selector */}
            <div className="hidden xl:block relative">
              <select
                aria-label="Paper ruling overlay"
                value={guidePattern}
                onChange={(e) =>
                  handleChangeGuide(e.target.value as PageGuidePattern)
                }
                className="h-8 appearance-none rounded-lg border border-slate-200 bg-white pl-2.5 pr-6 text-xs font-medium text-slate-700 focus:outline-none"
              >
                <option value="none">Plain</option>
                <option value="lined">Lined</option>
                <option value="grid">Grid</option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
            </div>

            {selectedRef && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                aria-label="Delete selected item"
                title="Delete selected item"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Right: Live Page Jump + Add Page + Download + AI Check */}
          <div className="flex items-center gap-1 shrink-0">
            <div className="relative">
              <select
                aria-label="Jump to page"
                value={visiblePageNum}
                onChange={(e) => handleJumpToPage(Number(e.target.value))}
                className="h-8 appearance-none rounded-lg border border-slate-200 bg-white pl-2 pr-5 font-mono text-xs tabular-nums text-slate-700 focus:outline-none"
              >
                {pages.map((p) => (
                  <option key={p.pageNumber} value={p.pageNumber}>
                    {p.pageNumber} / {pages.length}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-1 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
            </div>

            <button
              type="button"
              onClick={handleAddBlankPage}
              disabled={pages.length >= MAX_PDF_PAGES}
              aria-label="Add blank page"
              title="Add blank page at bottom"
              className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={exportingPdf}
              aria-label="Download PDF"
              title="Download full PDF with your notes"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 shrink-0"
            >
              {exportingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (editingText) commitActiveTextEditor();
                onSwitchToAiCheck();
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-800 px-2.5 text-xs font-semibold text-white hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI Check</span>
            </button>
          </div>
        </div>
        </div>

        {/* Mobile Expandable Ink Color + Zoom Strip */}
        {showMobileOptions && (
          <div className="paper-card sm:hidden flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-2.5">
            <div className="flex items-center gap-2.5" role="group" aria-label="Mobile ink color picker">
              {DOC_INK_SWATCHES.map((swatch) => {
                const active = activeColor === swatch.hex;
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    aria-label={swatch.label}
                    aria-pressed={active}
                    onClick={() => {
                      setActiveColor(swatch.hex);
                      if (editingText) {
                        setEditingText({ ...editingText, color: swatch.hex });
                      }
                    }}
                    className={`h-7 w-7 rounded-full transition-transform touch-manipulation ${
                      active
                        ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-2 ring-offset-[#fffdf8] dark:ring-offset-[#0c0c0c] scale-105'
                        : 'ring-1 ring-slate-300/90'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>

            <div className="inline-flex h-9 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-0.5">
              <button
                type="button"
                aria-label="Zoom out"
                disabled={zoomPct <= 60}
                onClick={() => setZoomPct((z) => Math.max(60, z - 15))}
                className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-700 disabled:opacity-35 touch-manipulation"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setZoomPct(100)}
                className="min-w-[44px] h-8 rounded px-1 font-mono text-xs font-semibold tabular-nums text-slate-800 touch-manipulation"
              >
                {zoomPct}%
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                disabled={zoomPct >= 160}
                onClick={() => setZoomPct((z) => Math.min(160, z + 15))}
                className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-700 disabled:opacity-35 touch-manipulation"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900"
        >
          {errorMsg}
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Continuous Full-PDF Scroll Canvas (comfortable edge-to-edge on phone & tablet) */}
      <div
        data-testid="readwrite-continuous-canvas"
        className="studio-mat paper-card rounded-2xl px-2 py-4 sm:px-6 sm:py-8 overflow-x-auto touch-pan-x touch-pan-y"
      >
        <div className="flex flex-col items-center gap-6 sm:gap-9">
          {pages.map((page) => (
            <ReadWritePageSheet
              key={page.pageNumber}
              page={page}
              totalPages={pages.length}
              elements={histories[page.pageNumber]?.present ?? []}
              activeTool={activeTool}
              activeColor={activeColor}
              strokeWidth={activePresetObj.penWidth}
              highlighterWidth={activePresetObj.highlighterWidth}
              fontSize={fontSize}
              fontFamily={fontFamily}
              zoomPct={zoomPct}
              penOnly={penOnly}
              editingText={editingText}
              selectedId={
                selectedRef?.pageNumber === page.pageNumber
                  ? selectedRef.id
                  : null
              }
              onActivatePage={setActivePageNum}
              onCommitElements={handleCommitElements}
              onSelectElement={handleSelectElement}
              onStartEditText={(next) => {
                setActivePageNum(next.pageNumber);
                setEditingText(next);
              }}
              onChangeEditingText={(val) =>
                setEditingText((prev) => (prev ? { ...prev, value: val } : prev))
              }
              onCommitEditText={commitActiveTextEditor}
              onCancelEditText={() => setEditingText(null)}
              registerPageRef={registerPageRef}
            />
          ))}

          {/* Calm bottom footer action */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleAddBlankPage}
              disabled={pages.length >= MAX_PDF_PAGES}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Blank Working Page</span>
            </button>
            {(histories[visiblePageNum]?.present.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={handleClearCurrentPage}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear Page {visiblePageNum}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
});
