// Renders a catalog symbol (generated from the component definition) at a part's position, rotation and mirror.
import { memo } from 'react';
import type { PartInst, Pt } from '../../circuit/doc';
import { xform } from '../../circuit/doc';
import { COMPONENT_BY_TYPE } from '../../catalog/components';
import type { SymText } from '../../catalog/types';
import { pinPositions } from '../../circuit/netlist';

export const STROKE = 0.16;

function anchorFor(a: SymText['anchor'], flip: boolean): 'start' | 'middle' | 'end' {
  const x = a ?? 'start';
  if (!flip || x === 'middle') return x;
  return x === 'start' ? 'end' : 'start';
}

interface Props {
  part: PartInst;
  selected?: boolean;
  ghost?: boolean;
  color?: string;
  /** LED glow 0…1 */
  glow?: number | null;
  showPins?: boolean;
  litSegments?: Set<string> | null;
}

export const PartSymbol = memo(function PartSymbol({ part, selected, ghost, color, glow, showPins, litSegments }: Props) {
  const def = COMPONENT_BY_TYPE[part.type];
  if (!def) {
    return (
      <g transform={`translate(${part.x} ${part.y})`}>
        <rect x={-2} y={-2} width={4} height={4} fill="#fee" stroke="#c00" strokeWidth={STROKE} />
        <text x={0} y={0.4} fontSize={1} textAnchor="middle" fill="#c00">
          ?
        </text>
      </g>
    );
  }
  const g = def.symbol(part.params);
  const tf = `translate(${part.x} ${part.y}) rotate(${part.rot * 90}) scale(${part.flip ? -1 : 1} 1)`;
  const stroke = color ?? (selected ? 'var(--sel)' : 'var(--ink)');
  const label = def.label?.(part.params) ?? '';
  // label placement: above for horizontal parts, right of the symbol for vertical ones
  const bb = g.bbox;
  const corners = [
    { x: bb[0], y: bb[1] },
    { x: bb[2], y: bb[3] },
  ].map((p) => xform(p, part));
  const x0 = Math.min(corners[0].x, corners[1].x);
  const x1 = Math.max(corners[0].x, corners[1].x);
  const y0 = Math.min(corners[0].y, corners[1].y);
  const vertical = part.rot % 2 === 1;
  const refPos: Pt = vertical ? { x: x1 + 0.6, y: (y0 + Math.max(corners[0].y, corners[1].y)) / 2 - 0.3 } : { x: (x0 + x1) / 2, y: y0 - (label ? 1.5 : 0.6) };
  const labPos: Pt = vertical ? { x: refPos.x, y: refPos.y + 1.2 } : { x: refPos.x, y: y0 - 0.45 };
  return (
    <g className={ghost ? 'ghost' : undefined} data-part={ghost ? undefined : part.id} data-ref={ghost ? undefined : part.ref} data-type={part.type} data-selected={selected ? 'true' : undefined} data-at={ghost ? undefined : `${part.x},${part.y},${part.rot}${part.flip ? 'm' : ''}`}>
      {glow ? <circle cx={part.x} cy={part.y} r={2.4} fill="url(#ledGlow)" opacity={0.35 + 0.65 * glow} /> : null}
      <g transform={tf} stroke={stroke} strokeWidth={STROKE} fill="none" strokeLinecap="round" strokeLinejoin="round">
        {g.paths.map((d, i) => (
          <path key={i} d={d} />
        ))}
        {(g.filled ?? []).map((d, i) => (
          <path key={`f${i}`} d={d} fill={stroke} stroke="none" />
        ))}
        {(g.circles ?? []).map(([cx, cy, r, f], i) => (
          <circle key={`c${i}`} cx={cx} cy={cy} r={r} fill={f ? stroke : 'none'} />
        ))}
      </g>
      {(g.texts ?? []).map((tx, i) => {
        const p = xform({ x: tx.x, y: tx.y }, part);
        const anchor = vertical ? 'middle' : anchorFor(tx.anchor, part.flip);
        return (
          <text key={`t${i}`} x={p.x} y={p.y} fontSize={tx.size ?? 1} textAnchor={anchor} fill={stroke} textDecoration={tx.bar ? 'overline' : undefined} className="symtext">
            {tx.t}
          </text>
        );
      })}
      {litSegments && litSegments.size > 0 ? (
        <text x={part.x} y={part.y + 1} fontSize={1.2} textAnchor="middle" fill="#e53935" className="symtext">
          {[...litSegments].join('')}
        </text>
      ) : null}
      <text x={refPos.x} y={refPos.y} fontSize={0.95} textAnchor={vertical ? 'start' : 'middle'} className="reftext">
            {part.ref}
      </text>
      {label ? (
        <text x={labPos.x} y={labPos.y} fontSize={0.9} textAnchor={vertical ? 'start' : 'middle'} className="valtext">
          {label}
        </text>
      ) : null}
      {showPins
        ? pinPositions(part).map((q) => (
            <circle key={q.def.id} cx={q.at.x} cy={q.at.y} r={0.28} className="pindot" data-pin={q.def.id}>
              <title>{`${part.ref}.${q.def.name}`}</title>
            </circle>
          ))
        : null}
    </g>
  );
});
