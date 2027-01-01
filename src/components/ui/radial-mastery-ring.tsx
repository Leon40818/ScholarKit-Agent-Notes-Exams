import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Gauge } from 'lucide-react';
import type { MasteryStatus } from '@schema/index';
import { MASTERY_LEVELS, MASTERY_STATUS_META } from '@/lib/mastery';
import { cn } from '@/lib/utils';

export interface RadialMasteryRingProps {
  value: MasteryStatus;
  onSelect: (next: MasteryStatus) => void;
  isEn: boolean;
  /** 'circle' matches the 40px single-axis right rail; 'compact' matches narrow bottom toolbar pills. */
  variant?: 'circle' | 'compact';
  label?: string;
  testId?: string;
}

interface SectorGeometry {
  level: 1 | 2 | 3 | 4 | 5;
  status: MasteryStatus;
  shortLabel: string;
  fullLabel: string;
  ringCssVar: string;
  path: string;
  hoverPath: string;
  labelX: number;
  labelY: number;
  startAngleDeg: number;
  endAngleDeg: number;
}

const MASTERY_EN_SHORT_LABELS: Readonly<Record<1 | 2 | 3 | 4 | 5, string>> = {
  1: 'New',
  2: 'Weak',
  3: 'Fuzzy',
  4: 'Good',
  5: 'Master',
};

const SVG_SIZE = 176;
const HALF = SVG_SIZE / 2;
const INNER_R = 26;
const OUTER_R = 66;
const HOVER_OUTER_R = 72;
const SECTOR_GAP_DEG = 2.6;
const DRAG_SELECT_MIN_RADIUS = 22;

function polarToCartesian(radius: number, angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Math.cos(rad) * radius,
    y: Math.sin(rad) * radius,
  };
}

function buildAnnularSectorPath(
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number,
): string {
  const p1 = polarToCartesian(outerR, startDeg);
  const p2 = polarToCartesian(outerR, endDeg);
  const p3 = polarToCartesian(innerR, endDeg);
  const p4 = polarToCartesian(innerR, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/**
 * Concentric 5-Sector Radial Mastery Selector (v4.8.4 W4-T2):
 * - Trigger button seamlessly matches the 40px circular single-axis flashcard rail (or narrow bottom pill).
 * - Displays live 1–5 score & semantic ring color directly on the trigger once rated.
 * - Click or press-and-drag outward from center into any of the 5 equal 72° sectors to pick levels 1–5;
 *   selecting the active level toggles back to `'unassessed'`.
 * - Zero `data-sk-popover="true"` blocking when closed; Esc closes cleanly while open.
 */
export function RadialMasteryRing({
  value,
  onSelect,
  isEn,
  variant = 'circle',
  label,
  testId = 'feed-rail-mastery',
}: RadialMasteryRingProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const dragOriginRef = useRef<{ x: number; y: number; active: boolean; moved: boolean }>({
    x: 0,
    y: 0,
    active: false,
    moved: false,
  });

  const [open, setOpen] = useState(false);
  const [centerPos, setCenterPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoveredLevel, setHoveredLevel] = useState<number | null>(null);

  const meta = MASTERY_STATUS_META[value];
  const activeLevel = meta.level;

  const sectors = useMemo<readonly SectorGeometry[]>(() => {
    const step = 360 / 5; // 72 deg per sector
    return MASTERY_LEVELS.map((lv, idx) => {
      // Center Sector 1 at top (-90 deg) and distribute clockwise 1 -> 5
      const centerAngle = -90 + idx * step;
      const startAngleDeg = centerAngle - step / 2 + SECTOR_GAP_DEG / 2;
      const endAngleDeg = centerAngle + step / 2 - SECTOR_GAP_DEG / 2;
      const midR = (INNER_R + OUTER_R) / 2;
      const labelPos = polarToCartesian(midR, centerAngle);
      return {
        level: lv.level,
        status: lv.status,
        shortLabel: isEn ? MASTERY_EN_SHORT_LABELS[lv.level] : lv.label,
        fullLabel: isEn
          ? `${lv.level} · ${MASTERY_EN_SHORT_LABELS[lv.level]}`
          : `${lv.level} · ${lv.label}`,
        ringCssVar: lv.ringCssVar,
        path: buildAnnularSectorPath(INNER_R, OUTER_R, startAngleDeg, endAngleDeg),
        hoverPath: buildAnnularSectorPath(INNER_R, HOVER_OUTER_R, startAngleDeg, endAngleDeg),
        labelX: labelPos.x,
        labelY: labelPos.y,
        startAngleDeg,
        endAngleDeg,
      };
    });
  }, [isEn]);

  const computeAnchoredCenter = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const rawX = rect.left + rect.width / 2;
    const rawY = rect.top + rect.height / 2;
    const pad = HALF + 10;
    const clampedX = Math.max(pad, Math.min(window.innerWidth - pad, rawX));
    const clampedY = Math.max(pad, Math.min(window.innerHeight - pad, rawY));
    setCenterPos({ x: clampedX, y: clampedY });
  }, []);

  const commitSector = useCallback(
    (sector: SectorGeometry) => {
      const nextStatus: MasteryStatus =
        value === sector.status ? 'unassessed' : sector.status;
      onSelect(nextStatus);
      setOpen(false);
      setHoveredLevel(null);
      triggerRef.current?.blur();
    },
    [onSelect, value],
  );

  const resolveSectorFromPoint = useCallback(
    (clientX: number, clientY: number): SectorGeometry | null => {
      const dx = clientX - centerPos.x;
      const dy = clientY - centerPos.y;
      const dist = Math.hypot(dx, dy);
      if (dist < DRAG_SELECT_MIN_RADIUS || dist > HOVER_OUTER_R + 28) {
        return null;
      }
      // Convert angle to [0, 360) starting at -126 deg (left boundary of top Sector 1 centered at -90 deg)
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const normalized = (((deg + 126) % 360) + 360) % 360;
      const sectorIndex = Math.floor(normalized / 72) % 5;
      return sectors[sectorIndex] ?? null;
    },
    [centerPos.x, centerPos.y, sectors],
  );

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => computeAnchoredCenter();
    const onPointerDownOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || ringRef.current?.contains(target)) return;
      setOpen(false);
      setHoveredLevel(null);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (dragOriginRef.current.active) {
        const dist = Math.hypot(
          e.clientX - dragOriginRef.current.x,
          e.clientY - dragOriginRef.current.y,
        );
        if (dist >= 12) {
          dragOriginRef.current.moved = true;
        }
      }
      const hit = resolveSectorFromPoint(e.clientX, e.clientY);
      setHoveredLevel(hit ? hit.level : null);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!dragOriginRef.current.active) return;
      const wasDrag = dragOriginRef.current.moved;
      dragOriginRef.current.active = false;
      dragOriginRef.current.moved = false;
      if (wasDrag) {
        const hit = resolveSectorFromPoint(e.clientX, e.clientY);
        if (hit) {
          commitSector(hit);
        }
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setHoveredLevel(null);
        return;
      }
      if (e.key >= '1' && e.key <= '5' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const sector = sectors[Number(e.key) - 1];
        if (sector) {
          e.preventDefault();
          e.stopPropagation();
          commitSector(sector);
        }
      }
    };

    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    window.addEventListener('pointerdown', onPointerDownOutside, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      window.removeEventListener('pointerdown', onPointerDownOutside, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [commitSector, computeAnchoredCenter, open, resolveSectorFromPoint, sectors]);

  const hoveredSector = hoveredLevel
    ? sectors.find((s) => s.level === hoveredLevel) ?? null
    : null;

  const activeLabelEn =
    activeLevel >= 1 && activeLevel <= 5
      ? MASTERY_EN_SHORT_LABELS[activeLevel as 1 | 2 | 3 | 4 | 5]
      : '';

  const displayLabel =
    label ??
    (activeLevel > 0
      ? isEn
        ? activeLabelEn
        : meta.label
      : isEn
        ? 'Mastery'
        : '熟练');

  const tooltip =
    activeLevel > 0
      ? isEn
        ? `Concept mastery: ${activeLevel}/5 (${activeLabelEn}) — click or press-drag ring to change`
        : `知识点熟练度：${activeLevel}/5（${meta.label}）· 点击或按住滑选同心圆环修改`
      : isEn
        ? 'Rate concept mastery (1–5 concentric ring)'
        : '标记知识点熟练度（1–5 同心圆环选择）';

  const handleTriggerPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!open) {
      computeAnchoredCenter();
      setOpen(true);
      setHoveredLevel(null);
      dragOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        active: true,
        moved: false,
      };
    }
  };

  const handleTriggerClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.blur();
    if (dragOriginRef.current.moved) return;
    if (open && !dragOriginRef.current.active) {
      setOpen(false);
      setHoveredLevel(null);
    }
  };

  const badgeIconNode =
    activeLevel > 0 ? (
      <span
        data-testid={`${testId}-score-badge`}
        className="font-mono text-[13px] font-bold leading-none tabular-nums"
      >
        {activeLevel}
      </span>
    ) : (
      <Gauge className="h-4 w-4" strokeWidth={1.75} />
    );

  return (
    <>
      {variant === 'circle' ? (
        <button
          ref={triggerRef}
          type="button"
          data-testid={testId}
          aria-label={tooltip}
          aria-expanded={open}
          aria-haspopup="menu"
          title={tooltip}
          onPointerDown={handleTriggerPointerDown}
          onClick={handleTriggerClick}
          className="group flex w-12 max-w-12 shrink-0 flex-col items-center gap-0.5 select-none cursor-pointer focus:outline-none"
        >
          <span
            style={
              activeLevel > 0
                ? {
                    borderColor: meta.ringCssVar,
                    color: meta.ringCssVar,
                    backgroundColor: `color-mix(in srgb, ${meta.ringCssVar} 14%, var(--color-surface))`,
                  }
                : undefined
            }
            className={cn(
              'relative inline-flex h-10 w-10 [@media(max-height:780px)]:h-9 [@media(max-height:780px)]:w-9 items-center justify-center rounded-full border shadow-xs transition-colors',
              'group-focus-visible:ring-2 group-focus-visible:ring-ring',
              open && activeLevel === 0
                ? 'border-primary/55 bg-primary-soft/65 text-primary'
                : activeLevel === 0 &&
                    'border-border/80 bg-surface text-foreground group-hover:border-primary/45 group-hover:bg-surface-subtle',
            )}
          >
            {badgeIconNode}
          </span>
          <span
            className={cn(
              'w-full truncate text-center text-[10px] leading-tight transition-colors',
              activeLevel > 0 || open
                ? 'font-semibold text-foreground'
                : 'text-muted-foreground group-hover:text-foreground',
            )}
          >
            {displayLabel}
          </span>
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          data-testid={testId}
          aria-label={tooltip}
          aria-expanded={open}
          aria-haspopup="menu"
          title={tooltip}
          onPointerDown={handleTriggerPointerDown}
          onClick={handleTriggerClick}
          style={
            activeLevel > 0
              ? {
                  borderColor: meta.ringCssVar,
                  color: meta.ringCssVar,
                  backgroundColor: `color-mix(in srgb, ${meta.ringCssVar} 14%, var(--color-surface))`,
                }
              : undefined
          }
          className={cn(
            'relative inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors select-none cursor-pointer',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            activeLevel === 0 &&
              (open
                ? 'border-primary/50 bg-primary-soft/65 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground'),
          )}
        >
          {badgeIconNode}
          <span className="truncate">{displayLabel}</span>
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={ringRef}
            role="menu"
            data-testid="radial-mastery-ring-overlay"
            aria-label={isEn ? 'Select mastery level 1 to 5' : '选择 1–5 熟练度等级'}
            style={{
              left: centerPos.x - HALF,
              top: centerPos.y - HALF,
              width: SVG_SIZE,
              height: SVG_SIZE,
            }}
            className="no-print fixed z-[var(--z-popover,60)] select-none animate-in fade-in zoom-in-95 duration-120 motion-reduce:animate-none"
          >
            <svg
              width={SVG_SIZE}
              height={SVG_SIZE}
              viewBox={`${-HALF} ${-HALF} ${SVG_SIZE} ${SVG_SIZE}`}
              className="overflow-visible drop-shadow-lg"
            >
              {/* Soft backdrop disc for visual separation over any card text */}
              <circle
                cx={0}
                cy={0}
                r={OUTER_R + 6}
                fill="var(--color-surface)"
                fillOpacity={0.94}
                stroke="var(--color-border-strong)"
                strokeWidth={1}
              />

              {sectors.map((sector) => {
                const isSelected = value === sector.status;
                const isHovered = hoveredLevel === sector.level;
                const fillOpacity = isHovered ? 0.32 : isSelected ? 0.24 : 0.11;
                return (
                  <g
                    key={sector.level}
                    role="menuitemradio"
                    aria-checked={isSelected}
                    aria-label={sector.fullLabel}
                    data-testid={`radial-mastery-sector-${sector.level}`}
                    className="cursor-pointer transition-transform duration-100"
                    onMouseEnter={() => setHoveredLevel(sector.level)}
                    onMouseLeave={() => setHoveredLevel((prev) => (prev === sector.level ? null : prev))}
                    onClick={(e) => {
                      e.stopPropagation();
                      commitSector(sector);
                    }}
                  >
                    <path
                      d={isHovered ? sector.hoverPath : sector.path}
                      fill={sector.ringCssVar}
                      fillOpacity={fillOpacity}
                      stroke={sector.ringCssVar}
                      strokeWidth={isHovered || isSelected ? 1.85 : 1}
                      strokeOpacity={isHovered || isSelected ? 0.95 : 0.45}
                    />
                    <text
                      x={sector.labelX}
                      y={sector.labelY - 3}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="var(--color-foreground)"
                      fontSize={13}
                      fontWeight={isHovered || isSelected ? 700 : 600}
                      className="pointer-events-none font-mono"
                    >
                      {sector.level}
                    </text>
                    <text
                      x={sector.labelX}
                      y={sector.labelY + 10}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="var(--color-muted-foreground)"
                      fontSize={8.5}
                      fontWeight={isHovered || isSelected ? 600 : 500}
                      className="pointer-events-none"
                    >
                      {sector.shortLabel}
                    </text>
                  </g>
                );
              })}

              {/* Center hub: click to dismiss or show active hovered preview */}
              <g
                data-testid="radial-mastery-center-close"
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  setHoveredLevel(null);
                }}
              >
                <circle
                  cx={0}
                  cy={0}
                  r={INNER_R - 3}
                  fill="var(--color-surface)"
                  stroke="var(--color-border-strong)"
                  strokeWidth={1.2}
                />
                <text
                  x={0}
                  y={hoveredSector ? -3 : 0}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={hoveredSector ? hoveredSector.ringCssVar : 'var(--color-muted-foreground)'}
                  fontSize={hoveredSector ? 12 : 10}
                  fontWeight={700}
                  className="pointer-events-none font-mono"
                >
                  {hoveredSector ? hoveredSector.level : activeLevel > 0 ? activeLevel : '×'}
                </text>
                {hoveredSector && (
                  <text
                    x={0}
                    y={9}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="var(--color-muted-foreground)"
                    fontSize={7.5}
                    className="pointer-events-none"
                  >
                    {hoveredSector.shortLabel}
                  </text>
                )}
              </g>
            </svg>
          </div>,
          document.body,
        )}
    </>
  );
}
