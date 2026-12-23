import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { FamilyProject } from '../shared/types';
import type { FamilyLayout } from '../shared/layout';
import { Icon } from './Icon';
import { useI18n } from '../lib/locale';

/* ───────────────────────────── types & constants ───────────────────────────── */

interface Viewport {
  x: number;
  y: number;
  k: number;
}

export interface TreeCanvasHandle {
  fit(options?: { rightInset?: number; animate?: boolean; minZoom?: number }): void;
  zoomBy(factor: number): void;
  centerOn(
    personId: string,
    options?: { zoom?: number; rightInset?: number; animate?: boolean },
  ): void;
  getZoom(): number;
}

interface TreeCanvasProps {
  project: FamilyProject;
  layout: FamilyLayout;
  svg: string;
  selectedId: string | null;
  /** Right-side panel width to respect when fitting or centring (desktop). */
  fitRightInset?: number;
  onSelect: (personId: string, source: 'canvas') => void;
  onSelectUnion: (unionId: string) => void;
  onOpenMenu: (personId: string, anchor: { x: number; y: number }) => void;
  onToggleFamily: (familyKey: string) => void;
  onBackgroundClick: () => void;
  onDoubleClickPerson?: (personId: string) => void;
}

const MIN_ZOOM = 0.04;
const MAX_ZOOM = 2.4;
const FIT_MAX_ZOOM = 1.02;

/* ───────────────────────────── mini-map ────────────────────────────────────── */

interface MiniMapProps {
  project: FamilyProject;
  layout: FamilyLayout;
  view: Viewport;
  size: { width: number; height: number };
  onNavigate: (worldX: number, worldY: number) => void;
}

function MiniMap({ project, layout, view, size, onNavigate }: MiniMapProps) {
  const { t } = useI18n();
  const width = 176;
  const height = 108;
  const pad = 7;
  const scale = Math.min((width - pad * 2) / layout.width, (height - pad * 2) / layout.height);
  const offsetX = (width - layout.width * scale) / 2;
  const offsetY = (height - layout.height * scale) / 2;
  const statusById = useMemo(() => new Map(project.people.map((p) => [p.id, p.deceased])), [project.people]);

  // Visible world rectangle, clamped to the layout bounds.
  const visX = Math.max(0, -view.x / view.k);
  const visY = Math.max(0, -view.y / view.k);
  const visW = Math.min(layout.width - visX, size.width / view.k);
  const visH = Math.min(layout.height - visY, size.height / view.k);

  const handlers = useRef<{ dragging: boolean }>({ dragging: false });
  const navigateFromEvent = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const sx = ((event.clientX - rect.left) / rect.width) * width;
    const sy = ((event.clientY - rect.top) / rect.height) * height;
    const wx = Math.min(layout.width, Math.max(0, (sx - offsetX) / scale));
    const wy = Math.min(layout.height, Math.max(0, (sy - offsetY) / scale));
    onNavigate(wx, wy);
  };

  return (
    <div className="minimap" aria-hidden="true" title={t('editor.overviewTitle')}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        onPointerDown={(event) => {
          event.stopPropagation();
          handlers.current.dragging = true;
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            /* ignore */
          }
          navigateFromEvent(event);
        }}
        onPointerMove={(event) => {
          if (handlers.current.dragging) navigateFromEvent(event);
        }}
        onPointerUp={(event) => {
          handlers.current.dragging = false;
          try {
            event.currentTarget.releasePointerCapture(event.pointerId);
          } catch {
            /* ignore */
          }
        }}
        onPointerCancel={() => {
          handlers.current.dragging = false;
        }}
      >
        <rect x="0.5" y="0.5" width={width - 1} height={height - 1} rx="9" fill="#FBF7F0" stroke="#E0D6C7" />
        <g transform={`translate(${offsetX} ${offsetY}) scale(${scale})`}>
          {layout.unions.map((union) => {
            if (!union.connectorPath) return null;
            return (
              <path
                key={union.id}
                d={union.connectorPath}
                fill="none"
                stroke="#BCAF9C"
                strokeWidth={1.6 / scale}
                opacity="0.75"
              />
            );
          })}
          {[...layout.people.values()].map((lp) => (
            <rect
              key={lp.id}
              x={lp.x}
              y={lp.y}
              width={lp.width}
              height={lp.height}
              rx={18}
              fill={statusById.get(lp.id) ? '#D8A29F' : '#9CC9B4'}
              opacity="0.92"
            />
          ))}
        </g>
        {visW > 0 && visH > 0 && (
          <rect
            x={offsetX + visX * scale}
            y={offsetY + visY * scale}
            width={Math.max(4, visW * scale)}
            height={Math.max(4, visH * scale)}
            rx="3"
            fill="#1F3A32"
            fillOpacity="0.08"
            stroke="#1F3A32"
            strokeWidth="1.4"
          />
        )}
      </svg>
    </div>
  );
}

/* ───────────────────────────── tree canvas ─────────────────────────────────── */

interface Gesture {
  mode: 'pan' | 'pinch';
  pointerId?: number;
  startX: number;
  startY: number;
  view: Viewport;
  moved: boolean;
  startDist?: number;
  startMid?: { x: number; y: number };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const TreeCanvas = forwardRef<TreeCanvasHandle, TreeCanvasProps>(function TreeCanvas(
  { project, layout, svg, selectedId, fitRightInset = 0, onSelect, onSelectUnion, onOpenMenu, onToggleFamily, onBackgroundClick, onDoubleClickPerson },
  ref,
) {
  void selectedId;
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<Viewport>({ x: 0, y: 0, k: 1 });
  const [panning, setPanning] = useState(false);
  const viewRef = useRef(view);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<Gesture | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const animationRef = useRef<number | null>(null);
  const hasFitRef = useRef(false);
  const fitRightInsetRef = useRef(fitRightInset);
  fitRightInsetRef.current = fitRightInset;

  const applyView = useCallback((next: Viewport) => {
    viewRef.current = next;
    setView(next);
  }, []);

  const cancelAnimation = useCallback(() => {
    if (animationRef.current !== null) {
      window.cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
  }, []);

  const animateTo = useCallback(
    (target: Viewport, animate: boolean) => {
      cancelAnimation();
      const from = viewRef.current;
      const reduceMotion =
        typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!animate || reduceMotion) {
        applyView(target);
        return;
      }
      const start = performance.now();
      const duration = 340;
      const step = (now: number) => {
        const t = clamp((now - start) / duration, 0, 1);
        const eased = 1 - Math.pow(1 - t, 3);
        const k = from.k + (target.k - from.k) * eased;
        applyView({
          x: from.x + (target.x - from.x) * eased,
          y: from.y + (target.y - from.y) * eased,
          k,
        });
        if (t < 1) {
          animationRef.current = window.requestAnimationFrame(step);
        } else {
          animationRef.current = null;
          applyView(target);
        }
      };
      animationRef.current = window.requestAnimationFrame(step);
    },
    [applyView, cancelAnimation],
  );

  const fit = useCallback(
    (options: { rightInset?: number; animate?: boolean; minZoom?: number } = {}) => {
      const currentLayout = layoutRef.current;
      const { width, height } = sizeRef.current;
      if (currentLayout.empty || width === 0 || height === 0) return;
      const rightInset = options.rightInset ?? fitRightInsetRef.current;
      const padLeft = 28;
      const padRight = 28 + Math.max(0, rightInset);
      const padTop = 82;
      const padBottom = 86;
      const availW = Math.max(140, width - padLeft - padRight);
      const availH = Math.max(140, height - padTop - padBottom);
      const fitScale = Math.min(availW / currentLayout.width, availH / currentLayout.height);
      // The initial view keeps cards readable on wide trees; the Fit button passes minZoom 0.
      const k = clamp(fitScale, options.minZoom ?? MIN_ZOOM, FIT_MAX_ZOOM);
      const x = padLeft + (availW - currentLayout.width * k) / 2;
      const y = padTop + (availH - currentLayout.height * k) / 2;
      animateTo({ x, y, k }, options.animate ?? true);
      hasFitRef.current = true;
    },
    [animateTo],
  );

  const centerOn = useCallback(
    (
      personId: string,
      options: { zoom?: number; rightInset?: number; animate?: boolean } = {},
    ) => {
      const person = layoutRef.current.people.get(personId);
      const { width, height } = sizeRef.current;
      if (!person || width === 0 || height === 0) return;
      const current = viewRef.current;
      const rightInset = options.rightInset ?? 0;
      const targetK = clamp(options.zoom ?? current.k, MIN_ZOOM, MAX_ZOOM);
      const visibleW = Math.max(160, width - Math.max(0, rightInset));
      const x = visibleW / 2 - person.centerX * targetK;
      const y = height / 2 - person.centerY * targetK + 4;
      animateTo({ x, y, k: targetK }, options.animate ?? true);
    },
    [animateTo],
  );

  const zoomAt = useCallback(
    (px: number, py: number, factor: number) => {
      const current = viewRef.current;
      const nextK = clamp(current.k * factor, MIN_ZOOM, MAX_ZOOM);
      const actual = nextK / current.k;
      if (Math.abs(actual - 1) < 0.0001) return;
      applyView({
        x: px - (px - current.x) * actual,
        y: py - (py - current.y) * actual,
        k: nextK,
      });
    },
    [applyView],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      const { width, height } = sizeRef.current;
      const rightInset = fitRightInsetRef.current;
      const visibleW = Math.max(160, width - Math.max(0, rightInset));
      zoomAt(visibleW / 2, height / 2, factor);
    },
    [zoomAt],
  );

  useImperativeHandle(
    ref,
    () => ({
      fit,
      zoomBy,
      centerOn,
      getZoom: () => viewRef.current.k,
    }),
    [fit, zoomBy, centerOn],
  );

  // Track the visible canvas size.
  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const update = () => {
      const rect = node.getBoundingClientRect();
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // First meaningful layout + size → centre the tree once (no animation).
  useEffect(() => {
    if (layout.empty) {
      hasFitRef.current = false;
      return;
    }
    if (!hasFitRef.current && size.width > 0 && size.height > 0) {
      fit({
        rightInset: fitRightInsetRef.current,
        animate: false,
        minZoom: size.width < 700 ? 0.5 : 0.58,
      });
    }
  }, [layout, size.width, size.height, fit]);

  // Native non-passive wheel handler for smooth zoom around the cursor.
  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!worldRef.current) return;
      event.preventDefault();
      cancelAnimation();
      const rect = node.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const speed = event.ctrlKey ? 0.011 : 0.0016;
      const factor = Math.exp(-event.deltaY * speed);
      zoomAt(px, py, clamp(factor, 0.5, 2));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [cancelAnimation, zoomAt]);

  useEffect(
    () => () => {
      cancelAnimation();
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    },
    [cancelAnimation],
  );

  const localPoint = (clientX: number, clientY: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  };

  const suppressClicksBriefly = () => {
    suppressClickRef.current = true;
    if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false;
      suppressTimerRef.current = null;
    }, 90);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    cancelAnimation();
    const point = localPoint(event.clientX, event.clientY);
    pointersRef.current.set(event.pointerId, point);
    const pointers = [...pointersRef.current.values()];

    if (pointers.length === 1) {
      // Pointer capture is intentionally delayed until a drag actually starts;
      // capturing on pointerdown would retarget the click away from the SVG card.
      gestureRef.current = {
        mode: 'pan',
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        view: { ...viewRef.current },
        moved: false,
      };
    } else if (pointers.length === 2) {
      const [a, b] = pointers;
      for (const id of pointersRef.current.keys()) {
        try {
          event.currentTarget.setPointerCapture(id);
        } catch {
          /* ignore */
        }
      }
      gestureRef.current = {
        mode: 'pinch',
        startX: 0,
        startY: 0,
        view: { ...viewRef.current },
        moved: true,
        startDist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
      setPanning(true);
      suppressClickRef.current = true;
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const existing = pointersRef.current.get(event.pointerId);
    if (!existing) return;
    const point = localPoint(event.clientX, event.clientY);
    pointersRef.current.set(event.pointerId, point);
    const gesture = gestureRef.current;
    if (!gesture) return;

    if (gesture.mode === 'pinch') {
      const pointers = [...pointersRef.current.values()];
      if (pointers.length < 2 || !gesture.startMid || !gesture.startDist) return;
      const [a, b] = pointers;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const nextK = clamp(gesture.view.k * (dist / gesture.startDist), MIN_ZOOM, MAX_ZOOM);
      const ratio = nextK / gesture.view.k;
      applyView({
        x: mid.x - (gesture.startMid.x - gesture.view.x) * ratio,
        y: mid.y - (gesture.startMid.y - gesture.view.y) * ratio,
        k: nextK,
      });
      return;
    }

    if (gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      gesture.moved = true;
      setPanning(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    }
    applyView({ x: gesture.view.x + dx, y: gesture.view.y + dy, k: gesture.view.k });
  };

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.delete(event.pointerId);
    const gesture = gestureRef.current;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    if (!gesture) return;
    if (gesture.mode === 'pan') {
      if (gesture.pointerId === event.pointerId) {
        if (gesture.moved) suppressClicksBriefly();
        gestureRef.current = null;
        setPanning(false);
      }
      return;
    }
    // Pinch: lifting either finger ends the gesture.
    gestureRef.current = null;
    setPanning(false);
    suppressClicksBriefly();
    pointersRef.current.clear();
  };

  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const target = event.target as Element;
    const menuButton = target.closest?.('[data-action="menu"]');
    if (menuButton) {
      const id = menuButton.getAttribute('data-person-id');
      const rect = menuButton.getBoundingClientRect();
      if (id) onOpenMenu(id, { x: rect.right - 4, y: rect.bottom + 2 });
      return;
    }
    const toggleElement = target.closest?.('[data-action="toggle-family"]');
    if (toggleElement) {
      const key = toggleElement.getAttribute('data-family-key');
      if (key) onToggleFamily(key);
      return;
    }
    const unionElement = target.closest?.('[data-union-id]');
    if (unionElement) {
      const id = unionElement.getAttribute('data-union-id');
      if (id) onSelectUnion(id);
      return;
    }
    const node = target.closest?.('[data-person-id]');
    if (node) {
      const id = node.getAttribute('data-person-id');
      if (id) onSelect(id, 'canvas');
      return;
    }
    onBackgroundClick();
  };

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const target = event.target as Element;
    const node = target.closest?.('[data-person-id]');
    if (node) {
      const id = node.getAttribute('data-person-id');
      if (id) onOpenMenu(id, { x: event.clientX, y: event.clientY });
    }
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    const node = target.closest?.('[data-person-id]');
    if (node && !target.closest?.('[data-action="menu"]') && !target.closest?.('[data-action="toggle-family"]')) {
      const id = node.getAttribute('data-person-id');
      if (id) onDoubleClickPerson?.(id);
    }
  };

  const zoomPercent = Math.round(view.k * 100);
  const worldStyle = useMemo(
    () => ({
      transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
      transformOrigin: '0 0',
    }),
    [view],
  );
  const viewportStyle = useMemo(
    () =>
      ({
        '--grid-x': `${view.x}px`,
        '--grid-y': `${view.y}px`,
        '--grid-size': `${Math.max(10, 26 * view.k)}px`,
      }) as CSSProperties,
    [view],
  );

  return (
    <>
      <div
        ref={viewportRef}
        className={`tree-viewport ${panning ? 'is-panning' : ''} ${layout.empty ? 'is-empty' : ''}`}
        style={viewportStyle}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        onDoubleClick={handleDoubleClick}
      >
        {!layout.empty && (
          <div
            ref={worldRef}
            className="tree-world"
            style={worldStyle}
            // Our own deterministic SVG renderer output (all text is XML-escaped).
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
      </div>

      {!layout.empty && (
        <>
          <div className="canvas-tools" role="group" aria-label={t('editor.canvasZoomControls')}>
            <button
              type="button"
              className="canvas-tool-btn"
              onClick={() => zoomBy(1 / 1.25)}
              aria-label={t('editor.zoomOut')}
              title={t('editor.zoomOutTitle')}
            >
              <Icon name="minus" size={18} />
            </button>
            <button
              type="button"
              className="canvas-tool-btn canvas-zoom-value"
              onClick={() => zoomBy(1 / view.k)}
              aria-label={t('editor.resetZoomAria', { percent: zoomPercent })}
              title={t('editor.resetZoomTitle')}
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              className="canvas-tool-btn"
              onClick={() => zoomBy(1.25)}
              aria-label={t('editor.zoomIn')}
              title={t('editor.zoomInTitle')}
            >
              <Icon name="plus" size={18} />
            </button>
            <span className="canvas-tool-divider" aria-hidden="true" />
            <button
              type="button"
              className="canvas-tool-btn"
              onClick={() => fit({ rightInset: fitRightInsetRef.current, animate: true })}
              aria-label={t('editor.fitToScreen')}
              title={t('editor.fitToScreenTitle')}
            >
              <Icon name="fit" size={18} />
            </button>
          </div>

          {size.width >= 1080 && (
            <MiniMap
              project={project}
              layout={layout}
              view={view}
              size={size}
              onNavigate={(worldX, worldY) => {
                cancelAnimation();
                const k = viewRef.current.k;
                const rightInset = fitRightInsetRef.current;
                const visibleW = Math.max(160, size.width - Math.max(0, rightInset));
                applyView({
                  x: visibleW / 2 - worldX * k,
                  y: size.height / 2 - worldY * k,
                  k,
                });
              }}
            />
          )}
        </>
      )}
    </>
  );
});