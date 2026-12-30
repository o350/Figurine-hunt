import { useState } from 'react';
import type { ForecastPoint, ReissueEvent } from '../lib/types';
import { formatJpy } from '../lib/format';

interface PriceChartProps {
  points: ForecastPoint[];
  events?: ReissueEvent[];
  msrpJpy: number;
  showForecastBand?: boolean;
  height?: number;
  plnPerJpy?: number;
}

export function PriceChart({
  points,
  events = [],
  msrpJpy,
  showForecastBand = false,
  height = 280,
  plnPerJpy,
}: PriceChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div
        style={{ height }}
        className="flex items-center justify-center text-sm text-[#8a96a8] bg-[#10151e] border border-[#232b3a] rounded-lg"
      >
        No snapshot data points yet. Log a price below to plot history.
      </div>
    );
  }

  const width = 760;
  const padLeft = 68;
  const padRight = 24;
  const padTop = 28;
  const padBottom = 42;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const allValues: number[] = [msrpJpy];
  for (const p of points) {
    if (typeof p.actualMedianJpy === 'number') allValues.push(p.actualMedianJpy);
    allValues.push(p.projectedJpy);
    if (showForecastBand) {
      allValues.push(p.lowJpy, p.highJpy);
    }
  }

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const spread = Math.max(4000, rawMax - rawMin);
  const yMin = Math.max(0, Math.floor((rawMin - spread * 0.14) / 1000) * 1000);
  const yMax = Math.ceil((rawMax + spread * 0.14) / 1000) * 1000;

  const xFor = (i: number) =>
    points.length === 1 ? padLeft + chartW / 2 : padLeft + (i / (points.length - 1)) * chartW;
  const yFor = (val: number) => padTop + (1 - (val - yMin) / Math.max(1, yMax - yMin)) * chartH;

  // Split actual vs forecast segments
  const actualCoords = points
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => typeof p.actualMedianJpy === 'number')
    .map(({ p, i }) => ({ x: xFor(i), y: yFor(p.actualMedianJpy as number), val: p.actualMedianJpy as number, label: p.label }));

  const lastActualIdx = points.reduce((acc, p, i) => (typeof p.actualMedianJpy === 'number' ? i : acc), -1);

  const forecastSlice =
    showForecastBand && lastActualIdx >= 0
      ? points.map((p, i) => ({ p, i })).slice(lastActualIdx)
      : showForecastBand
        ? points.map((p, i) => ({ p, i }))
        : [];

  const actualLinePath = actualCoords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');

  const actualAreaPath =
    actualCoords.length >= 2
      ? `${actualLinePath} L${actualCoords[actualCoords.length - 1]!.x.toFixed(1)},${(padTop + chartH).toFixed(1)} L${actualCoords[0]!.x.toFixed(1)},${(padTop + chartH).toFixed(1)} Z`
      : '';

  const forecastLinePath = forecastSlice
    .map(({ p, i }, idx) => `${idx === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.projectedJpy).toFixed(1)}`)
    .join(' ');

  const bandPolygonPath =
    forecastSlice.length >= 2
      ? [
          ...forecastSlice.map(({ p, i }, idx) => `${idx === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.highJpy).toFixed(1)}`),
          ...[...forecastSlice].reverse().map(({ p, i }) => `L${xFor(i).toFixed(1)},${yFor(p.lowJpy).toFixed(1)}`),
          'Z',
        ].join(' ')
      : '';

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yMin + (yMax - yMin) * t));
  const labelStride = Math.max(1, Math.ceil(points.length / 7));

  const msrpY = yFor(msrpJpy);
  const hovered = hoveredIdx !== null ? points[hoveredIdx] : undefined;

  // Match scheduled event labels or catalog events by YYYY-MM
  const eventMarkers = points
    .map((p, i) => {
      const match = p.eventLabel ?? events.find((e) => e.date.slice(0, 7) === p.date)?.label;
      return match ? { i, x: xFor(i), label: match } : null;
    })
    .filter((m): m is { i: number; x: number; label: string } => m !== null);

  return (
    <div className="relative w-full" data-testid="price-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block select-none overflow-visible"
        role="img"
        aria-label={showForecastBand ? 'Historical and projected figure price chart' : 'Historical figure price chart'}
      >
        <defs>
          <linearGradient id="ccActualArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00d1c1" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#00d1c1" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines & Y ticks */}
        {yTicks.map((tick) => {
          const y = yFor(tick);
          return (
            <g key={tick}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="#1f2735" strokeWidth="1" />
              <text
                x={padLeft - 10}
                y={y + 4}
                textAnchor="end"
                className="fill-[#7d8a9d] text-[11px] font-mono tabular-nums"
              >
                {`¥${Math.round(tick / 1000)}k`}
              </text>
            </g>
          );
        })}

        {/* MSRP reference dashed line */}
        {msrpJpy >= yMin && msrpJpy <= yMax && (
          <g>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={msrpY}
              y2={msrpY}
              stroke="#64748b"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <text
              x={width - padRight}
              y={Math.max(padTop + 10, msrpY - 6)}
              textAnchor="end"
              className="fill-[#94a3b8] text-[10px] font-mono"
            >
              {`MSRP ${formatJpy(msrpJpy)}`}
            </text>
          </g>
        )}

        {/* Reissue event vertical markers */}
        {eventMarkers.map((ev) => (
          <g key={`${ev.i}-${ev.label}`}>
            <line
              x1={ev.x}
              x2={ev.x}
              y1={padTop}
              y2={padTop + chartH}
              stroke="#f59e0b"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.7"
            />
            <text
              x={Math.min(width - padRight - 4, Math.max(padLeft + 4, ev.x))}
              y={padTop - 10}
              textAnchor="middle"
              className="fill-[#fbbf24] text-[10px] font-medium"
            >
              {ev.label.replace(' (Scheduled)', '')}
            </text>
          </g>
        ))}

        {/* Confidence band */}
        {showForecastBand && bandPolygonPath && (
          <path d={bandPolygonPath} fill="#38bdf8" fillOpacity="0.12" />
        )}

        {/* Historical area & line */}
        {actualAreaPath && <path d={actualAreaPath} fill="url(#ccActualArea)" />}
        {actualLinePath && (
          <path
            d={actualLinePath}
            fill="none"
            stroke="#00d1c1"
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Projected forecast dashed line */}
        {showForecastBand && forecastLinePath && (
          <path
            d={forecastLinePath}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2"
            strokeDasharray="6 4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* X axis labels */}
        {points.map((p, i) => {
          const isEdge = i === 0 || i === points.length - 1;
          const minEdgeGap = Math.max(1, Math.ceil(labelStride * 0.65));
          const tooCloseToEdge = i < minEdgeGap || points.length - 1 - i < minEdgeGap;
          if (!isEdge && (tooCloseToEdge || i % labelStride !== 0)) return null;
          return (
            <text
              key={`${p.date}-${i}`}
              x={xFor(i)}
              y={height - 14}
              textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
              className="fill-[#7d8a9d] text-[11px] font-mono"
            >
              {p.label}
            </text>
          );
        })}

        {/* Data dots */}
        {points.map((p, i) => {
          const isActual = typeof p.actualMedianJpy === 'number';
          const value = isActual ? (p.actualMedianJpy as number) : p.projectedJpy;
          const cx = xFor(i);
          const cy = yFor(value);
          const isHovered = hoveredIdx === i;
          return (
            <g key={`dot-${p.date}-${i}`}>
              {isHovered && (
                <line
                  x1={cx}
                  x2={cx}
                  y1={padTop}
                  y2={padTop + chartH}
                  stroke="#475569"
                  strokeWidth="1"
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={isHovered ? 5.5 : isActual ? 3.5 : 2.5}
                fill={isActual ? '#00d1c1' : '#38bdf8'}
                stroke="#0e1117"
                strokeWidth="1.5"
              />
              {/* Wide invisible hover hit strip */}
              <rect
                x={cx - Math.max(12, chartW / Math.max(2, points.length) / 2)}
                y={padTop}
                width={Math.max(24, chartW / Math.max(2, points.length))}
                height={chartH}
                fill="transparent"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            </g>
          );
        })}
      </svg>

      {/* Hover readout overlay */}
      {hovered && hoveredIdx !== null && (
        <div
          className="pointer-events-none absolute top-2 right-2 bg-[#161c27] border border-[#2d384b] rounded-lg px-3 py-2 text-xs shadow-lg"
        >
          <div className="font-medium text-[#cbd5e1] mb-1">
            {hovered.label}
            {typeof hovered.actualMedianJpy === 'number' ? ' · Observed' : ' · Projected'}
          </div>
          <div className="font-mono tabular-nums text-sm font-semibold text-[#fafafa]">
            {formatJpy(
              typeof hovered.actualMedianJpy === 'number'
                ? hovered.actualMedianJpy
                : hovered.projectedJpy,
            )}
            {plnPerJpy && (
              <span className="ml-2 text-xs font-normal text-[#94a3b8]">
                {`≈ ${Math.round(
                  (typeof hovered.actualMedianJpy === 'number'
                    ? hovered.actualMedianJpy
                    : hovered.projectedJpy) * plnPerJpy,
                ).toLocaleString('pl-PL')} zł`}
              </span>
            )}
          </div>
          {showForecastBand && typeof hovered.actualMedianJpy !== 'number' && (
            <div className="font-mono tabular-nums text-[11px] text-[#94a3b8] mt-0.5">
              {`Range: ${formatJpy(hovered.lowJpy)} – ${formatJpy(hovered.highJpy)}`}
            </div>
          )}
          {hovered.eventLabel && (
            <div className="text-[11px] text-[#fbbf24] mt-0.5">{hovered.eventLabel}</div>
          )}
        </div>
      )}

      {/* Quiet Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[#8a96a8] mt-2 px-1">
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-0.5 bg-[#00d1c1] inline-block" />
          Observed median (JPY)
        </span>
        {showForecastBand && (
          <>
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-0.5 border-t-2 border-dashed border-[#38bdf8] inline-block" />
              Forecast projection
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-2.5 bg-[#38bdf8]/20 inline-block rounded-[2px]" />
              Uncertainty range
            </span>
          </>
        )}
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-0.5 border-t border-dashed border-[#64748b] inline-block" />
          MSRP baseline
        </span>
        {eventMarkers.length > 0 && (
          <span className="inline-flex items-center gap-2">
            <span className="w-0.5 h-3 bg-[#f59e0b] inline-block" />
            Reissue / release event
          </span>
        )}
      </div>
    </div>
  );
}
