import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface HoverMarqueeTextProps {
  text: string;
  /** Optional external active signal (e.g. parent button hover/focus) to start scrolling. */
  active?: boolean;
  /** Constant scroll velocity in CSS pixels per second (default 36 px/s). */
  speedPxPerSec?: number;
  className?: string;
  textClassName?: string;
}

/**
 * Smooth GPU-composited horizontal hover marquee for truncated single-line labels
 * (e.g. multi-course sidebar switcher & flashcard catalog titles).
 * - Measures real overflow via `ResizeObserver`; non-overflowing text stays static.
 * - Scrolls at constant velocity (never too slow on short titles or frantic on long ones).
 * - Respects `prefers-reduced-motion: reduce` (falls back to native `title` tooltip).
 */
export function HoverMarqueeText({
  text,
  active,
  speedPxPerSec = 36,
  className,
  textClassName,
}: HoverMarqueeTextProps) {
  const outerRef = useRef<HTMLSpanElement | null>(null);
  const innerRef = useRef<HTMLSpanElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);
  const [selfHovered, setSelfHovered] = useState(false);

  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const measure = () => {
      const delta = Math.ceil(inner.scrollWidth - outer.clientWidth);
      setOverflowPx(delta > 1 ? delta : 0);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(outer);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [text]);

  const isScrolling = overflowPx > 0 && Boolean(active ?? selfHovered);
  // Round-trip duration: pause at start/end + smooth travel proportional to overflow width
  const travelSec = Math.max(2.4, (overflowPx + 12) / Math.max(12, speedPxPerSec));
  const totalSec = Number((travelSec * 2 + 1.4).toFixed(2));

  return (
    <span
      ref={outerRef}
      title={overflowPx > 0 ? text : undefined}
      onMouseEnter={active === undefined ? () => setSelfHovered(true) : undefined}
      onMouseLeave={active === undefined ? () => setSelfHovered(false) : undefined}
      className={cn(
        'relative block min-w-0 flex-1 overflow-hidden whitespace-nowrap',
        overflowPx > 0 && !isScrolling && 'sk-marquee-fade-right',
        className,
      )}
    >
      <span
        ref={innerRef}
        data-marquee-overflow={overflowPx > 0 ? 'true' : 'false'}
        data-marquee-active={isScrolling ? 'true' : 'false'}
        style={
          isScrolling
            ? ({
                '--sk-marquee-shift': `-${overflowPx + 10}px`,
                '--sk-marquee-duration': `${totalSec}s`,
              } as React.CSSProperties)
            : undefined
        }
        className={cn(
          'inline-block whitespace-nowrap align-bottom',
          isScrolling && 'sk-hover-marquee-animate',
          textClassName,
        )}
      >
        {text}
      </span>
    </span>
  );
}
