import type { GeoJsonPolygon } from '@/lib/contracts';
import { formatCoordE6, formatHectaresX100 } from '@/lib/format';

interface EudrPolygonSvgProps {
  polygon: GeoJsonPolygon | null;
  areaHectaresX100: number | null;
  vertexCount: number | null;
  centroidLatE6: number | null;
  centroidLonE6: number | null;
  title?: string;
}

/**
 * Pure <15KB inline SVG GeoJSON ring projection for EUDR dossiers.
 * Zero Leaflet/Mapbox SDK downloads on Addis 3G connections.
 */
export function EudrPolygonSvg({
  polygon,
  areaHectaresX100,
  vertexCount,
  centroidLatE6,
  centroidLonE6,
  title = 'EUDR plot boundary projection',
}: EudrPolygonSvgProps) {
  const ring = polygon?.coordinates?.[0] ?? [];
  if (ring.length < 4) {
    return (
      <div className="flex min-h-[220px] items-center justify-center bg-well p-6 text-center text-[0.875rem] text-ink-secondary">
        No valid closed WGS84 polygon attached to this lot yet.
      </div>
    );
  }

  const width = 400;
  const height = 280;
  const pad = 42;

  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const pt of ring) {
    const lon = pt[0];
    const lat = pt[1];
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const cosLat = Math.max(Math.cos(midLatRad), 0.1);
  const spanX = Math.max((maxLon - minLon) * cosLat, 1e-6);
  const spanY = Math.max(maxLat - minLat, 1e-6);

  const usableW = width - pad * 2;
  const usableH = height - pad * 2;
  const scale = Math.min(usableW / spanX, usableH / spanY);

  const plotW = spanX * scale;
  const plotH = spanY * scale;
  const offsetX = pad + (usableW - plotW) / 2;
  const offsetY = pad + (usableH - plotH) / 2;

  const project = (pt: [number, number]): [number, number] => {
    const x = offsetX + (pt[0] - minLon) * cosLat * scale;
    const y = offsetY + (maxLat - pt[1]) * scale;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  };

  const uniqueRawPts = ring.slice(0, -1);
  const maxRendered = 250;
  const stride = Math.max(1, Math.ceil(uniqueRawPts.length / maxRendered));
  const sampledRawPts =
    uniqueRawPts.length > maxRendered
      ? uniqueRawPts.filter((_, idx) => idx % stride === 0)
      : uniqueRawPts;
  const uniquePts = sampledRawPts.map(project);
  const closedPts = [...uniquePts, uniquePts[0] ?? [offsetX, offsetY]];
  const pathD = closedPts
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`)
    .join(' ')
    .concat(' Z');
  const showVertexDots = ring.length <= 24;
  const centroidPt: [number, number] | null =
    centroidLatE6 !== null && centroidLonE6 !== null
      ? project([centroidLonE6 / 1_000_000, centroidLatE6 / 1_000_000])
      : null;

  const approxWidthMeters = Math.round(spanX * 111_320);
  const scaleBarMeters = approxWidthMeters >= 200 ? 100 : Math.max(25, Math.round(approxWidthMeters / 4));
  const scaleBarPx = Math.min(
    usableW * 0.45,
    Math.max(44, Math.round((scaleBarMeters / Math.max(approxWidthMeters, 1)) * plotW))
  );

  const centroidLabel =
    centroidLatE6 !== null && centroidLonE6 !== null
      ? `${formatCoordE6(centroidLatE6, 'lat')}, ${formatCoordE6(centroidLonE6, 'lon')}`
      : 'WGS84 EPSG:4326';

  return (
    <figure className="relative bg-well p-4">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full"
        role="img"
        aria-label={`${title}. ${formatHectaresX100(areaHectaresX100)}, ${vertexCount ?? ring.length} polygon vertices, centered at ${centroidLabel}.`}
      >
        <title>{title}</title>

        {/* Subtle graticule crosshair ticks (no noisy grid boxes) */}
        <line
          x1={width / 2}
          y1={14}
          x2={width / 2}
          y2={height - 14}
          stroke="var(--color-border-hairline)"
          strokeWidth="1"
          strokeDasharray="3 5"
        />
        <line
          x1={14}
          y1={height / 2}
          x2={width - 14}
          y2={height / 2}
          stroke="var(--color-border-hairline)"
          strokeWidth="1"
          strokeDasharray="3 5"
        />

        {/* Corner calibration L-ticks (8x8px per DESIGN.md passport frame grammar) */}
        <path
          d={`M12 22V12H22 M${width - 22} 12H${width - 12}V22 M12 ${height - 22}V${height - 12}H22 M${width - 22} ${height - 12}H${width - 12}V${height - 22}`}
          fill="none"
          stroke="var(--color-border-control)"
          strokeWidth="1"
        />

        {/* Projected WGS84 Parcel Polygon */}
        <path
          d={pathD}
          fill="var(--color-status-verified-bg)"
          stroke="var(--color-status-verified-fg)"
          strokeWidth="2"
          strokeLinejoin="miter"
        />

        {/* Plot Vertices (<=24 pts) or single centroid marker (>24 pts to stay <=15KB) */}
        {showVertexDots ? (
          uniquePts.map(([x, y], idx) => (
            <circle
              key={idx}
              cx={x}
              cy={y}
              r="3.2"
              fill="var(--color-bg-elevated)"
              stroke="var(--color-status-verified-fg)"
              strokeWidth="1.5"
            />
          ))
        ) : (
          centroidPt && (
            <circle
              cx={centroidPt[0]}
              cy={centroidPt[1]}
              r="3.8"
              fill="var(--color-bg-elevated)"
              stroke="var(--color-status-verified-fg)"
              strokeWidth="1.75"
            />
          )
        )}

        {/* North arrow */}
        <g transform={`translate(${width - 30}, 32)`}>
          <line x1="0" y1="16" x2="0" y2="0" stroke="var(--color-text-secondary)" strokeWidth="1" />
          <path d="M-3.5 5L0 0L3.5 5" fill="none" stroke="var(--color-text-secondary)" strokeWidth="1" />
          <text
            x="0"
            y="28"
            textAnchor="middle"
            fill="var(--color-text-muted)"
            fontSize="12"
            fontFamily="var(--font-mono)"
          >
            N
          </text>
        </g>

        {/* Scale Bar */}
        <g transform={`translate(22, ${height - 24})`}>
          <line x1="0" y1="0" x2={scaleBarPx} y2="0" stroke="var(--color-text-primary)" strokeWidth="1.5" />
          <line x1="0" y1="-4" x2="0" y2="4" stroke="var(--color-text-primary)" strokeWidth="1" />
          <line x1={scaleBarPx} y1="-4" x2={scaleBarPx} y2="4" stroke="var(--color-text-primary)" strokeWidth="1" />
          <text
            x={scaleBarPx + 8}
            y="3"
            fill="var(--color-text-secondary)"
            fontSize="12"
            fontFamily="var(--font-mono)"
          >
            {`~${scaleBarMeters} m`}
          </text>
        </g>
      </svg>

      <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-hairline pt-3 text-[0.8125rem] text-ink-secondary">
        <span className="data-mono">{centroidLabel}</span>
        <span className="data-mono">
          {formatHectaresX100(areaHectaresX100)} · {vertexCount ?? ring.length} vertices
        </span>
      </figcaption>
    </figure>
  );
}
