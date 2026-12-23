import {
  ArrowUpRight,
  Bold,
  Check,
  ChevronDown,
  Circle,
  Eraser,
  Highlighter,
  Italic,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  PenTool,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  MAX_HIGHLIGHTER_WIDTH,
  MAX_PEN_STROKE_WIDTH,
  MAX_TEXT_FONT_SIZE,
  MIN_HIGHLIGHTER_WIDTH,
  MIN_PEN_STROKE_WIDTH,
  MIN_TEXT_FONT_SIZE,
  SOLVE_COLORS,
  SOLVE_FONT_OPTIONS,
  SOLVE_TEXT_BOX_OPTIONS,
  STROKE_PRESETS,
  ZOOM_STEPS,
  type PageGuidePattern,
  type SolveFontFamily,
  type SolveTextBoxStyle,
  type SolveZoomSetting,
  type SolvingTool,
  type TextFormattingState,
} from '../utils/solvingEditor';

type EditToolId = 'select' | 'pen' | 'highlighter' | 'text' | 'eraser';
type ShapeToolId = 'line' | 'arrow' | 'rect' | 'circle';

const EDIT_TOOL_OPTIONS: ReadonlyArray<{
  id: EditToolId;
  shortLabel: string;
  label: string;
  shortcut: string;
  icon: typeof PenTool;
}> = [
  {
    id: 'select',
    shortLabel: 'Select',
    label: 'Select & Move',
    shortcut: 'V',
    icon: MousePointer2,
  },
  {
    id: 'pen',
    shortLabel: 'Pen',
    label: 'Pen Ink',
    shortcut: 'P',
    icon: PenTool,
  },
  {
    id: 'highlighter',
    shortLabel: 'Highlight',
    label: 'Highlighter',
    shortcut: 'H',
    icon: Highlighter,
  },
  {
    id: 'text',
    shortLabel: 'Text',
    label: 'Text Answer',
    shortcut: 'T',
    icon: Type,
  },
  {
    id: 'eraser',
    shortLabel: 'Eraser',
    label: 'Eraser',
    shortcut: 'E',
    icon: Eraser,
  },
];

const SHAPE_TOOL_OPTIONS: ReadonlyArray<{
  id: ShapeToolId;
  shortLabel: string;
  label: string;
  shortcut: string;
  icon: typeof Minus;
}> = [
  {
    id: 'line',
    shortLabel: 'Line',
    label: 'Straight Line',
    shortcut: 'L',
    icon: Minus,
  },
  {
    id: 'arrow',
    shortLabel: 'Arrow',
    label: 'Arrow Vector',
    shortcut: 'A',
    icon: ArrowUpRight,
  },
  {
    id: 'rect',
    shortLabel: 'Box',
    label: 'Rectangle Box',
    shortcut: 'R',
    icon: Square,
  },
  {
    id: 'circle',
    shortLabel: 'Circle',
    label: 'Circle / Ellipse',
    shortcut: 'C',
    icon: Circle,
  },
];

const GUIDE_OPTIONS: ReadonlyArray<{
  id: PageGuidePattern;
  label: string;
}> = [
  { id: 'none', label: 'Off' },
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Grid' },
];

function isEditTool(tool: SolvingTool): tool is EditToolId {
  return (
    tool === 'select' ||
    tool === 'pen' ||
    tool === 'highlighter' ||
    tool === 'text' ||
    tool === 'eraser'
  );
}

function isShapeTool(tool: SolvingTool): tool is ShapeToolId {
  return (
    tool === 'line' ||
    tool === 'arrow' ||
    tool === 'rect' ||
    tool === 'circle'
  );
}

interface SolvingRightDockProps {
  activeTool: SolvingTool;
  onSelectTool: (tool: SolvingTool) => void;
  activeColor: string;
  onSelectColor: (hex: string) => void;
  penStrokeWidth: number;
  highlighterWidth: number;
  onChangeStrokeWidth: (width: number) => void;
  onApplyStrokePreset: (presetId: 'thin' | 'medium' | 'thick') => void;
  textFormatting: TextFormattingState;
  onChangeTextFormatting: (patch: Partial<TextFormattingState>) => void;
  isEditingTextTarget: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  hasElementsOnPage: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onClearPage: () => void;
  zoomSetting: SolveZoomSetting;
  onChangeZoom: (nextZoom: SolveZoomSetting) => void;
  guidePattern: PageGuidePattern;
  onSelectGuide: (guide: PageGuidePattern) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  dockVariant?: 'card' | 'flush';
}

export function SolvingRightDock({
  activeTool,
  onSelectTool,
  activeColor,
  onSelectColor,
  penStrokeWidth,
  highlighterWidth,
  onChangeStrokeWidth,
  onApplyStrokePreset,
  textFormatting,
  onChangeTextFormatting,
  isEditingTextTarget,
  canUndo,
  canRedo,
  hasSelection,
  hasElementsOnPage,
  onUndo,
  onRedo,
  onDeleteSelected,
  onClearPage,
  zoomSetting,
  onChangeZoom,
  guidePattern,
  onSelectGuide,
  isFullscreen,
  onToggleFullscreen,
  dockVariant = 'card',
}: SolvingRightDockProps) {
  const [openDropdown, setOpenDropdown] = useState<'edit' | 'shapes' | null>(
    null
  );
  const [lastEditTool, setLastEditTool] = useState<EditToolId>('pen');
  const [lastShapeTool, setLastShapeTool] = useState<ShapeToolId>('arrow');
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isEditTool(activeTool)) {
      setLastEditTool(activeTool);
    } else if (isShapeTool(activeTool)) {
      setLastShapeTool(activeTool);
    }
  }, [activeTool]);

  useEffect(() => {
    if (!openDropdown) return;
    const onPointerDown = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openDropdown]);

  const editGroupActive = isEditTool(activeTool);
  const shapeGroupActive = isShapeTool(activeTool);

  const displayedEditOption =
    EDIT_TOOL_OPTIONS.find(
      (t) => t.id === (editGroupActive ? activeTool : lastEditTool)
    ) ?? EDIT_TOOL_OPTIONS[1];
  const displayedShapeOption =
    SHAPE_TOOL_OPTIONS.find(
      (s) => s.id === (shapeGroupActive ? activeTool : lastShapeTool)
    ) ?? SHAPE_TOOL_OPTIONS[1];

  const ActiveEditIcon = displayedEditOption.icon;
  const ActiveShapeIcon = displayedShapeOption.icon;

  const isHighlighterMode = activeTool === 'highlighter';
  const currentStrokeWidth = isHighlighterMode
    ? highlighterWidth
    : penStrokeWidth;
  const strokeMin = isHighlighterMode
    ? MIN_HIGHLIGHTER_WIDTH
    : MIN_PEN_STROKE_WIDTH;
  const strokeMax = isHighlighterMode
    ? MAX_HIGHLIGHTER_WIDTH
    : MAX_PEN_STROKE_WIDTH;

  const effectiveNumericZoom = zoomSetting === 'fit' ? 100 : zoomSetting;
  const currentZoomIndex = ZOOM_STEPS.indexOf(effectiveNumericZoom);
  const canZoomOut =
    zoomSetting === 'fit'
      ? true
      : currentZoomIndex > 0;
  const canZoomIn =
    zoomSetting === 'fit'
      ? true
      : currentZoomIndex !== -1 && currentZoomIndex < ZOOM_STEPS.length - 1;

  function stepZoom(direction: -1 | 1) {
    if (zoomSetting === 'fit') {
      onChangeZoom(direction === 1 ? 100 : 75);
      return;
    }
    const nextIdx = currentZoomIndex + direction;
    if (nextIdx >= 0 && nextIdx < ZOOM_STEPS.length) {
      onChangeZoom(ZOOM_STEPS[nextIdx]);
    }
  }

  return (
    <aside
      ref={dockRef}
      role="toolbar"
      aria-label="PDF Solving editing dock"
      className={
        dockVariant === 'flush'
          ? 'h-full bg-white divide-y divide-slate-100'
          : 'rounded-xl border border-slate-200 bg-white divide-y divide-slate-100'
      }
    >
      {/* Quick History & Actions */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:pointer-events-none"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:pointer-events-none"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {hasSelection && (
            <button
              type="button"
              onClick={onDeleteSelected}
              title="Delete selected item (Del)"
              aria-label="Delete selected"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-medium text-red-700 hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClearPage}
            disabled={!hasElementsOnPage}
            title="Clear all edits on this page"
            aria-label="Clear Page"
            className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap shrink-0"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Tools & Shapes Dropdown Selectors */}
      <div className="px-3.5 py-3 space-y-1.5">
        <div className="relative grid grid-cols-2 gap-2">
          {/* Edit Tools Dropdown */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-slate-500">
              Edit Tools
            </span>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openDropdown === 'edit'}
              aria-label={`Edit Tools: ${displayedEditOption.label}`}
              onClick={() =>
                setOpenDropdown((cur) => (cur === 'edit' ? null : 'edit'))
              }
              className={`w-full flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                editGroupActive
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <ActiveEditIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{displayedEditOption.shortLabel}</span>
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                  openDropdown === 'edit' ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          </div>

          {/* Shapes Dropdown */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-slate-500">
              Shapes
            </span>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openDropdown === 'shapes'}
              aria-label={`Shapes: ${displayedShapeOption.label}`}
              onClick={() =>
                setOpenDropdown((cur) => (cur === 'shapes' ? null : 'shapes'))
              }
              className={`w-full flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                shapeGroupActive
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <ActiveShapeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{displayedShapeOption.shortLabel}</span>
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                  openDropdown === 'shapes' ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          </div>

          {/* Floating Edit Tools Menu */}
          {openDropdown === 'edit' && (
            <div
              role="menu"
              aria-label="Edit tools menu"
              className="absolute left-0 right-0 top-full z-30 mt-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg space-y-0.5"
            >
              {EDIT_TOOL_OPTIONS.map((tool) => {
                const Icon = tool.icon;
                const selected = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelectTool(tool.id);
                      setOpenDropdown(null);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'bg-blue-50 text-blue-900'
                        : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="text-xs font-medium truncate">
                        {tool.label}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-[10px] text-slate-400">
                        {tool.shortcut}
                      </span>
                      {selected && (
                        <Check
                          className="h-3.5 w-3.5 text-blue-800"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Floating Shapes Menu */}
          {openDropdown === 'shapes' && (
            <div
              role="menu"
              aria-label="Shapes menu"
              className="absolute left-0 right-0 top-full z-30 mt-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg space-y-0.5"
            >
              {SHAPE_TOOL_OPTIONS.map((shape) => {
                const Icon = shape.icon;
                const selected = activeTool === shape.id;
                return (
                  <button
                    key={shape.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelectTool(shape.id);
                      setOpenDropdown(null);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'bg-blue-50 text-blue-900'
                        : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="text-xs font-medium truncate">
                        {shape.label}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-[10px] text-slate-400">
                        {shape.shortcut}
                      </span>
                      {selected && (
                        <Check
                          className="h-3.5 w-3.5 text-blue-800"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                );
              })}
              <div className="border-t border-slate-100 mt-1 pt-1 px-2.5 py-0.5 text-[10px] text-slate-400">
                Hold Shift to snap lines or squares
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Color & Stroke */}
      <div className="px-3.5 py-3 space-y-2.5">
        <div
          className="flex items-center justify-between gap-1.5"
          role="group"
          aria-label="Ink color"
        >
          {SOLVE_COLORS.map((c) => {
            const selected = activeColor.toLowerCase() === c.hex.toLowerCase();
            return (
              <button
                key={c.hex}
                type="button"
                onClick={() => onSelectColor(c.hex)}
                aria-label={c.label}
                aria-pressed={selected}
                title={c.label}
                className={`h-7 w-7 sm:h-6 sm:w-6 rounded-full border transition-transform shrink-0 ${
                  selected
                    ? 'scale-110 border-slate-900 ring-2 ring-slate-900/20'
                    : 'border-slate-300 hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            );
          })}

          <label
            title="Custom color picker"
            className="relative inline-flex h-7 w-7 sm:h-6 sm:w-6 cursor-pointer items-center justify-center rounded-full border border-slate-300 bg-white hover:border-slate-500 shrink-0 overflow-hidden"
          >
            <input
              type="color"
              aria-label="Custom ink color"
              value={activeColor}
              onChange={(e) => onSelectColor(e.target.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span
              aria-hidden="true"
              className="h-4 w-4 rounded-full border border-slate-200"
              style={{
                background:
                  'conic-gradient(from 0deg, #dc2626, #eab308, #047857, #1d4ed8, #dc2626)',
              }}
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="solve-stroke-slider"
              className="font-medium text-slate-500"
            >
              {isHighlighterMode ? 'Highlighter' : 'Stroke'}
            </label>
            <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700">
              {currentStrokeWidth.toFixed(1)}px
            </span>
          </div>
          <input
            id="solve-stroke-slider"
            type="range"
            min={strokeMin}
            max={strokeMax}
            step={isHighlighterMode ? 2 : 0.4}
            value={currentStrokeWidth}
            onChange={(e) => onChangeStrokeWidth(Number(e.target.value))}
            className="w-full accent-slate-900 cursor-pointer h-1.5"
          />
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-0.5">
            {STROKE_PRESETS.map((preset) => {
              const targetVal = isHighlighterMode
                ? preset.highlighterWidth
                : preset.penWidth;
              const isNear = Math.abs(currentStrokeWidth - targetVal) < 0.6;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onApplyStrokePreset(preset.id)}
                  className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                    isNear
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Text Formatting */}
      <div className="px-3.5 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-500">Text</span>
          {isEditingTextTarget && (
            <span className="text-[11px] font-medium text-blue-800">
              Editing box
            </span>
          )}
        </div>

        <div className="relative">
          <label htmlFor="solve-font-family" className="sr-only">
            Font Family
          </label>
          <select
            id="solve-font-family"
            value={textFormatting.fontFamily}
            onChange={(e) =>
              onChangeTextFormatting({
                fontFamily: e.target.value as SolveFontFamily,
              })
            }
            className="w-full appearance-none rounded-lg border border-slate-200 bg-slate-50/70 pl-2.5 pr-8 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100 focus:border-blue-800 focus:bg-white focus:outline-none"
          >
            {SOLVE_FONT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
        </div>

        <div className="flex items-center gap-2">
          <input
            id="solve-font-size-slider"
            aria-label="Text size slider"
            type="range"
            min={MIN_TEXT_FONT_SIZE}
            max={MAX_TEXT_FONT_SIZE}
            step={1}
            value={textFormatting.fontSize}
            onChange={(e) =>
              onChangeTextFormatting({ fontSize: Number(e.target.value) })
            }
            className="flex-1 accent-slate-900 cursor-pointer h-1.5 min-w-0"
          />

          <div className="flex items-center rounded-lg border border-slate-200 bg-white shrink-0">
            <button
              type="button"
              aria-label="Decrease font size"
              onClick={() =>
                onChangeTextFormatting({
                  fontSize: Math.max(
                    MIN_TEXT_FONT_SIZE,
                    textFormatting.fontSize - 2
                  ),
                })
              }
              disabled={textFormatting.fontSize <= MIN_TEXT_FONT_SIZE}
              className="px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-35"
            >
              A-
            </button>
            <span className="px-1.5 font-mono text-[11px] font-semibold tabular-nums text-slate-900">
              {textFormatting.fontSize}
            </span>
            <button
              type="button"
              aria-label="Increase font size"
              onClick={() =>
                onChangeTextFormatting({
                  fontSize: Math.min(
                    MAX_TEXT_FONT_SIZE,
                    textFormatting.fontSize + 2
                  ),
                })
              }
              disabled={textFormatting.fontSize >= MAX_TEXT_FONT_SIZE}
              className="px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-35"
            >
              A+
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Bold text"
            aria-pressed={textFormatting.fontWeight === 'bold'}
            onClick={() =>
              onChangeTextFormatting({
                fontWeight:
                  textFormatting.fontWeight === 'bold' ? 'normal' : 'bold',
              })
            }
            className={`inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg border text-xs transition-colors shrink-0 ${
              textFormatting.fontWeight === 'bold'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Bold className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label="Italic text"
            aria-pressed={textFormatting.fontStyle === 'italic'}
            onClick={() =>
              onChangeTextFormatting({
                fontStyle:
                  textFormatting.fontStyle === 'italic' ? 'normal' : 'italic',
              })
            }
            className={`inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg border text-xs transition-colors shrink-0 ${
              textFormatting.fontStyle === 'italic'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Italic className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <div
            role="group"
            aria-label="Answer box type"
            className="flex flex-1 rounded-lg bg-slate-100 p-0.5"
          >
            {SOLVE_TEXT_BOX_OPTIONS.map((opt) => {
              const selected = textFormatting.boxStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    onChangeTextFormatting({
                      boxStyle: opt.id as SolveTextBoxStyle,
                    })
                  }
                  className={`flex-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Page Guide & View */}
      <div className="px-3.5 py-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-500 shrink-0">
            Paper:
          </span>
          <div
            role="group"
            aria-label="Page guide pattern"
            className="grid flex-1 grid-cols-3 rounded-lg bg-slate-100 p-0.5"
          >
            {GUIDE_OPTIONS.map((opt) => {
              const selected = guidePattern === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectGuide(opt.id)}
                  className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                    selected
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeZoom('fit')}
            aria-pressed={zoomSetting === 'fit'}
            title="Fit full page in window"
            className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
              zoomSetting === 'fit'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Fit
          </button>

          <div className="flex flex-1 items-center justify-between rounded-lg border border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              disabled={!canZoomOut}
              aria-label="Zoom out"
              className="inline-flex h-8 w-7 items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-35"
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-800">
              {zoomSetting === 'fit' ? 'Fit' : `${zoomSetting}%`}
            </span>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              disabled={!canZoomIn}
              aria-label="Zoom in"
              className="inline-flex h-8 w-7 items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-35"
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={
              isFullscreen ? 'Exit Full Screen (F)' : 'Enter Full Screen (F)'
            }
            aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 shrink-0"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}
