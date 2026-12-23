import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eraser,
  FileDown,
  FilePlus2,
  FileText,
  FolderOpen,
  GripHorizontal,
  Highlighter,
  Loader2,
  LogIn,
  Maximize2,
  Minimize2,
  PenTool,
  Redo2,
  SlidersHorizontal,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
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
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type RefObject,
} from 'react';
import { createFirestorePaper } from '../services/firestoreService';
import type { ExamBoard, PastPaper } from '../types';
import { EXAM_BOARDS, normalizePaperCode } from '../utils/papers';
import { buildAnnotatedPdfBytes, triggerPdfDownload } from '../utils/pdfExport';
import {
  extractPdfToImages,
  MAX_PDF_PAGES,
  rasterizeImageToPngDataUrl,
} from '../utils/pdfExtractor';
import {
  appendStrokePointIfDistinct,
  clampFontSize,
  clearPageHistory,
  commitPageElements,
  computeArrowHeadPoints,
  computeFitPageWidth,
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
  MAX_HIGHLIGHTER_WIDTH,
  MAX_PEN_STROKE_WIDTH,
  MIN_HIGHLIGHTER_WIDTH,
  MIN_PEN_STROKE_WIDTH,
  moveSolveElement,
  NORM_SPACE_WIDTH,
  redoPageHistory,
  renderSolvedPageDataUrl,
  resolveSolveFontCss,
  simplifyStrokePoints,
  snapShapeEndPoint,
  SOLVE_COLORS,
  STROKE_PRESETS,
  undoPageHistory,
  wrapSolveTextLines,
  type NormPoint,
  type PageEditHistory,
  type PageGuidePattern,
  type ShapeSolveElement,
  type SolveElement,
  type SolveFontFamily,
  type SolvePageItem,
  type SolveTextBoxStyle,
  type SolveTextStyle,
  type SolveTextWeight,
  type SolveZoomSetting,
  type SolvingTool,
  type StrokeSolveElement,
  type TextFormattingState,
  type TextSolveElement,
} from '../utils/solvingEditor';
import { SolvingRightDock } from './SolvingRightDock';

export interface EmbeddedSolvePaperInput {
  paperKey: string;
  title: string;
  board: ExamBoard;
  subject: string;
  paperCode: string;
  session: string;
  level: string;
  totalMarks: number;
  pages: SolvePageItem[];
}

export interface SolvingViewHandle {
  hasUnsavedEdits: () => boolean;
  commitTextEditor: () => void;
  exportFlattenedPages: (
    compressForFirestore: boolean
  ) => Promise<Array<{ pageNumber: number; originalImageUrl: string }>>;
  clearEdits: () => void;
}

interface SolvingViewProps {
  user: User | null;
  defaultAuthorName?: string;
  papers: PastPaper[];
  onPaperSavedForStudio: (paper: PastPaper) => void;
  onRequireAuth: () => void;
  embeddedPaper?: EmbeddedSolvePaperInput | null;
  onTitleChange?: (title: string) => void;
  onSwitchToAiCheck?: () => void;
  onHasEditsChange?: (hasEdits: boolean) => void;
}

type LiveGesture =
  | {
      mode: 'draw-stroke';
      id: string;
      kind: 'pen' | 'highlighter';
      color: string;
      strokeWidth: number;
      opacity: number;
      points: NormPoint[];
      drawnCount: number;
    }
  | {
      mode: 'draw-shape';
      id: string;
      kind: ShapeSolveElement['kind'];
      color: string;
      strokeWidth: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | {
      mode: 'move';
      targetId: string;
      startPoint: NormPoint;
      dx: number;
      dy: number;
      moved: boolean;
    }
  | {
      mode: 'erase';
      lastPt: NormPoint;
      erasedIds: Set<string>;
      svgNodeMap: Map<string, SVGGElement>;
    };

interface EditingTextState {
  id: string;
  x: number;
  y: number;
  width?: number;
  color: string;
  fontSize: number;
  fontFamily: SolveFontFamily;
  fontWeight: SolveTextWeight;
  fontStyle: SolveTextStyle;
  boxStyle: SolveTextBoxStyle;
  value: string;
  isNew: boolean;
}

let sharedMeasureCanvas: HTMLCanvasElement | null = null;

function createNormTextMeasurer(
  fontSize: number,
  fontFamily?: SolveFontFamily,
  fontWeight?: SolveTextWeight,
  fontStyle?: SolveTextStyle
): ((sample: string) => number) | undefined {
  if (typeof document === 'undefined') return undefined;
  if (!sharedMeasureCanvas) {
    sharedMeasureCanvas = document.createElement('canvas');
  }
  const ctx = sharedMeasureCanvas.getContext('2d');
  if (!ctx) return undefined;
  const weightNum = fontWeight === 'normal' ? '500' : '700';
  const stylePrefix = fontStyle === 'italic' ? 'italic ' : '';
  ctx.font = `${stylePrefix}${weightNum} ${fontSize}px ${resolveSolveFontCss(fontFamily)}`;
  return (sample: string) => ctx.measureText(sample).width;
}

function makeElementId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function getImageDimensions(
  src: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () =>
      resolve({
        width: img.naturalWidth || 960,
        height: img.naturalHeight || 1358,
      });
    img.onerror = () => resolve({ width: 960, height: 1358 });
    img.src = src;
  });
}

function renderSingleSvgElement(
  el: SolveElement,
  editingTextId: string | null
) {
  switch (el.kind) {
    case 'pen':
    case 'highlighter': {
      const d = getSmoothSvgPath(el.points);
      return (
        <path
          key={el.id}
          d={d}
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
          key={el.id}
          x1={el.x1}
          y1={el.y1}
          x2={el.x2}
          y2={el.y2}
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinecap="round"
        />
      );
    case 'arrow': {
      const head = computeArrowHeadPoints(
        el.x1,
        el.y1,
        el.x2,
        el.y2,
        el.strokeWidth
      );
      return (
        <g key={el.id}>
          <line
            x1={el.x1}
            y1={el.y1}
            x2={el.x2}
            y2={el.y2}
            stroke={el.color}
            strokeWidth={el.strokeWidth}
            strokeLinecap="round"
          />
          <polygon
            points={`${el.x2},${el.y2} ${head.left.x},${head.left.y} ${head.right.x},${head.right.y}`}
            fill={el.color}
          />
        </g>
      );
    }
    case 'rect': {
      const x = Math.min(el.x1, el.x2);
      const y = Math.min(el.y1, el.y2);
      const w = Math.abs(el.x2 - el.x1);
      const h = Math.abs(el.y2 - el.y1);
      return (
        <rect
          key={el.id}
          x={x}
          y={y}
          width={w}
          height={h}
          fill="none"
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinejoin="round"
        />
      );
    }
    case 'circle': {
      const cx = (el.x1 + el.x2) / 2;
      const cy = (el.y1 + el.y2) / 2;
      const rx = Math.max(1, Math.abs(el.x2 - el.x1) / 2);
      const ry = Math.max(1, Math.abs(el.y2 - el.y1) / 2);
      return (
        <ellipse
          key={el.id}
          cx={cx}
          cy={cy}
          rx={rx}
          ry={ry}
          fill="none"
          stroke={el.color}
          strokeWidth={el.strokeWidth}
        />
      );
    }
    case 'text': {
      if (editingTextId === el.id) {
        return null;
      }
      const boxStyle = el.boxStyle ?? 'plain';
      const padX = boxStyle === 'plain' ? 4 : 10;
      const wrapLimit = el.width
        ? Math.max(48, el.width - padX * 2)
        : Math.max(120, NORM_SPACE_WIDTH - el.x - 16);
      const measurer = createNormTextMeasurer(
        el.fontSize,
        el.fontFamily,
        el.fontWeight,
        el.fontStyle
      );
      const lines = wrapSolveTextLines(
        el.text,
        wrapLimit,
        el.fontSize,
        el.fontFamily,
        el.fontWeight,
        measurer
      );
      const card =
        boxStyle === 'card' || boxStyle === 'tinted'
          ? getTextCardRect(
              {
                ...el,
                text: lines.join('\n'),
              },
              measurer
            )
          : null;
      const fontFamilyCss = resolveSolveFontCss(el.fontFamily);
      const fontWeight = el.fontWeight === 'normal' ? 500 : 700;
      const fontStyle = el.fontStyle === 'italic' ? 'italic' : 'normal';

      return (
        <g key={el.id}>
          {card && (
            <rect
              x={card.x}
              y={card.y}
              width={card.width}
              height={card.height}
              rx={8}
              fill={
                boxStyle === 'card'
                  ? 'none'
                  : hexToRgba(el.color, 0.08)
              }
              stroke={
                boxStyle === 'card'
                  ? 'rgba(100, 116, 139, 0.65)'
                  : hexToRgba(el.color, 0.36)
              }
              strokeWidth={1.4}
            />
          )}
          <text
            x={el.x}
            y={el.y}
            fill={el.color}
            fontSize={el.fontSize}
            fontWeight={fontWeight}
            fontStyle={fontStyle}
            dominantBaseline="hanging"
            style={{ fontFamily: fontFamilyCss }}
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

const MemoizedSolveElement = memo(function MemoizedSolveElement({
  el,
  isEditing,
  isSelected,
  movingGroupRef,
}: {
  el: SolveElement;
  isEditing: boolean;
  isSelected: boolean;
  movingGroupRef: RefObject<SVGGElement | null>;
}) {
  if (isEditing) return null;
  const bounds = isSelected ? getElementBounds(el) : null;
  return (
    <g
      ref={isSelected ? movingGroupRef : undefined}
      data-solve-id={el.id}
      pointerEvents="none"
    >
      {renderSingleSvgElement(el, null)}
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
          pointerEvents="none"
        />
      )}
    </g>
  );
});

interface CommittedElementsLayerProps {
  elements: SolveElement[];
  editingTextId: string | null;
  selectedId: string | null;
  showSelectionBox: boolean;
  movingGroupRef: RefObject<SVGGElement | null>;
}

const CommittedElementsLayer = memo(function CommittedElementsLayer({
  elements,
  editingTextId,
  selectedId,
  showSelectionBox,
  movingGroupRef,
}: CommittedElementsLayerProps) {
  return (
    <g pointerEvents="none">
      {elements.map((el) => (
        <MemoizedSolveElement
          key={el.id}
          el={el}
          isEditing={editingTextId === el.id}
          isSelected={showSelectionBox && selectedId === el.id}
          movingGroupRef={movingGroupRef}
        />
      ))}
    </g>
  );
});

export const SolvingView = forwardRef<SolvingViewHandle, SolvingViewProps>(
  function SolvingView(
    {
      user,
      defaultAuthorName,
      papers,
      onPaperSavedForStudio,
      onRequireAuth,
      embeddedPaper,
      onTitleChange,
      onSwitchToAiCheck,
      onHasEditsChange,
    },
    ref
  ) {
    const [docTitle, setDocTitle] = useState(
      embeddedPaper?.title || 'Practice Worksheet'
    );
    const [pages, setPages] = useState<SolvePageItem[]>(
      embeddedPaper?.pages ?? []
    );
  const [currentPageNum, setCurrentPageNum] = useState(1);
  const [histories, setHistories] = useState<Record<number, PageEditHistory>>(
    {}
  );

  // Tool preferences
  const [activeTool, setActiveTool] = useState<SolvingTool>('pen');
  const [activeColor, setActiveColor] = useState<string>(SOLVE_COLORS[1].hex);
  const [penStrokeWidth, setPenStrokeWidth] = useState<number>(3.8);
  const [highlighterWidth, setHighlighterWidth] = useState<number>(26);
  const [textFormatting, setTextFormatting] = useState<TextFormattingState>(
    DEFAULT_TEXT_FORMATTING
  );
  const [zoomSetting, setZoomSetting] = useState<SolveZoomSetting>(100);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>(
    { width: 0, height: 0 }
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mobileToolsExpanded, setMobileToolsExpanded] = useState(false);

  // Selected / inline-text state (live drawing & erasing run outside React state!)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<EditingTextState | null>(null);
  const [svgPixelWidth, setSvgPixelWidth] = useState<number>(720);

  // Upload / export / cloud-save state
  const [isDragOver, setIsDragOver] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [pageCapNotice, setPageCapNotice] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [showSavePanel, setShowSavePanel] = useState(false);
  const [savingToStudio, setSavingToStudio] = useState(false);
  const [saveBoard, setSaveBoard] = useState<ExamBoard>('Cambridge CAIE');
  const [saveSubject, setSaveSubject] = useState('Mathematics');
  const [saveCode, setSaveCode] = useState('SOLVE-01');
  const [saveSession, setSaveSession] = useState('May/June 2025');
  const [saveLevel, setSaveLevel] = useState('A-Level');
  const [saveTotalMarks, setSaveTotalMarks] = useState('75');
  const [saveCommunityShared, setSaveCommunityShared] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // DOM & synchronous 2D live canvas refs
  const fullscreenSectionRef = useRef<HTMLElement | null>(null);
  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eraserCursorRef = useRef<HTMLDivElement | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const measureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textControlDraggingRef = useRef(false);
  const movingGroupRef = useRef<SVGGElement | null>(null);

  const liveGestureRef = useRef<LiveGesture | null>(null);
  const cachedRectRef = useRef<DOMRect | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const pendingCanvasClearRef = useRef(false);

  const currentPage = useMemo(
    () => pages.find((p) => p.pageNumber === currentPageNum) ?? pages[0] ?? null,
    [pages, currentPageNum]
  );

  const currentHistory = useMemo(
    () => histories[currentPageNum] ?? createEmptyHistory(),
    [histories, currentPageNum]
  );

  const displayedElements = currentHistory.present;

  const selectedTextElement = useMemo(() => {
    if (!selectedId) return null;
    const found = currentHistory.present.find((el) => el.id === selectedId);
    return found && found.kind === 'text' ? found : null;
  }, [selectedId, currentHistory.present]);

  const displayedTextFormatting = useMemo<TextFormattingState>(() => {
    if (editingText) {
      return {
        fontFamily: editingText.fontFamily,
        fontSize: editingText.fontSize,
        fontWeight: editingText.fontWeight,
        fontStyle: editingText.fontStyle,
        boxStyle: editingText.boxStyle,
      };
    }
    if (selectedTextElement) {
      return {
        fontFamily: selectedTextElement.fontFamily ?? 'sans',
        fontSize: selectedTextElement.fontSize,
        fontWeight: selectedTextElement.fontWeight ?? 'bold',
        fontStyle: selectedTextElement.fontStyle ?? 'normal',
        boxStyle: selectedTextElement.boxStyle ?? 'plain',
      };
    }
    return textFormatting;
  }, [editingText, selectedTextElement, textFormatting]);

  const displayedColor = useMemo(() => {
    if (editingText) return editingText.color;
    if (selectedTextElement) return selectedTextElement.color;
    return activeColor;
  }, [editingText, selectedTextElement, activeColor]);

  const normHeight = useMemo(
    () =>
      currentPage
        ? computeNormHeight(currentPage.width, currentPage.height)
        : 1414,
    [currentPage]
  );

  const editedPageCount = useMemo(
    () =>
      pages.filter(
        (p) =>
          (histories[p.pageNumber]?.present.length ?? 0) > 0 || p.guide !== 'none'
      ).length,
    [pages, histories]
  );

  const initialPageCountRef = useRef<number>(embeddedPaper?.pages.length ?? 0);
  const syncedPaperKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!embeddedPaper) return;
    if (syncedPaperKeyRef.current === embeddedPaper.paperKey) return;
    syncedPaperKeyRef.current = embeddedPaper.paperKey;
    initialPageCountRef.current = embeddedPaper.pages.length;
    setDocTitle(embeddedPaper.title);
    setSaveBoard(embeddedPaper.board);
    setSaveSubject(embeddedPaper.subject);
    setSaveCode(embeddedPaper.paperCode);
    setSaveSession(embeddedPaper.session);
    setSaveLevel(embeddedPaper.level);
    setSaveTotalMarks(String(embeddedPaper.totalMarks));
    setPages(embeddedPaper.pages);
    setHistories({});
    setSelectedId(null);
    setEditingText(null);
    setCurrentPageNum(1);
    setShowSavePanel(false);
    setErrorMsg(null);
    setStatusNotice(null);
  }, [embeddedPaper]);

  useEffect(() => {
    if (!embeddedPaper) return;
    setDocTitle(embeddedPaper.title);
  }, [embeddedPaper?.title, embeddedPaper]);

  useEffect(() => {
    if (!onHasEditsChange) return;
    const hasAddedPages = pages.length !== initialPageCountRef.current;
    onHasEditsChange(editedPageCount > 0 || hasAddedPages);
  }, [editedPageCount, pages.length, onHasEditsChange]);

  const commitElementsForCurrentPage = useCallback(
    (nextElements: SolveElement[]) => {
      setHistories((prev) => ({
        ...prev,
        [currentPageNum]: commitPageElements(
          prev[currentPageNum],
          nextElements
        ),
      }));
    },
    [currentPageNum]
  );

  const clearLiveCanvas = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const canvas = liveCanvasRef.current;
    if (canvas) {
      canvas.style.opacity = '1';
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    if (movingGroupRef.current) {
      movingGroupRef.current.removeAttribute('transform');
    }
  }, []);

  const hideEraserCursor = useCallback(() => {
    if (eraserCursorRef.current) {
      eraserCursorRef.current.style.display = 'none';
    }
  }, []);

  const updateEraserCursor = useCallback(
    (clientX: number, clientY: number, rect: DOMRect) => {
      const cursor = eraserCursorRef.current;
      if (!cursor) return;
      const radiusPx = Math.max(10, (22 / NORM_SPACE_WIDTH) * rect.width);
      const size = Math.round(radiusPx * 2);
      const x = clientX - rect.left - radiusPx;
      const y = clientY - rect.top - radiusPx;
      if (cursor.style.display !== 'block') {
        cursor.style.display = 'block';
      }
      if (cursor.style.width !== `${size}px`) {
        cursor.style.width = `${size}px`;
        cursor.style.height = `${size}px`;
      }
      cursor.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    },
    []
  );

  const drawLiveCanvas = useCallback(
    (rect: DOMRect) => {
      const canvas = liveCanvasRef.current;
      if (!canvas) return;
      const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
      const maxCssDim = Math.max(rect.width, rect.height, 1);
      const dpr = Math.min(rawDpr, Math.max(1, 1800 / maxCssDim));
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      const resized = canvas.width !== targetW || canvas.height !== targetH;
      if (resized) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const gesture = liveGestureRef.current;
      if (!gesture) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetW, targetH);
        return;
      }

      if (gesture.mode === 'draw-stroke') {
        const pts = gesture.points;
        if (pts.length === 0) return;

        // GPU opacity on canvas element handles highlighter transparency cleanly
        const targetCssOpacity = gesture.kind === 'highlighter' ? '0.34' : '1';
        if (canvas.style.opacity !== targetCssOpacity) {
          canvas.style.opacity = targetCssOpacity;
        }

        if (resized) {
          gesture.drawnCount = 0;
        }

        const scaleX = targetW / NORM_SPACE_WIDTH;
        const scaleY = targetH / Math.max(1, normHeight);

        // O(1) incremental ink for pen strokes avoids clearing millions of pixels per move
        if (gesture.kind === 'pen' && gesture.drawnCount > 0) {
          if (pts.length <= gesture.drawnCount) return;
          ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
          ctx.strokeStyle = gesture.color;
          ctx.globalAlpha = 1;
          ctx.lineWidth = gesture.strokeWidth;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(
            pts[gesture.drawnCount - 1].x,
            pts[gesture.drawnCount - 1].y
          );
          for (let i = gesture.drawnCount; i < pts.length; i++) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.stroke();
          gesture.drawnCount = pts.length;
          return;
        }

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

        ctx.strokeStyle = gesture.color;
        ctx.fillStyle = gesture.color;
        ctx.globalAlpha = 1;
        ctx.lineWidth = gesture.strokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        if (pts.length === 1) {
          ctx.arc(pts[0].x, pts[0].y, gesture.strokeWidth / 2, 0, Math.PI * 2);
          ctx.fill();
        } else if (pts.length === 2) {
          ctx.moveTo(pts[0].x, pts[0].y);
          ctx.lineTo(pts[1].x, pts[1].y);
          ctx.stroke();
        } else {
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length - 1; i++) {
            const midX = (pts[i].x + pts[i + 1].x) / 2;
            const midY = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last.x, last.y);
          ctx.stroke();
        }
        gesture.drawnCount = pts.length;
      } else if (gesture.mode === 'draw-shape') {
        if (canvas.style.opacity !== '1') {
          canvas.style.opacity = '1';
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetW, targetH);

        const scaleX = targetW / NORM_SPACE_WIDTH;
        const scaleY = targetH / Math.max(1, normHeight);
        ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

        ctx.strokeStyle = gesture.color;
        ctx.fillStyle = gesture.color;
        ctx.globalAlpha = 1;
        ctx.lineWidth = gesture.strokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (gesture.kind === 'line') {
          ctx.beginPath();
          ctx.moveTo(gesture.x1, gesture.y1);
          ctx.lineTo(gesture.x2, gesture.y2);
          ctx.stroke();
        } else if (gesture.kind === 'arrow') {
          ctx.beginPath();
          ctx.moveTo(gesture.x1, gesture.y1);
          ctx.lineTo(gesture.x2, gesture.y2);
          ctx.stroke();

          const head = computeArrowHeadPoints(
            gesture.x1,
            gesture.y1,
            gesture.x2,
            gesture.y2,
            gesture.strokeWidth
          );
          ctx.beginPath();
          ctx.moveTo(gesture.x2, gesture.y2);
          ctx.lineTo(head.left.x, head.left.y);
          ctx.lineTo(head.right.x, head.right.y);
          ctx.closePath();
          ctx.fill();
        } else if (gesture.kind === 'rect') {
          const x = Math.min(gesture.x1, gesture.x2);
          const y = Math.min(gesture.y1, gesture.y2);
          const w = Math.abs(gesture.x2 - gesture.x1);
          const h = Math.abs(gesture.y2 - gesture.y1);
          ctx.strokeRect(x, y, w, h);
        } else if (gesture.kind === 'circle') {
          const cx = (gesture.x1 + gesture.x2) / 2;
          const cy = (gesture.y1 + gesture.y2) / 2;
          const rx = Math.max(1, Math.abs(gesture.x2 - gesture.x1) / 2);
          const ry = Math.max(1, Math.abs(gesture.y2 - gesture.y1) / 2);
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (gesture.mode === 'move' && movingGroupRef.current) {
        movingGroupRef.current.setAttribute(
          'transform',
          `translate(${gesture.dx.toFixed(1)}, ${gesture.dy.toFixed(1)})`
        );
      }
    },
    [normHeight]
  );

  // Clear live canvas synchronously after React commits updated SVG elements (zero flicker)
  useLayoutEffect(() => {
    if (pendingCanvasClearRef.current) {
      pendingCanvasClearRef.current = false;
      clearLiveCanvas();
    }
  }, [currentHistory.present, clearLiveCanvas]);

  const handleUndo = useCallback(() => {
    setSelectedId(null);
    setHistories((prev) => ({
      ...prev,
      [currentPageNum]: undoPageHistory(prev[currentPageNum]),
    }));
  }, [currentPageNum]);

  const handleRedo = useCallback(() => {
    setSelectedId(null);
    setHistories((prev) => ({
      ...prev,
      [currentPageNum]: redoPageHistory(prev[currentPageNum]),
    }));
  }, [currentPageNum]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return;
    const next = currentHistory.present.filter((el) => el.id !== selectedId);
    if (next.length !== currentHistory.present.length) {
      commitElementsForCurrentPage(next);
    }
    setSelectedId(null);
  }, [selectedId, currentHistory.present, commitElementsForCurrentPage]);

  const handleClearPage = useCallback(() => {
    if (currentHistory.present.length === 0) return;
    setSelectedId(null);
    setHistories((prev) => ({
      ...prev,
      [currentPageNum]: clearPageHistory(prev[currentPageNum]),
    }));
  }, [currentPageNum, currentHistory.present.length]);

  const toggleFullscreen = useCallback(() => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    setZoomSetting((prev) => (next ? 'fit' : prev === 'fit' ? 100 : prev));
    try {
      const isTopWindow = window.self === window.top;
      if (next) {
        const el = fullscreenSectionRef.current;
        if (
          isTopWindow &&
          document.fullscreenEnabled &&
          el?.requestFullscreen &&
          !document.fullscreenElement
        ) {
          el.requestFullscreen().catch(() => {});
        }
      } else if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Sandboxed iframe cleanly remains in fixed full-viewport mode
    }
  }, [isFullscreen]);

  // Sync browser native fullscreen exit & lock body scroll in full-viewport mode
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen((prev) => (prev ? false : prev));
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Measure left PDF stage viewport so Fit-to-Window scales page cleanly
  useEffect(() => {
    const el = stageViewportRef.current;
    if (!el) return;
    const updateSize = () => {
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pages.length, isFullscreen]);

  // Invalidate cached bounding rect on zoom, resize, or page change
  useEffect(() => {
    cachedRectRef.current = null;
    clearLiveCanvas();
  }, [zoomSetting, stageSize.width, stageSize.height, isFullscreen, currentPageNum, clearLiveCanvas]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const syncWidth = () => {
      if (svg.clientWidth > 0) {
        setSvgPixelWidth(svg.clientWidth);
      }
    };
    syncWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      cachedRectRef.current = null;
      syncWidth();
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [currentPage?.pageNumber, isFullscreen, zoomSetting, stageSize.width]);

  useEffect(() => {
    if (activeTool !== 'eraser') {
      hideEraserCursor();
    }
  }, [activeTool, hideEraserCursor]);

  // Keyboard shortcuts
  useEffect(() => {
    if (pages.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingText) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setEditingText(null);
        }
        return;
      }

      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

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
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedId) {
          e.preventDefault();
          handleDeleteSelected();
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      const map: Record<string, SolvingTool> = {
        v: 'select',
        p: 'pen',
        h: 'highlighter',
        t: 'text',
        l: 'line',
        a: 'arrow',
        r: 'rect',
        c: 'circle',
        e: 'eraser',
      };
      if (map[key]) {
        setActiveTool(map[key]);
        if (map[key] !== 'select') setSelectedId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pages.length,
    editingText,
    selectedId,
    isFullscreen,
    handleUndo,
    handleRedo,
    handleDeleteSelected,
    toggleFullscreen,
  ]);

  // Focus text editor when opened
  useEffect(() => {
    if (editingText && textAreaRef.current) {
      textAreaRef.current.focus();
      const len = textAreaRef.current.value.length;
      textAreaRef.current.setSelectionRange(len, len);
    }
  }, [editingText?.id]);

  const getCachedSvgRect = useCallback((forceRefresh = false): DOMRect | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    if (!forceRefresh && cachedRectRef.current) {
      return cachedRectRef.current;
    }
    const rect = svg.getBoundingClientRect();
    cachedRectRef.current = rect;
    return rect;
  }, []);

  const clientToNormPoint = useCallback(
    (clientX: number, clientY: number, rect: DOMRect): NormPoint => {
      const nx =
        ((clientX - rect.left) / Math.max(1, rect.width)) * NORM_SPACE_WIDTH;
      const ny = ((clientY - rect.top) / Math.max(1, rect.height)) * normHeight;
      return {
        x: Math.max(0, Math.min(NORM_SPACE_WIDTH, nx)),
        y: Math.max(0, Math.min(normHeight, ny)),
      };
    },
    [normHeight]
  );

  function commitActiveTextEditor() {
    if (!editingText) return;
    const trimmed = editingText.value.trim();
    const exists = currentHistory.present.some((el) => el.id === editingText.id);

    if (!trimmed) {
      if (exists) {
        commitElementsForCurrentPage(
          currentHistory.present.filter((el) => el.id !== editingText.id)
        );
      }
      setEditingText(null);
      return;
    }

    const updatedEl: TextSolveElement = {
      id: editingText.id,
      kind: 'text',
      color: editingText.color,
      fontSize: editingText.fontSize,
      fontFamily: editingText.fontFamily,
      fontWeight: editingText.fontWeight,
      fontStyle: editingText.fontStyle,
      boxStyle: editingText.boxStyle,
      x: editingText.x,
      y: editingText.y,
      ...(editingText.width ? { width: editingText.width } : {}),
      text: editingText.value.replace(/\s+$/, ''),
    };

    if (exists) {
      commitElementsForCurrentPage(
        currentHistory.present.map((el) =>
          el.id === editingText.id ? updatedEl : el
        )
      );
    } else {
      commitElementsForCurrentPage([...currentHistory.present, updatedEl]);
    }
    setSelectedId(editingText.id);
    setEditingText(null);
  }

  function handleSelectColor(hex: string) {
    setActiveColor(hex);
    if (editingText) {
      setEditingText({ ...editingText, color: hex });
      return;
    }
    if (selectedTextElement) {
      commitElementsForCurrentPage(
        currentHistory.present.map((el) =>
          el.id === selectedTextElement.id && el.kind === 'text'
            ? { ...el, color: hex }
            : el
        )
      );
    }
  }

  function handleChangeTextFormatting(patch: Partial<TextFormattingState>) {
    const clampedPatch: Partial<TextFormattingState> =
      patch.fontSize !== undefined
        ? { ...patch, fontSize: clampFontSize(patch.fontSize) }
        : patch;

    setTextFormatting((prev) => ({ ...prev, ...clampedPatch }));

    if (editingText) {
      setEditingText({ ...editingText, ...clampedPatch });
      return;
    }
    if (selectedTextElement) {
      commitElementsForCurrentPage(
        currentHistory.present.map((el) =>
          el.id === selectedTextElement.id && el.kind === 'text'
            ? { ...el, ...clampedPatch }
            : el
        )
      );
    }
  }

  function handleChangeStrokeWidth(nextWidth: number) {
    if (activeTool === 'highlighter') {
      const clamped = Math.max(
        MIN_HIGHLIGHTER_WIDTH,
        Math.min(MAX_HIGHLIGHTER_WIDTH, nextWidth)
      );
      setHighlighterWidth(clamped);
    } else {
      const clamped = Math.max(
        MIN_PEN_STROKE_WIDTH,
        Math.min(MAX_PEN_STROKE_WIDTH, nextWidth)
      );
      setPenStrokeWidth(clamped);
    }
  }

  function handleApplyStrokePreset(presetId: 'thin' | 'medium' | 'thick') {
    const preset =
      STROKE_PRESETS.find((p) => p.id === presetId) ?? STROKE_PRESETS[1];
    if (activeTool === 'highlighter') {
      setHighlighterWidth(preset.highlighterWidth);
    } else {
      setPenStrokeWidth(preset.penWidth);
    }
  }

  function openExistingTextEditor(hit: TextSolveElement) {
    setEditingText({
      id: hit.id,
      x: hit.x,
      y: hit.y,
      width: hit.width,
      color: hit.color,
      fontSize: hit.fontSize,
      fontFamily: hit.fontFamily ?? 'sans',
      fontWeight: hit.fontWeight ?? 'bold',
      fontStyle: hit.fontStyle ?? 'normal',
      boxStyle: hit.boxStyle ?? 'plain',
      value: hit.text,
      isNew: false,
    });
  }

  const latestInteractionRef = useRef({
    currentPage,
    currentHistory,
    activeTool,
    activeColor,
    penStrokeWidth,
    highlighterWidth,
    textFormatting,
    normHeight,
    editingText,
    commitActiveTextEditor,
    openExistingTextEditor,
    commitElementsForCurrentPage,
  });

  latestInteractionRef.current = {
    currentPage,
    currentHistory,
    activeTool,
    activeColor,
    penStrokeWidth,
    highlighterWidth,
    textFormatting,
    normHeight,
    editingText,
    commitActiveTextEditor,
    openExistingTextEditor,
    commitElementsForCurrentPage,
  };

  // Native DOM pointer pipeline (bypasses React synthetic overhead & handles pointerrawupdate)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const applyEraseSweep = (
      gesture: Extract<LiveGesture, { mode: 'erase' }>,
      nextPt: NormPoint
    ) => {
      const elements = latestInteractionRef.current.currentHistory.present;
      const hits = findElementsHitByEraserSegment(
        elements,
        gesture.lastPt,
        nextPt,
        22
      );
      gesture.lastPt = nextPt;
      for (const id of hits) {
        if (gesture.erasedIds.has(id)) continue;
        gesture.erasedIds.add(id);
        const node = gesture.svgNodeMap.get(id);
        if (node) {
          node.style.visibility = 'hidden';
        }
      }
    };

    const scheduleStrokeDraw = () => {
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const gesture = liveGestureRef.current;
        if (!gesture || gesture.mode !== 'draw-stroke') return;
        if (gesture.drawnCount === gesture.points.length) return;
        const rect = getCachedSvgRect(false);
        if (rect) drawLiveCanvas(rect);
      });
    };

    const finishGesture = (
      pointerId?: number,
      finalClientX?: number,
      finalClientY?: number,
      cancelOnly = false
    ) => {
      if (typeof pointerId === 'number') {
        try {
          if (svg.hasPointerCapture(pointerId)) {
            svg.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore capture errors in restricted browser environments
        }
      }

      const gesture = liveGestureRef.current;
      if (!gesture) return;
      liveGestureRef.current = null;

      const state = latestInteractionRef.current;
      const rect = getCachedSvgRect(false);

      if (cancelOnly) {
        if (gesture.mode === 'erase') {
          for (const id of gesture.erasedIds) {
            const node = gesture.svgNodeMap.get(id);
            if (node) node.style.visibility = '';
          }
        }
        clearLiveCanvas();
        return;
      }

      if (
        rect &&
        typeof finalClientX === 'number' &&
        typeof finalClientY === 'number'
      ) {
        const finalPt = clientToNormPoint(finalClientX, finalClientY, rect);
        if (gesture.mode === 'draw-stroke') {
          appendStrokePointIfDistinct(gesture.points, finalPt, 0.45);
        } else if (gesture.mode === 'erase') {
          applyEraseSweep(gesture, finalPt);
        }
      }

      if (gesture.mode === 'draw-stroke') {
        const simplified = simplifyStrokePoints(gesture.points, 0.85);
        const finished: StrokeSolveElement = {
          id: gesture.id,
          kind: gesture.kind,
          color: gesture.color,
          strokeWidth: gesture.strokeWidth,
          opacity: gesture.opacity,
          points: simplified,
        };
        pendingCanvasClearRef.current = true;
        state.commitElementsForCurrentPage([
          ...state.currentHistory.present,
          finished,
        ]);
      } else if (gesture.mode === 'draw-shape') {
        const dist = Math.hypot(
          gesture.x2 - gesture.x1,
          gesture.y2 - gesture.y1
        );
        if (dist >= 4) {
          const finished: ShapeSolveElement = {
            id: gesture.id,
            kind: gesture.kind,
            color: gesture.color,
            strokeWidth: gesture.strokeWidth,
            x1: gesture.x1,
            y1: gesture.y1,
            x2: gesture.x2,
            y2: gesture.y2,
          };
          pendingCanvasClearRef.current = true;
          state.commitElementsForCurrentPage([
            ...state.currentHistory.present,
            finished,
          ]);
        } else {
          clearLiveCanvas();
        }
      } else if (gesture.mode === 'move') {
        if (gesture.moved) {
          const next = state.currentHistory.present.map((el) =>
            el.id === gesture.targetId
              ? moveSolveElement(el, gesture.dx, gesture.dy)
              : el
          );
          pendingCanvasClearRef.current = true;
          state.commitElementsForCurrentPage(next);
        } else {
          clearLiveCanvas();
        }
      } else if (gesture.mode === 'erase') {
        if (gesture.erasedIds.size > 0) {
          const next = state.currentHistory.present.filter(
            (el) => !gesture.erasedIds.has(el.id)
          );
          state.commitElementsForCurrentPage(next);
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const state = latestInteractionRef.current;
      if (!state.currentPage) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      if (state.editingText) {
        state.commitActiveTextEditor();
      }

      const rect = getCachedSvgRect(true);
      if (!rect) return;
      const pt = clientToNormPoint(e.clientX, e.clientY, rect);

      if (state.activeTool === 'text') {
        e.preventDefault();
        const hit = hitTestSolveElement(state.currentHistory.present, pt, 12);
        if (hit && hit.kind === 'text') {
          state.openExistingTextEditor(hit);
          return;
        }
        setEditingText({
          id: makeElementId('txt'),
          x: Math.max(12, Math.min(NORM_SPACE_WIDTH - 96, pt.x)),
          y: Math.max(12, Math.min(state.normHeight - 40, pt.y)),
          width: undefined,
          color: state.activeColor,
          fontSize: state.textFormatting.fontSize,
          fontFamily: state.textFormatting.fontFamily,
          fontWeight: state.textFormatting.fontWeight,
          fontStyle: state.textFormatting.fontStyle,
          boxStyle: state.textFormatting.boxStyle,
          value: '',
          isNew: true,
        });
        return;
      }

      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on unsupported pointer devices
      }

      if (state.activeTool === 'select') {
        const hit = hitTestSolveElement(state.currentHistory.present, pt, 16);
        if (hit) {
          setSelectedId(hit.id);
          liveGestureRef.current = {
            mode: 'move',
            targetId: hit.id,
            startPoint: pt,
            dx: 0,
            dy: 0,
            moved: false,
          };
        } else {
          setSelectedId(null);
          liveGestureRef.current = null;
        }
        return;
      }

      setSelectedId(null);

      if (state.activeTool === 'eraser') {
        updateEraserCursor(e.clientX, e.clientY, rect);
        const svgNodeMap = new Map<string, SVGGElement>();
        svg.querySelectorAll<SVGGElement>('[data-solve-id]').forEach((node) => {
          const id = node.getAttribute('data-solve-id');
          if (id) svgNodeMap.set(id, node);
        });
        const eraseGesture: Extract<LiveGesture, { mode: 'erase' }> = {
          mode: 'erase',
          lastPt: pt,
          erasedIds: new Set<string>(),
          svgNodeMap,
        };
        applyEraseSweep(eraseGesture, pt);
        liveGestureRef.current = eraseGesture;
        return;
      }

      if (state.activeTool === 'pen' || state.activeTool === 'highlighter') {
        const isHighlighter = state.activeTool === 'highlighter';
        liveGestureRef.current = {
          mode: 'draw-stroke',
          id: makeElementId(isHighlighter ? 'hl' : 'pen'),
          kind: state.activeTool,
          color: state.activeColor,
          strokeWidth: isHighlighter
            ? state.highlighterWidth
            : state.penStrokeWidth,
          opacity: isHighlighter ? 0.34 : 1,
          points: [pt],
          drawnCount: 0,
        };
        drawLiveCanvas(rect);
        return;
      }

      liveGestureRef.current = {
        mode: 'draw-shape',
        id: makeElementId(state.activeTool),
        kind: state.activeTool,
        color: state.activeColor,
        strokeWidth: state.penStrokeWidth,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
      };
      drawLiveCanvas(rect);
    };

    const processStrokeSamples = (e: PointerEvent, rect: DOMRect) => {
      const gesture = liveGestureRef.current;
      if (!gesture || gesture.mode !== 'draw-stroke') return false;
      let added = false;
      const coalesced =
        typeof e.getCoalescedEvents === 'function'
          ? e.getCoalescedEvents()
          : null;
      if (coalesced && coalesced.length > 0) {
        for (const ce of coalesced) {
          const sample = clientToNormPoint(ce.clientX, ce.clientY, rect);
          if (appendStrokePointIfDistinct(gesture.points, sample, 0.45)) {
            added = true;
          }
        }
      } else {
        const pt = clientToNormPoint(e.clientX, e.clientY, rect);
        if (appendStrokePointIfDistinct(gesture.points, pt, 0.45)) {
          added = true;
        }
      }
      return added;
    };

    const onPointerRawUpdate = (e: Event) => {
      const pe = e as PointerEvent;
      const gesture = liveGestureRef.current;
      if (!gesture) return;
      const rect = getCachedSvgRect(false);
      if (!rect) return;

      if (gesture.mode === 'draw-stroke') {
        if (processStrokeSamples(pe, rect)) {
          scheduleStrokeDraw();
        }
      } else if (gesture.mode === 'erase') {
        updateEraserCursor(pe.clientX, pe.clientY, rect);
        applyEraseSweep(gesture, clientToNormPoint(pe.clientX, pe.clientY, rect));
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const gesture = liveGestureRef.current;
      const state = latestInteractionRef.current;

      if (state.activeTool === 'eraser') {
        const rect = getCachedSvgRect(false);
        if (rect) {
          updateEraserCursor(e.clientX, e.clientY, rect);
          if (gesture && gesture.mode === 'erase') {
            const coalesced =
              typeof e.getCoalescedEvents === 'function'
                ? e.getCoalescedEvents()
                : null;
            if (coalesced && coalesced.length > 0) {
              for (const ce of coalesced) {
                applyEraseSweep(
                  gesture,
                  clientToNormPoint(ce.clientX, ce.clientY, rect)
                );
              }
            } else {
              applyEraseSweep(
                gesture,
                clientToNormPoint(e.clientX, e.clientY, rect)
              );
            }
            return;
          }
        }
      }

      if (!gesture) return;
      const rect = getCachedSvgRect(false);
      if (!rect) return;

      if (gesture.mode === 'draw-stroke') {
        processStrokeSamples(e, rect);
        if (gesture.drawnCount !== gesture.points.length) {
          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
          }
          drawLiveCanvas(rect);
        }
        return;
      }

      const pt = clientToNormPoint(e.clientX, e.clientY, rect);

      if (gesture.mode === 'draw-shape') {
        const endPt = e.shiftKey
          ? snapShapeEndPoint(
              gesture.x1,
              gesture.y1,
              pt.x,
              pt.y,
              gesture.kind
            )
          : pt;
        gesture.x2 = endPt.x;
        gesture.y2 = endPt.y;
        drawLiveCanvas(rect);
        return;
      }

      if (gesture.mode === 'move') {
        const dx = pt.x - gesture.startPoint.x;
        const dy = pt.y - gesture.startPoint.y;
        if (!gesture.moved && Math.hypot(dx, dy) < 1.5) return;
        gesture.dx = dx;
        gesture.dy = dy;
        gesture.moved = true;
        drawLiveCanvas(rect);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      finishGesture(e.pointerId, e.clientX, e.clientY, false);
    };

    const onPointerCancel = (e: PointerEvent) => {
      finishGesture(e.pointerId, undefined, undefined, true);
    };

    const onPointerLeave = () => {
      if (!liveGestureRef.current) {
        hideEraserCursor();
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      const state = latestInteractionRef.current;
      if (state.activeTool !== 'select') return;
      const rect = getCachedSvgRect(true);
      if (!rect) return;
      const pt = clientToNormPoint(e.clientX, e.clientY, rect);
      const hit = hitTestSolveElement(state.currentHistory.present, pt, 14);
      if (hit && hit.kind === 'text') {
        setSelectedId(null);
        state.openExistingTextEditor(hit);
      }
    };

    const invalidateRect = () => {
      cachedRectRef.current = null;
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      if (liveGestureRef.current) {
        finishGesture(e.pointerId, e.clientX, e.clientY, false);
      }
    };

    const onWindowBlur = () => {
      if (liveGestureRef.current) {
        finishGesture(undefined, undefined, undefined, true);
      }
      hideEraserCursor();
    };

    const viewport = stageViewportRef.current;
    svg.addEventListener('pointerdown', onPointerDown);
    svg.addEventListener('pointermove', onPointerMove, { passive: true });
    if ('onpointerrawupdate' in window) {
      svg.addEventListener('pointerrawupdate', onPointerRawUpdate, {
        passive: true,
      });
    }
    svg.addEventListener('pointerup', onPointerUp);
    svg.addEventListener('pointercancel', onPointerCancel);
    svg.addEventListener('pointerleave', onPointerLeave);
    svg.addEventListener('dblclick', onDoubleClick);
    viewport?.addEventListener('scroll', invalidateRect, { passive: true });
    window.addEventListener('scroll', invalidateRect, {
      passive: true,
      capture: true,
    });
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      svg.removeEventListener('pointerdown', onPointerDown);
      svg.removeEventListener('pointermove', onPointerMove);
      if ('onpointerrawupdate' in window) {
        svg.removeEventListener('pointerrawupdate', onPointerRawUpdate);
      }
      svg.removeEventListener('pointerup', onPointerUp);
      svg.removeEventListener('pointercancel', onPointerCancel);
      svg.removeEventListener('pointerleave', onPointerLeave);
      svg.removeEventListener('dblclick', onDoubleClick);
      viewport?.removeEventListener('scroll', invalidateRect);
      window.removeEventListener('scroll', invalidateRect, true);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('blur', onWindowBlur);
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [
    currentPage?.pageNumber,
    getCachedSvgRect,
    clientToNormPoint,
    drawLiveCanvas,
    clearLiveCanvas,
    updateEraserCursor,
    hideEraserCursor,
  ]);

  async function loadPdfFile(file: File) {
    if (
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      setErrorMsg('Please select a valid .pdf file to solve.');
      return;
    }

    setErrorMsg(null);
    setStatusNotice(null);
    setPageCapNotice(null);
    setSelectedId(null);
    setEditingText(null);
    setExtracting(true);
    setExtractProgress({ current: 0, total: 1 });

    try {
      const extracted = await extractPdfToImages(file, {
        maxPages: MAX_PDF_PAGES,
        scale: 1.4,
        onMeta: ({ totalPages }) => {
          if (totalPages > MAX_PDF_PAGES) {
            setPageCapNotice(
              `Loaded first ${MAX_PDF_PAGES} of ${totalPages} pages — maximum ${MAX_PDF_PAGES} pages per PDF.`
            );
          }
        },
        onProgress: (current, total) => setExtractProgress({ current, total }),
      });

      if (extracted.length === 0) {
        throw new Error('The selected PDF did not contain any renderable pages.');
      }

      const cleanTitle =
        file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() ||
        'Solved Worksheet';
      setDocTitle(cleanTitle);
      setPages(
        extracted.map((p) => ({
          pageNumber: p.pageNumber,
          imageDataUrl: p.imageDataUrl,
          width: p.width,
          height: p.height,
          guide: 'none',
        }))
      );
      setHistories({});
      setCurrentPageNum(1);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not extract pages from this PDF.'
      );
    } finally {
      setExtracting(false);
      setExtractProgress(null);
    }
  }

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void loadPdfFile(file);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadPdfFile(file);
  }

  function handleStartBlankWorksheet(guide: PageGuidePattern) {
    setErrorMsg(null);
    setStatusNotice(null);
    setPageCapNotice(null);
    setSelectedId(null);
    setEditingText(null);
    const blank = createBlankWorksheetDataUrl(guide);
    setDocTitle(
      guide === 'lined'
        ? 'Lined Solution Sheet'
        : guide === 'grid'
          ? 'Math Grid Solution Sheet'
          : 'Blank Solution Sheet'
    );
    setPages([
      {
        pageNumber: 1,
        imageDataUrl: blank.imageDataUrl,
        width: blank.width,
        height: blank.height,
        guide: 'none',
      },
    ]);
    setHistories({});
    setCurrentPageNum(1);
  }

  async function handleLoadLibraryPaper(paper: PastPaper) {
    setErrorMsg(null);
    setStatusNotice(null);
    setPageCapNotice(null);
    setSelectedId(null);
    setEditingText(null);
    setExtracting(true);
    setExtractProgress({ current: 1, total: paper.pages.length });

    try {
      const sorted = [...paper.pages].sort(
        (a, b) => a.pageNumber - b.pageNumber
      );
      const loaded: SolvePageItem[] = [];
      for (let i = 0; i < sorted.length; i++) {
        const p = sorted[i];
        setExtractProgress({ current: i + 1, total: sorted.length });
        const dims = await getImageDimensions(p.originalImageUrl);
        loaded.push({
          pageNumber: p.pageNumber,
          imageDataUrl: p.originalImageUrl,
          width: dims.width,
          height: dims.height,
          guide: 'none',
        });
      }

      setDocTitle(`${paper.title} (Solved)`);
      setSaveBoard(paper.board);
      setSaveSubject(paper.subject);
      setSaveCode(paper.paperCode);
      setSaveSession(paper.session);
      setSaveLevel(paper.level);
      setSaveTotalMarks(String(paper.totalMarks));
      setPages(loaded);
      setHistories({});
      setCurrentPageNum(1);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to load paper into Solving editor.'
      );
    } finally {
      setExtracting(false);
      setExtractProgress(null);
    }
  }

  function handleAddBlankWorkingPage() {
    if (pages.length >= MAX_PDF_PAGES) {
      setErrorMsg(`Maximum ${MAX_PDF_PAGES} pages per worksheet reached.`);
      return;
    }
    const blank = createBlankWorksheetDataUrl('lined');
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
    setCurrentPageNum(nextNum);
    setStatusNotice(`Added extra lined working page ${nextNum}.`);
  }

  function handleSelectGuide(nextGuide: PageGuidePattern) {
    if (!currentPage) return;
    setPages((prev) =>
      prev.map((p) =>
        p.pageNumber === currentPage.pageNumber ? { ...p, guide: nextGuide } : p
      )
    );
  }

  async function buildFlattenedPages(compressForFirestore: boolean) {
    const outputPages: Array<{ pageNumber: number; originalImageUrl: string }> =
      [];

    for (const page of pages) {
      const elements = histories[page.pageNumber]?.present ?? [];
      if (elements.length === 0 && page.guide === 'none') {
        let imgUrl = page.imageDataUrl;
        if (!imgUrl.startsWith('data:image/')) {
          imgUrl = await rasterizeImageToPngDataUrl(imgUrl, 1000);
        }
        outputPages.push({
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
        outputPages.push({
          pageNumber: page.pageNumber,
          originalImageUrl: rendered,
        });
      }
    }

    return outputPages;
  }

  useImperativeHandle(ref, () => ({
    hasUnsavedEdits: () => {
      const hasAddedPages = pages.length !== initialPageCountRef.current;
      return (
        editedPageCount > 0 ||
        hasAddedPages ||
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
      setSelectedId(null);
      setEditingText(null);
      initialPageCountRef.current = pages.length;
    },
  }));

  async function handleDownloadSolvedPdf() {
    if (pages.length === 0) return;
    if (editingText) commitActiveTextEditor();
    setErrorMsg(null);
    setStatusNotice(null);
    setExportingPdf(true);

    try {
      const renderedPages = await buildFlattenedPages(false);
      const exportPaper: PastPaper = {
        id: 'solved-export',
        title: docTitle.trim() || 'Solved Worksheet',
        board: saveBoard,
        subject: saveSubject.trim() || 'Past Paper',
        paperCode: saveCode.trim() || 'SOLVED',
        session: saveSession.trim() || 'Practice',
        level: saveLevel.trim() || 'Exam',
        sharedBy: defaultAuthorName || 'MarkMate Member',
        isCommunityShared: false,
        createdAt: new Date().toISOString(),
        totalMarks: Number(saveTotalMarks) || 75,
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
      const slug = (docTitle.trim() || 'solved-worksheet')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      triggerPdfDownload(bytes, `${slug || 'solved-worksheet'}-solved.pdf`);
      setStatusNotice(
        `Downloaded ${renderedPages.length}-page solved PDF with all handwriting, formatted text, and shapes embedded.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not export solved PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleSaveToAiStudio(e: FormEvent) {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }
    if (editingText) commitActiveTextEditor();
    if (pages.length === 0) return;

    setErrorMsg(null);
    setSavingToStudio(true);

    try {
      const flattened = await buildFlattenedPages(true);
      const author =
        defaultAuthorName ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'MarkMate Member';

      const created = await createFirestorePaper(user.uid, {
        title: docTitle.trim() || 'Solved Practice Paper',
        board: saveBoard,
        subject: saveSubject.trim() || 'Mathematics',
        paperCode: normalizePaperCode(saveCode.trim() || 'SOLVE-01'),
        session: saveSession.trim() || 'Practice 2025',
        level: saveLevel.trim() || 'A-Level',
        sharedBy: author,
        isCommunityShared: saveCommunityShared,
        totalMarks: Number(saveTotalMarks) || 75,
        pages: flattened.map((p) => ({
          originalImageUrl: p.originalImageUrl,
        })),
      });

      setShowSavePanel(false);
      if (isFullscreen) toggleFullscreen();
      onPaperSavedForStudio(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to save solved worksheet for AI checking.'
      );
    } finally {
      setSavingToStudio(false);
    }
  }

  function renderPageNavigator(compact = false) {
    return (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (editingText) commitActiveTextEditor();
            setSelectedId(null);
            setCurrentPageNum((n) => Math.max(1, n - 1));
          }}
          disabled={currentPageNum <= 1}
          aria-label="Previous page"
          className={`inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 ${
            compact ? 'px-2 py-1.5' : 'px-3 py-1.5'
          }`}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {!compact && <span>Prev</span>}
        </button>

        <label htmlFor="solve-page-select" className="sr-only">
          Jump to page
        </label>
        <div className="relative">
          <select
            id="solve-page-select"
            value={currentPageNum}
            onChange={(e) => {
              if (editingText) commitActiveTextEditor();
              setSelectedId(null);
              setCurrentPageNum(Number(e.target.value));
            }}
            className="appearance-none rounded-lg border border-slate-200 bg-white pl-2.5 pr-7 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-blue-800 focus:outline-none"
          >
            {pages.map((p) => {
              const editCount = histories[p.pageNumber]?.present.length ?? 0;
              return (
                <option key={p.pageNumber} value={p.pageNumber}>
                  {compact
                    ? `${p.pageNumber}/${pages.length}`
                    : `Page ${p.pageNumber} of ${pages.length}`}
                  {editCount > 0 ? ` (${editCount} edits)` : ''}
                </option>
              );
            })}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            if (editingText) commitActiveTextEditor();
            setSelectedId(null);
            setCurrentPageNum((n) => Math.min(pages.length, n + 1));
          }}
          disabled={currentPageNum >= pages.length}
          aria-label="Next page"
          className={`inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 ${
            compact ? 'px-2 py-1.5' : 'px-3 py-1.5'
          }`}
        >
          {!compact && <span>Next</span>}
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  const sheetBoxStyle = useMemo(() => {
    if (
      zoomSetting === 'fit' &&
      currentPage &&
      stageSize.width > 0 &&
      stageSize.height > 0
    ) {
      const fitW = computeFitPageWidth(
        stageSize.width,
        stageSize.height,
        currentPage.width,
        currentPage.height,
        isFullscreen ? 24 : 32
      );
      return {
        width: `${fitW}px`,
        maxWidth: 'none',
        minWidth: '240px',
      };
    }
    const pct = typeof zoomSetting === 'number' ? zoomSetting : 100;
    const isNarrowMobile = stageSize.width > 0 && stageSize.width < 520;
    return {
      width: `${pct}%`,
      maxWidth: pct === 100 ? (isFullscreen ? '980px' : '820px') : 'none',
      minWidth: isNarrowMobile && pct <= 100 ? '0px' : '280px',
    };
  }, [zoomSetting, currentPage, stageSize, isFullscreen]);

  // Exact visual pixel font scaling inside inline <textarea> relative to rendered sheet
  const liveScale = svgPixelWidth / NORM_SPACE_WIDTH;

  // Auto-size inline text box cleanly to content width/height without clipping or scrollbars
  useLayoutEffect(() => {
    const ta = textAreaRef.current;
    if (!ta || !editingText) return;

    const pxFontSize = Math.max(8, editingText.fontSize * liveScale);
    const padX =
      editingText.boxStyle === 'plain' ? 4 * liveScale : 10 * liveScale;
    const maxAvailPx = Math.max(
      96,
      (NORM_SPACE_WIDTH - editingText.x - 16) * liveScale
    );

    let targetWidthPx: number;
    if (editingText.width) {
      targetWidthPx = Math.min(
        maxAvailPx,
        Math.max(80, editingText.width * liveScale)
      );
    } else {
      if (!measureCanvasRef.current) {
        measureCanvasRef.current = document.createElement('canvas');
      }
      const ctx = measureCanvasRef.current.getContext('2d');
      const weightNum = editingText.fontWeight === 'normal' ? '500' : '700';
      const stylePrefix = editingText.fontStyle === 'italic' ? 'italic ' : '';
      let maxLinePx = Math.max(88, pxFontSize * 4.5);

      if (ctx) {
        ctx.font = `${stylePrefix}${weightNum} ${pxFontSize}px ${resolveSolveFontCss(editingText.fontFamily)}`;
        const lines = (editingText.value || 'Type...').split('\n');
        for (const line of lines) {
          const w = ctx.measureText(line || ' ').width;
          if (w > maxLinePx) maxLinePx = w;
        }
      }
      targetWidthPx = Math.min(
        maxAvailPx,
        Math.max(88, Math.ceil(maxLinePx + padX * 2 + 18))
      );
    }

    ta.style.width = `${Math.round(targetWidthPx)}px`;
    ta.style.height = 'auto';
    const minH = Math.ceil(
      pxFontSize * 1.32 +
        (editingText.boxStyle === 'plain' ? 4 * liveScale : 14 * liveScale)
    );
    ta.style.height = `${Math.max(minH, ta.scrollHeight)}px`;
  }, [
    editingText?.id,
    editingText?.value,
    editingText?.fontSize,
    editingText?.fontFamily,
    editingText?.fontWeight,
    editingText?.fontStyle,
    editingText?.boxStyle,
    editingText?.x,
    editingText?.width,
    liveScale,
  ]);

  function startTextControlDrag(
    kind: 'move' | 'width' | 'scale',
    e: React.PointerEvent<HTMLElement>
  ) {
    if (!editingText) return;
    e.preventDefault();
    e.stopPropagation();

    const rect = getCachedSvgRect(true);
    if (!rect) return;
    const scaleX = rect.width / NORM_SPACE_WIDTH;
    const scaleY = rect.height / normHeight;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startX = editingText.x;
    const startY = editingText.y;
    const startFontSize = editingText.fontSize;
    const currentBoxPxWidth =
      textAreaRef.current?.getBoundingClientRect().width ?? 180;
    const startWidthNorm =
      editingText.width ?? Math.max(90, currentBoxPxWidth / Math.max(0.1, scaleX));

    textControlDraggingRef.current = true;

    const onMove = (moveEvt: PointerEvent) => {
      const dxNorm = (moveEvt.clientX - startClientX) / Math.max(0.1, scaleX);
      const dyNorm = (moveEvt.clientY - startClientY) / Math.max(0.1, scaleY);

      if (kind === 'move') {
        const nextX = Math.max(
          8,
          Math.min(NORM_SPACE_WIDTH - 80, Math.round(startX + dxNorm))
        );
        const nextY = Math.max(
          8,
          Math.min(normHeight - 32, Math.round(startY + dyNorm))
        );
        setEditingText((prev) =>
          prev ? { ...prev, x: nextX, y: nextY } : prev
        );
      } else if (kind === 'width') {
        const maxW = Math.max(96, NORM_SPACE_WIDTH - startX - 12);
        const nextW = Math.max(
          88,
          Math.min(maxW, Math.round(startWidthNorm + dxNorm))
        );
        setEditingText((prev) => (prev ? { ...prev, width: nextW } : prev));
      } else {
        const delta = Math.abs(dyNorm) > Math.abs(dxNorm) ? dyNorm : dxNorm * 0.45;
        const nextSize = clampFontSize(startFontSize + delta * 0.25);
        setTextFormatting((prev) => ({ ...prev, fontSize: nextSize }));
        setEditingText((prev) =>
          prev ? { ...prev, fontSize: nextSize } : prev
        );
      }
    };

    const onUp = () => {
      textControlDraggingRef.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      textAreaRef.current?.focus();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  return (
    <section
      ref={fullscreenSectionRef}
      aria-labelledby={pages.length === 0 ? 'solving-heading' : undefined}
      aria-label={pages.length > 0 ? 'Solving Workspace' : undefined}
      className={
        isFullscreen && pages.length > 0
          ? 'fixed inset-0 z-50 h-[100dvh] w-screen flex flex-col bg-white overflow-hidden'
          : 'space-y-4'
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleFileInputChange}
        className="sr-only"
        aria-label="Upload PDF file for solving"
      />

      {/* Top Header */}
      {pages.length === 0 ? (
        <div>
          <h1
            id="solving-heading"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance"
          >
            Solving Workspace
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Upload any PDF exam paper up to {MAX_PDF_PAGES} pages, solve directly
            beside your tool dock with smooth ink, formatted answer boxes, and
            shapes, then export as .pdf or grade with AI Examiner.
          </p>
        </div>
      ) : isFullscreen ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5 py-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <input
              id="solve-doc-title"
              aria-label="Worksheet title"
              type="text"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              className="min-w-[120px] flex-1 sm:flex-none sm:w-56 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 font-display text-sm font-bold tracking-tight text-slate-900 hover:border-slate-200 focus:border-blue-800 focus:bg-slate-50 focus:outline-none truncate"
            />
            {renderPageNavigator(true)}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0 w-full sm:w-auto sm:justify-end">
            <button
              type="button"
              onClick={handleAddBlankWorkingPage}
              disabled={pages.length >= MAX_PDF_PAGES}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>+ Blank</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadSolvedPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {exportingPdf ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{exportingPdf ? 'Exporting...' : 'Download .PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (onSwitchToAiCheck) {
                  toggleFullscreen();
                  onSwitchToAiCheck();
                  return;
                }
                if (!user || !user.emailVerified) {
                  toggleFullscreen();
                  onRequireAuth();
                  return;
                }
                setShowSavePanel((s) => !s);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-900 whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI Check</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Exit Full Screen"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sm:hidden">Exit</span>
              <span className="hidden sm:inline">Exit Full Screen</span>
            </button>
          </div>
        </div>
      ) : embeddedPaper ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {editedPageCount} {editedPageCount === 1 ? 'page' : 'pages'} edited
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddBlankWorkingPage}
              disabled={pages.length >= MAX_PDF_PAGES}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>+ Blank Page</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadSolvedPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {exportingPdf ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{exportingPdf ? 'Building PDF...' : 'Download .PDF'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:px-4 sm:py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-0.5">
            <label htmlFor="solve-doc-title" className="sr-only">
              Worksheet title
            </label>
            <input
              id="solve-doc-title"
              type="text"
              value={docTitle}
              onChange={(e) => {
                setDocTitle(e.target.value);
                onTitleChange?.(e.target.value);
              }}
              className="w-full max-w-md rounded-md border border-transparent bg-transparent px-1.5 py-0.5 font-display text-lg font-bold tracking-tight text-slate-900 hover:border-slate-200 focus:border-blue-800 focus:bg-slate-50 focus:outline-none"
            />
            <p className="px-1.5 text-xs text-slate-500 font-mono tabular-nums">
              {pages.length} {pages.length === 1 ? 'page' : 'pages'} ·{' '}
              {editedPageCount} {editedPageCount === 1 ? 'page' : 'pages'} edited
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 w-full sm:w-auto sm:justify-end">
            <button
              type="button"
              onClick={() => {
                if (editingText) commitActiveTextEditor();
                if (isFullscreen) toggleFullscreen();
                setPages([]);
                setHistories({});
                setSelectedId(null);
                setShowSavePanel(false);
                setStatusNotice(null);
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              title="Return to PDF / library picker"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sources</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open PDF</span>
            </button>

            <button
              type="button"
              onClick={handleAddBlankWorkingPage}
              disabled={pages.length >= MAX_PDF_PAGES}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>+ Blank Page</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadSolvedPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {exportingPdf ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{exportingPdf ? 'Building PDF...' : 'Download .PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!user || !user.emailVerified) {
                  onRequireAuth();
                  return;
                }
                setShowSavePanel((s) => !s);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-900 whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save &amp; Check with AI</span>
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 shrink-0"
        >
          {errorMsg}
        </div>
      )}

      {pageCapNotice && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 shrink-0">
          {pageCapNotice}
        </div>
      )}

      {statusNotice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900 shrink-0">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss notification"
            className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-950 shrink-0"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Save Solved Paper to Firestore & Send to AI Studio Drawer */}
      {showSavePanel && pages.length > 0 && (
        <form
          onSubmit={(e) => void handleSaveToAiStudio(e)}
          className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shrink-0"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Save Solved Paper &amp; Open in AI Examiner Studio
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Flattens your handwritten work onto the pages, saves to your
                account, and opens Paper Studio so MarkMate can mark every page.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSavePanel(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div>
              <label
                htmlFor="solve-save-board"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Exam Board
              </label>
              <select
                id="solve-save-board"
                value={saveBoard}
                onChange={(e) => setSaveBoard(e.target.value as ExamBoard)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
              >
                {EXAM_BOARDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="solve-save-subject"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Subject
              </label>
              <input
                id="solve-save-subject"
                type="text"
                value={saveSubject}
                onChange={(e) => setSaveSubject(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="solve-save-code"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Paper Code
              </label>
              <input
                id="solve-save-code"
                type="text"
                value={saveCode}
                onChange={(e) => setSaveCode(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="solve-save-session"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Session
              </label>
              <input
                id="solve-save-session"
                type="text"
                value={saveSession}
                onChange={(e) => setSaveSession(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="solve-save-level"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Level
              </label>
              <input
                id="solve-save-level"
                type="text"
                value={saveLevel}
                onChange={(e) => setSaveLevel(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="solve-save-marks"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Total Marks
              </label>
              <input
                id="solve-save-marks"
                type="number"
                min={1}
                max={300}
                value={saveTotalMarks}
                onChange={(e) => setSaveTotalMarks(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={saveCommunityShared}
                onChange={(e) => setSaveCommunityShared(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
              />
              <span>Share solved script in community library</span>
            </label>

            <button
              type="submit"
              disabled={savingToStudio}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {savingToStudio ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Saving {pages.length} solved pages...</span>
                </>
              ) : (
                <>
                  <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save &amp; Grade in Studio</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Empty Entry State vs Active Side-by-Side Stage (PDF Left, Ordered Tools Right) */}
      {pages.length === 0 ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Primary PDF Dropzone */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDrop}
              onClick={() => !extracting && fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (!extracting) fileInputRef.current?.click();
                }
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center transition-colors ${
                isDragOver
                  ? 'border-blue-800 bg-blue-50/60'
                  : 'border-slate-300 bg-slate-50 hover:border-blue-800 hover:bg-slate-100/70'
              }`}
            >
              {extracting ? (
                <>
                  <Loader2
                    className="h-9 w-9 animate-spin text-blue-800"
                    aria-hidden="true"
                  />
                  <p className="mt-3 font-display text-sm font-semibold text-slate-900">
                    Preparing PDF pages for solving...
                  </p>
                  {extractProgress && (
                    <p className="mt-1 text-xs font-mono tabular-nums text-slate-600">
                      Page {extractProgress.current} of {extractProgress.total}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <Upload
                    className="h-9 w-9 text-blue-800"
                    aria-hidden="true"
                  />
                  <p className="mt-3 font-display text-base font-semibold text-slate-900">
                    Drop a PDF past paper here or click to browse
                  </p>
                  <p className="mt-1.5 text-xs text-slate-500 max-w-md">
                    Works offline in your browser for up to {MAX_PDF_PAGES} pages
                    — write with pen, format answer text boxes, draw diagrams,
                    and export as .pdf.
                  </p>
                </>
              )}
            </div>

            <div className="border-t border-slate-100 pt-4">
              <p className="text-xs font-semibold text-slate-900 mb-2.5">
                Or start solving right away on a blank sheet
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleStartBlankWorksheet('lined')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  <FileText
                    className="h-3.5 w-3.5 text-blue-800"
                    aria-hidden="true"
                  />
                  <span>Lined Paper</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStartBlankWorksheet('grid')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  <FileText
                    className="h-3.5 w-3.5 text-emerald-700"
                    aria-hidden="true"
                  />
                  <span>Math Grid Paper</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStartBlankWorksheet('none')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  <FileText
                    className="h-3.5 w-3.5 text-slate-600"
                    aria-hidden="true"
                  />
                  <span>Plain White Sheet</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right: Load Existing Paper from MarkMate Library */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Solve a Paper from Library
              </h2>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {papers.length} available
              </span>
            </div>

            {papers.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-2">
                <p>No library papers loaded yet.</p>
                {!user && (
                  <button
                    type="button"
                    onClick={onRequireAuth}
                    className="inline-flex items-center gap-1.5 font-semibold text-blue-800 hover:underline"
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign in to access your papers</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto -mx-2 px-2">
                {papers.slice(0, 12).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void handleLoadLibraryPaper(p)}
                    disabled={extracting}
                    className="w-full py-3 text-left flex items-start justify-between gap-3 hover:bg-slate-50 rounded-lg px-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-900">
                        {p.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                        {p.board} · {p.paperCode} · {p.pages.length}{' '}
                        {p.pages.length === 1 ? 'page' : 'pages'}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 shrink-0 pt-0.5">
                      <BookOpen className="h-3 w-3" aria-hidden="true" />
                      <span>Solve</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Quick-Access Tool Strip (hidden on lg+ desktop where dock sits on the right) */}
          {!isFullscreen && (
            <div
              aria-label="Quick drawing tools"
              className="lg:hidden flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-slate-200 bg-white p-1.5"
            >
              <button
                type="button"
                onClick={handleUndo}
                disabled={currentHistory.past.length === 0}
                aria-label="Undo"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35"
              >
                <Undo2 className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={currentHistory.future.length === 0}
                aria-label="Redo"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35"
              >
                <Redo2 className="h-4 w-4" aria-hidden="true" />
              </button>

              <span
                aria-hidden="true"
                className="mx-0.5 h-5 w-px bg-slate-200 shrink-0"
              />

              {(
                [
                  { id: 'pen', label: 'Pen', icon: PenTool },
                  { id: 'highlighter', label: 'Hi', icon: Highlighter },
                  { id: 'text', label: 'Text', icon: Type },
                  { id: 'eraser', label: 'Erase', icon: Eraser },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = activeTool === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (editingText) commitActiveTextEditor();
                      setActiveTool(t.id);
                      setSelectedId(null);
                    }}
                    aria-pressed={active}
                    className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.label}</span>
                  </button>
                );
              })}

              <span
                aria-hidden="true"
                className="mx-0.5 h-5 w-px bg-slate-200 shrink-0"
              />

              <button
                type="button"
                onClick={() => setMobileToolsExpanded((prev) => !prev)}
                aria-expanded={mobileToolsExpanded}
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mobileToolsExpanded
                    ? 'border-blue-800 bg-blue-50 text-blue-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-slate-300 shrink-0"
                  style={{ backgroundColor: displayedColor }}
                  aria-hidden="true"
                />
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tools</span>
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Full Screen"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Side-by-Side Split: PDF Stage Left, Ordered Tool Dock Right */}
          <div
            className={
              isFullscreen
                ? 'flex-1 min-h-0 flex flex-col lg:flex-row items-stretch gap-0 overflow-hidden'
                : 'flex flex-col lg:flex-row items-start gap-3 sm:gap-4'
            }
          >
            {/* LEFT: Worksheet Canvas Stage + Page Navigator */}
            <div
              data-testid="solving-pdf-stage"
              className={`flex-1 min-w-0 w-full flex flex-col ${
                isFullscreen ? 'min-h-0 h-full gap-0' : 'gap-2.5 sm:gap-3'
              }`}
            >

            <div
              ref={stageViewportRef}
              className={
                isFullscreen
                  ? 'flex-1 min-h-0 flex bg-slate-100 p-1.5 sm:p-3 overflow-auto overscroll-contain'
                  : 'flex rounded-xl border border-slate-200 bg-slate-100/80 p-1.5 sm:p-5 overflow-auto overscroll-contain max-h-[72vh] sm:max-h-[78vh]'
              }
            >
              {currentPage && (
                <div
                  className="m-auto relative bg-white border border-slate-300 shadow-sm select-none touch-none shrink-0"
                  style={sheetBoxStyle}
                >
                  {/* Underlying PDF / Worksheet Page Image */}
                  <img
                    src={currentPage.imageDataUrl}
                    alt={`Worksheet page ${currentPage.pageNumber}`}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    className="block w-full h-auto pointer-events-none select-none"
                  />

                  {/* Optional Lined / Grid Overlay */}
                  {currentPage.guide === 'lined' && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        backgroundImage:
                          'repeating-linear-gradient(to bottom, transparent, transparent 35px, rgba(148, 163, 184, 0.25) 35px, rgba(148, 163, 184, 0.25) 36px)',
                      }}
                    />
                  )}
                  {currentPage.guide === 'grid' && (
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

                  {/* Committed Vector Elements SVG Layer */}
                  <svg
                    ref={svgRef}
                    viewBox={`0 0 ${NORM_SPACE_WIDTH} ${normHeight}`}
                    className={`absolute inset-0 h-full w-full touch-none select-none ${
                      activeTool === 'select'
                        ? 'cursor-default'
                        : activeTool === 'text'
                          ? 'cursor-text'
                          : 'cursor-crosshair'
                    }`}
                  >
                    <CommittedElementsLayer
                      elements={displayedElements}
                      editingTextId={editingText?.id ?? null}
                      selectedId={selectedId}
                      showSelectionBox={activeTool === 'select'}
                      movingGroupRef={movingGroupRef}
                    />
                  </svg>

                  {/* Zero-Lag Synchronous 2D GPU Live Preview Layer */}
                  <canvas
                    ref={liveCanvasRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  />

                  {/* GPU-Composited Eraser Ring Cursor (never lags OS cursor or redraws canvas) */}
                  <div
                    ref={eraserCursorRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 top-0 z-10 hidden rounded-full border border-dashed border-red-600/80 bg-red-500/10 will-change-transform"
                  />

                  {/* Active Inline Text / Equation Box Editor (transparent & auto-sized) */}
                  {editingText && (() => {
                    const edPadX = editingText.boxStyle === 'plain' ? 4 : 10;
                    const edPadY = editingText.boxStyle === 'plain' ? 2 : 7;
                    const boxLeftNorm = Math.max(0, editingText.x - edPadX);
                    const boxTopNorm = Math.max(0, editingText.y - edPadY);
                    return (
                    <div
                      data-text-editor-root="true"
                      className="absolute z-20"
                      style={{
                        left: `${(boxLeftNorm / NORM_SPACE_WIDTH) * 100}%`,
                        top: `${(boxTopNorm / normHeight) * 100}%`,
                        maxWidth: `calc(${((NORM_SPACE_WIDTH - boxLeftNorm - 12) / NORM_SPACE_WIDTH) * 100}%)`,
                      }}
                    >
                      {/* Compact floating micro-bar (Move, A-, size, A+, Done) */}
                      <div
                        data-text-control="true"
                        onMouseDown={(e) => e.preventDefault()}
                        className={`absolute left-0 flex items-center gap-0.5 rounded-md bg-slate-900/90 px-1 py-0.5 text-[11px] font-medium text-white shadow-sm backdrop-blur-xs whitespace-nowrap ${
                          editingText.y < 60
                            ? 'top-full mt-1.5'
                            : 'bottom-full mb-1.5'
                        }`}
                      >
                        <button
                          type="button"
                          aria-label="Drag text box"
                          title="Drag to move text box"
                          onPointerDown={(e) => startTextControlDrag('move', e)}
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white cursor-grab active:cursor-grabbing"
                        >
                          <GripHorizontal
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </button>
                        <span
                          aria-hidden="true"
                          className="mx-0.5 h-3 w-px bg-slate-700"
                        />
                        <button
                          type="button"
                          aria-label="Smaller text"
                          onClick={() =>
                            handleChangeTextFormatting({
                              fontSize: editingText.fontSize - 2,
                            })
                          }
                          className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-slate-800 hover:text-white"
                        >
                          A-
                        </button>
                        <span className="px-1 font-mono text-[10px] tabular-nums text-slate-300">
                          {editingText.fontSize}
                        </span>
                        <button
                          type="button"
                          aria-label="Larger text"
                          onClick={() =>
                            handleChangeTextFormatting({
                              fontSize: editingText.fontSize + 2,
                            })
                          }
                          className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-slate-800 hover:text-white"
                        >
                          A+
                        </button>
                        <span
                          aria-hidden="true"
                          className="mx-0.5 h-3 w-px bg-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => commitActiveTextEditor()}
                          className="rounded bg-blue-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-blue-600"
                        >
                          Done
                        </button>
                      </div>

                      <div className="relative inline-block">
                        <textarea
                          ref={textAreaRef}
                          aria-label="Answer text input"
                          value={editingText.value}
                          onChange={(e) =>
                            setEditingText({
                              ...editingText,
                              value: e.target.value,
                            })
                          }
                          onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                              e.preventDefault();
                              commitActiveTextEditor();
                            }
                          }}
                          onBlur={(e) => {
                            if (textControlDraggingRef.current) return;
                            const nextTarget =
                              e.relatedTarget as HTMLElement | null;
                            if (
                              nextTarget &&
                              (nextTarget.closest('[role="toolbar"]') ||
                                nextTarget.closest(
                                  '[data-text-editor-root="true"]'
                                ))
                            ) {
                              return;
                            }
                            commitActiveTextEditor();
                          }}
                          placeholder="Type..."
                          className={`block resize-none overflow-hidden focus:outline-none placeholder:text-slate-400/70 placeholder:font-normal ${
                            editingText.boxStyle === 'plain'
                              ? 'rounded-xs border border-dashed border-blue-700/50'
                              : 'rounded-lg border'
                          }`}
                          style={{
                            color: editingText.color,
                            fontFamily: resolveSolveFontCss(
                              editingText.fontFamily
                            ),
                            fontSize: `${Math.max(8, editingText.fontSize * liveScale)}px`,
                            fontWeight:
                              editingText.fontWeight === 'normal' ? 500 : 700,
                            fontStyle: editingText.fontStyle,
                            lineHeight: 1.28,
                            padding:
                              editingText.boxStyle === 'plain'
                                ? `${Math.max(1, Math.round(2 * liveScale))}px ${Math.max(2, Math.round(4 * liveScale))}px`
                                : `${Math.max(3, Math.round(7 * liveScale))}px ${Math.max(5, Math.round(10 * liveScale))}px`,
                            backgroundColor:
                              editingText.boxStyle === 'tinted'
                                ? hexToRgba(editingText.color, 0.08)
                                : 'transparent',
                            borderColor:
                              editingText.boxStyle === 'card'
                                ? 'rgba(100, 116, 139, 0.65)'
                                : editingText.boxStyle === 'tinted'
                                  ? hexToRgba(editingText.color, 0.36)
                                  : undefined,
                          }}
                        />

                        {/* Right-edge horizontal resize handle (wrap/widen box) */}
                        <button
                          type="button"
                          aria-label="Resize text box width"
                          title="Drag horizontally to resize text width"
                          onMouseDown={(e) => e.preventDefault()}
                          onPointerDown={(e) =>
                            startTextControlDrag('width', e)
                          }
                          className="absolute -right-1.5 top-1/2 -translate-y-1/2 h-5 w-2.5 rounded-full border border-white bg-blue-700 shadow-xs hover:bg-blue-800 cursor-ew-resize"
                        />

                        {/* Bottom-right diagonal handle (scale font size) */}
                        <button
                          type="button"
                          aria-label="Scale text size"
                          title="Drag to resize font"
                          onMouseDown={(e) => e.preventDefault()}
                          onPointerDown={(e) =>
                            startTextControlDrag('scale', e)
                          }
                          className="absolute -bottom-1.5 -right-1.5 h-3 w-3 rounded-xs border border-white bg-blue-700 shadow-xs hover:bg-blue-800 cursor-nwse-resize"
                        />
                      </div>
                    </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {!isFullscreen && (
              <div className="flex flex-wrap items-center justify-center sm:justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 sm:px-4">
                {renderPageNavigator(false)}

                <div className="hidden sm:block text-xs text-slate-500">
                  Hold{' '}
                  <span className="font-mono font-semibold text-slate-700">
                    Shift
                  </span>{' '}
                  for 45° lines &amp; squares · Double-click text in Select mode
                  to edit
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Ordered Tool & Text Formatting Dock */}
          <div
            data-testid="solving-tools-dock"
            className={`w-full lg:w-[296px] xl:w-[308px] shrink-0 ${
              isFullscreen
                ? 'max-h-[40vh] lg:max-h-full overflow-y-auto border-t lg:border-t-0 lg:border-l border-slate-200 bg-white'
                : `${mobileToolsExpanded ? 'order-first lg:order-none' : ''} lg:sticky lg:top-4`
            }`}
          >
            <SolvingRightDock
              dockVariant={isFullscreen ? 'flush' : 'card'}
              activeTool={activeTool}
              onSelectTool={(tool) => {
                if (editingText) commitActiveTextEditor();
                setActiveTool(tool);
                if (tool !== 'select') setSelectedId(null);
              }}
              activeColor={displayedColor}
              onSelectColor={handleSelectColor}
              penStrokeWidth={penStrokeWidth}
              highlighterWidth={highlighterWidth}
              onChangeStrokeWidth={handleChangeStrokeWidth}
              onApplyStrokePreset={handleApplyStrokePreset}
              textFormatting={displayedTextFormatting}
              onChangeTextFormatting={handleChangeTextFormatting}
              isEditingTextTarget={Boolean(editingText || selectedTextElement)}
              canUndo={currentHistory.past.length > 0}
              canRedo={currentHistory.future.length > 0}
              hasSelection={Boolean(selectedId)}
              hasElementsOnPage={currentHistory.present.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onDeleteSelected={handleDeleteSelected}
              onClearPage={handleClearPage}
              zoomSetting={zoomSetting}
              onChangeZoom={setZoomSetting}
              guidePattern={currentPage?.guide ?? 'none'}
              onSelectGuide={handleSelectGuide}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
            />
          </div>
        </div>
        </>
      )}
    </section>
  );
});

