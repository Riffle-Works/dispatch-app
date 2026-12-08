// The pairing code, drawn from the rows the core sends (`phone.pair`'s `qr`:
// `1` dark, `0` light, no quiet zone). Black on white with a 4-module white
// margin in both themes, so a camera reads it. One path, crisp edges.
import { memo, useMemo } from 'react';

const QUIET = 4;

export const Qr = memo(function Qr({ rows, size = 232 }: { rows: string[]; size?: number }) {
  const n = rows.length;
  const d = useMemo(() => {
    let out = '';
    rows.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        if (row[x] !== '1') {
          x++;
          continue;
        }
        const start = x;
        while (x < row.length && row[x] === '1') x++;
        out += `M${start + QUIET} ${y + QUIET}h${x - start}v1h${start - x}z`;
      }
    });
    return out;
  }, [rows]);
  const side = n + QUIET * 2;
  // Whole pixels per module, at least 200px across.
  const px = Math.max(200, Math.round(size / side) * side);
  return (
    <svg
      role="img"
      aria-label="Pairing code"
      width={px}
      height={px}
      viewBox={`0 0 ${side} ${side}`}
      shapeRendering="crispEdges"
      className="shrink-0 rounded-[8px]"
    >
      <rect width={side} height={side} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
});
