// The application mark: the favicon's own geometry (rounded square + waveform) with “Virtual Lab” below it.
// On the first dashboard visit of a browser session the mark is drawn (frame, fill, waveform; ~1.7 s) and the title
// is revealed; later visits, reduced motion (system or app setting) and direct links show it complete at once.
// The animation never blocks input: the dashboard is fully usable while it plays, and its size is fixed.
import { useEffect, useState } from 'react';
import { useStore } from './store';
import { MARK_FILL, MARK_RADIUS, MARK_WAVE } from './brandMark';

const SEEN_KEY = 'vl.brand-intro';

function seen(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;
  }
}
function markSeen(): void {
  try {
    sessionStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* private mode: the animation simply plays again */
  }
}
const systemReduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function BrandMark({ size, className = '' }: { size: number; className?: string }) {
  return (
    <svg className={`brand-mark ${className}`} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" focusable="false">
      <rect className="bm-fill" width="32" height="32" rx={MARK_RADIUS} fill={MARK_FILL} />
      <rect className="bm-frame" x="1" y="1" width="30" height="30" rx="5" fill="none" stroke={MARK_FILL} strokeWidth="2" pathLength={1} />
      <path className="bm-wave" d={MARK_WAVE} fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
    </svg>
  );
}

/** the large mark and title of the dashboard */
export function Brand() {
  const reduced = useStore((s) => s.reducedMotion);
  const [anim] = useState(() => !reduced && !systemReduced() && !seen());
  useEffect(() => {
    markSeen();
  }, []);
  return (
    <div className={`brand${anim ? ' brand-anim' : ''}`} data-testid="brand" data-anim={anim ? 'on' : 'off'}>
      <BrandMark size={72} />
      <h1 className="brand-title">Virtual Lab</h1>
    </div>
  );
}
