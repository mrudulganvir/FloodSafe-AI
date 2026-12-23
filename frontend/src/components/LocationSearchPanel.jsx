import React, { useState } from 'react';
import { searchLocations, loadRoadNetwork } from '../services/api';
import Legend, { RISK_COLORS } from './Legend';

function StatusPill({ label, tone = 'neutral' }) {
  const tones = {
    neutral: { bg: '#f1f5f9', color: '#475569' },
    teal: { bg: '#eef7f6', color: '#0f766e' },
    blue: { bg: '#e0f2fe', color: '#0369a1' },
    green: { bg: '#f0fdf4', color: '#15803d' },
    amber: { bg: '#fffbeb', color: '#b45309' },
    red: { bg: '#fef2f2', color: '#b91c1c' },
  };
  const t = tones[tone] || tones.neutral;

  return (
    <span
      style={{
        fontSize: '11.5px',
        fontWeight: '600',
        padding: '3px 9px',
        borderRadius: '999px',
        backgroundColor: t.bg,
        color: t.color,
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  );
}

const RADIUS_OPTIONS = [
  { value: 500, label: '500 m' },
  { value: 1000, label: '1 km' },
  { value: 1500, label: '1.5 km' },
  { value: 2000, label: '2 km' },
];

const SENSITIVITY_OPTIONS = [
  { value: 0.5, label: 'Low' },
  { value: 2.0, label: 'Balanced' },
  { value: 5.0, label: 'High' },
];

export default function LocationSearchPanel({
  activeNetwork,
  onNetworkLoaded,
  onNetworkLoadingChange,
  radiusM = 500,
  onChangeRadius,
  riskAssessment,
  riskLoading = false,
  riskUnavailableMessage = null,
  onAssessRisk,
  originPoint = null,
  usingCurrentLocation = false,
  locatingUser = false,
  onUseCurrentLocation,
  destinationPoint = null,
  pickingPoint = null,
  onStartPicking,
  onClearPoints,
  riskSensitivity = 2.0,
  onChangeRiskSensitivity,
  onRecommendRoute,
  routeLoading = false,
  recommendedRoute = null,
  onError,
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [loadingNetwork, setLoadingNetwork] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [weatherCollapsed, setWeatherCollapsed] = useState(false);

  const setNetworkLoadingState = (val) => {
    setLoadingNetwork(val);
    if (onNetworkLoadingChange) onNetworkLoadingChange(val);
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      if (onError) onError('Please enter at least 2 characters to search for a location.');
      return;
    }

    try {
      setSearching(true);
      setHasSearched(false);
      if (onError) onError(null);
      const data = await searchLocations(trimmed, 5);
      const list = data.results || [];
      setCandidates(list);
      setSelectedCandidate(list.length > 0 ? list[0] : null);
      setHasSearched(true);
    } catch (err) {
      setCandidates([]);
      setSelectedCandidate(null);
      if (onError) onError(`Location search failed: ${err.message}`);
    } finally {
      setSearching(false);
    }
  };

  const handleLoadNetwork = async (candidateOverride = null) => {
    const target = candidateOverride || selectedCandidate;
    const payload = target
      ? {
          lat: target.lat,
          lon: target.lon,
          display_name: target.display_name,
          radius_m: Number(radiusM),
        }
      : activeNetwork?.center
      ? {
          lat: activeNetwork.center.lat,
          lon: activeNetwork.center.lon,
          display_name: activeNetwork.name,
          radius_m: Number(radiusM),
        }
      : null;

    if (!payload) return;

    try {
      setNetworkLoadingState(true);
      if (onError) onError(null);
      const network = await loadRoadNetwork(payload);
      if (onNetworkLoaded) onNetworkLoaded(network);
    } catch (err) {
      if (onError) onError(`Failed to load road network: ${err.message}`);
    } finally {
      setNetworkLoadingState(false);
    }
  };

  const busy = searching || loadingNetwork;
  const canLoadNetwork = Boolean(selectedCandidate || activeNetwork?.center);
  const weatherUnavailable =
    Boolean(riskUnavailableMessage) || riskAssessment?.weather?.status === 'unavailable';

  const riskCounts = riskAssessment?.risk_summary?.counts || {};
  const totalRiskSegs = ['Low', 'Moderate', 'High', 'Very High'].reduce(
    (acc, k) => acc + (riskCounts[k] || 0),
    0
  );

  const googleMapsUrl =
    recommendedRoute?.found && originPoint && destinationPoint
      ? `https://www.google.com/maps/dir/?${new URLSearchParams({
          api: '1',
          origin: `${originPoint.lat},${originPoint.lon}`,
          destination: `${destinationPoint.lat},${destinationPoint.lon}`,
          travelmode: 'driving',
        }).toString()}`
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* 1. LOCATION & ROAD NETWORK */}
      <section className="fs-card">
        <div className="fs-card-header">
          <div>
            <h2 className="fs-card-title">Location & Road Network</h2>
            <p className="fs-card-subtitle">Search an area and load drivable OpenStreetMap streets</p>
          </div>
          {activeNetwork && (
            <StatusPill
              label={activeNetwork.cached ? 'Cached' : 'Live OSM'}
              tone={activeNetwork.cached ? 'blue' : 'green'}
            />
          )}
        </div>

        <div className="fs-card-body">
          <form onSubmit={handleSearch} style={{ display: 'flex', gap: '8px' }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#94a3b8"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  pointerEvents: 'none',
                }}
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                className="fs-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search city, district, or street..."
                disabled={busy}
                aria-label="Search location"
                style={{ paddingLeft: '36px' }}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{
                height: '40px',
                padding: '0 16px',
                backgroundColor: busy ? '#94a3b8' : '#0f2942',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                fontSize: '13px',
                fontWeight: '600',
                whiteSpace: 'nowrap',
              }}
            >
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {hasSearched && candidates.length === 0 && (
            <div
              style={{
                padding: '10px 12px',
                backgroundColor: '#f8fafc',
                borderRadius: '10px',
                fontSize: '12.5px',
                color: '#64748b',
              }}
            >
              No matching locations found. Try a broader city or neighbourhood name.
            </div>
          )}

          {candidates.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '185px', overflowY: 'auto' }}>
              {candidates.map((cand) => {
                const isSelected =
                  selectedCandidate &&
                  (selectedCandidate.place_id
                    ? selectedCandidate.place_id === cand.place_id
                    : selectedCandidate.lat === cand.lat && selectedCandidate.lon === cand.lon);
                const googleMapsUrl =
    recommendedRoute?.found && originPoint && destinationPoint
      ? `https://www.google.com/maps/dir/?${new URLSearchParams({
          api: '1',
          origin: `${originPoint.lat},${originPoint.lon}`,
          destination: `${destinationPoint.lat},${destinationPoint.lon}`,
          travelmode: 'driving',
        }).toString()}`
      : null;

  return (
                  <button
                    key={cand.place_id || `${cand.lat}-${cand.lon}`}
                    type="button"
                    disabled={busy}
                    onClick={() => setSelectedCandidate(cand)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      backgroundColor: isSelected ? '#eef7f6' : '#f8f8f6',
                      border: `1px solid ${isSelected ? '#0f766e' : 'rgba(15, 27, 45, 0.06)'}`,
                      borderRadius: '10px',
                      color: '#0f1b2d',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    <span style={{ fontSize: '13px', fontWeight: '600', lineHeight: 1.35 }}>
                      {cand.display_name}
                    </span>
                    <span style={{ fontSize: '11.5px', color: '#64748b' }}>
                      {cand.type ? `${cand.type} · ` : ''}
                      {cand.lat.toFixed(4)}, {cand.lon.toFixed(4)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Network Radius Segmented Control + Load Button */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12.5px', fontWeight: '600', color: '#475569' }}>
                Network Radius
              </span>
              <span style={{ fontSize: '12px', color: '#64748b' }}>
                {radiusM >= 1000 ? `${radiusM / 1000} km` : `${radiusM} m`}
              </span>
            </div>
            <div className="fs-segmented" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {RADIUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={busy}
                  onClick={() => onChangeRadius && onChangeRadius(opt.value)}
                  className={`fs-segmented-btn ${radiusM === opt.value ? 'is-active' : ''}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={busy || !canLoadNetwork}
            onClick={() => handleLoadNetwork()}
            style={{
              width: '100%',
              height: '42px',
              backgroundColor: busy || !canLoadNetwork ? '#cbd5e1' : '#0d9488',
              color: busy || !canLoadNetwork ? '#64748b' : '#ffffff',
              border: 'none',
              borderRadius: '10px',
              fontSize: '13.5px',
              fontWeight: '600',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
            }}
          >
            {loadingNetwork && <span className="fs-spinner" />}
            <span>{loadingNetwork ? 'Retrieving OSM Network...' : 'Load Road Network'}</span>
          </button>

          {activeNetwork && !loadingNetwork && (
            <div
              style={{
                padding: '12px 14px',
                backgroundColor: '#eef7f6',
                borderRadius: '10px',
                border: '1px solid #b8e0dc',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: '600', color: '#0f1b2d', lineHeight: 1.35 }}>
                {activeNetwork.name}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '12px', color: '#475569' }}>
                <span>Segments: <strong style={{ color: '#0f1b2d' }}>{activeNetwork.stats?.edge_count ?? 0}</strong></span>
                <span>One-way: <strong style={{ color: '#0f1b2d' }}>{activeNetwork.stats?.oneway_edges ?? 0}</strong></span>
                <span>Radius: <strong style={{ color: '#0f1b2d' }}>{activeNetwork.radius_m ?? radiusM} m</strong></span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 2. WEATHER & ESTIMATED RISK */}
      <section className="fs-card">
        <div className="fs-card-header">
          <div>
            <h2 className="fs-card-title">Weather & Estimated Risk</h2>
            <p className="fs-card-subtitle">Open-Meteo precipitation and segment risk</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {riskUnavailableMessage ? (
              <StatusPill label="Unavailable" tone="red" />
            ) : riskAssessment ? (
              <StatusPill
                label={
                  riskAssessment.weather?.status === 'unavailable'
                    ? 'Uncertain'
                    : riskAssessment.risk_summary?.overall_risk_level || 'Assessed'
                }
                tone={
                  riskAssessment.weather?.status === 'unavailable'
                    ? 'amber'
                    : riskAssessment.risk_summary?.overall_risk_level === 'Low'
                    ? 'green'
                    : riskAssessment.risk_summary?.overall_risk_level === 'Moderate'
                    ? 'amber'
                    : 'red'
                }
              />
            ) : (
              <StatusPill label="Not assessed" tone="neutral" />
            )}
            {activeNetwork && (
              <button
                type="button"
                onClick={() => setWeatherCollapsed((prev) => !prev)}
                aria-label={weatherCollapsed ? 'Expand weather section' : 'Collapse weather section'}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#64748b',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{
                    transform: weatherCollapsed ? 'rotate(0deg)' : 'rotate(180deg)',
                    transition: 'transform 0.15s ease',
                  }}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {!weatherCollapsed && (
          <div className="fs-card-body">
            {!activeNetwork ? (
              <div style={{ fontSize: '13px', color: '#64748b' }}>
                Load a road network above to fetch rainfall data and estimate road-segment risk.
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={busy || riskLoading}
                    onClick={() => onAssessRisk && onAssessRisk(false)}
                    style={{
                      flex: 1,
                      height: '40px',
                      backgroundColor: riskLoading ? '#94a3b8' : '#0f2942',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '10px',
                      fontSize: '13px',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                    }}
                  >
                    {riskLoading && <span className="fs-spinner" />}
                    <span>
                      {riskLoading
                        ? 'Assessing Risk...'
                        : riskAssessment
                        ? 'Re-assess Risk'
                        : 'Assess Weather Risk'}
                    </span>
                  </button>
                  {riskAssessment && (
                    <button
                      type="button"
                      disabled={busy || riskLoading}
                      onClick={() => onAssessRisk && onAssessRisk(true)}
                      title="Fetch fresh weather data from Open-Meteo"
                      style={{
                        height: '40px',
                        padding: '0 14px',
                        backgroundColor: '#ffffff',
                        color: '#0f1b2d',
                        border: '1px solid #dce0e5',
                        borderRadius: '10px',
                        fontSize: '13px',
                        fontWeight: '600',
                      }}
                    >
                      Refresh
                    </button>
                  )}
                </div>

                {riskUnavailableMessage && (
                  <div
                    style={{
                      padding: '11px 13px',
                      backgroundColor: '#fef2f2',
                      borderRadius: '10px',
                      border: '1px solid #fecaca',
                      fontSize: '12.5px',
                      color: '#991b1b',
                      lineHeight: 1.45,
                    }}
                  >
                    <strong>Weather unavailable:</strong> {riskUnavailableMessage}
                  </div>
                )}

                {riskAssessment && (
                  <>
                    <div
                      style={{
                        padding: '12px 14px',
                        backgroundColor: '#f0f9ff',
                        border: '1px solid #bae6fd',
                        borderRadius: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '12px', fontWeight: '600', color: '#475569' }}>
                          {riskAssessment.weather?.source || 'Open-Meteo'}
                        </span>
                        <StatusPill
                          label={`Data: ${riskAssessment.weather?.status || 'current'}`}
                          tone={
                            riskAssessment.weather?.status === 'unavailable'
                              ? 'red'
                              : riskAssessment.weather?.status === 'cached'
                              ? 'blue'
                              : 'green'
                          }
                        />
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
                        <div>
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>Intensity</div>
                          <div style={{ fontSize: '13.5px', fontWeight: '600', color: '#0f1b2d' }}>
                            {riskAssessment.weather?.rainfall_intensity || 'Unavailable'}
                          </div>
                        </div>
                        <div>
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>Current</div>
                          <div style={{ fontSize: '13.5px', fontWeight: '600', color: '#0f1b2d' }}>
                            {riskAssessment.weather?.current_precipitation_mm != null
                              ? `${riskAssessment.weather.current_precipitation_mm} mm/h`
                              : 'Missing'}
                          </div>
                        </div>
                        <div>
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>Past 6h</div>
                          <div style={{ fontSize: '13.5px', fontWeight: '600', color: '#0f1b2d' }}>
                            {riskAssessment.weather?.recent_6h_precipitation_mm != null
                              ? `${riskAssessment.weather.recent_6h_precipitation_mm} mm`
                              : 'Missing'}
                          </div>
                        </div>
                        <div>
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>Next 6h</div>
                          <div style={{ fontSize: '13.5px', fontWeight: '600', color: '#0f1b2d' }}>
                            {riskAssessment.weather?.forecast_6h_precipitation_mm != null
                              ? `${riskAssessment.weather.forecast_6h_precipitation_mm} mm`
                              : 'Missing'}
                          </div>
                        </div>
                      </div>

                      {(riskAssessment.weather?.observation_time || riskAssessment.weather?.fetched_at) && (
                        <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                          Updated: {riskAssessment.weather?.observation_time || riskAssessment.weather?.fetched_at}
                        </div>
                      )}
                    </div>

                    {/* Proportional Risk Bar + Counts */}
                    {!weatherUnavailable && totalRiskSegs > 0 && (
                      <div style={{ display: 'flex', height: '6px', borderRadius: '999px', overflow: 'hidden', backgroundColor: '#e2e8f0' }}>
                        {['Low', 'Moderate', 'High', 'Very High'].map((cat) => {
                          const pct = ((riskCounts[cat] || 0) / totalRiskSegs) * 100;
                          if (pct <= 0) return null;
                          const googleMapsUrl =
    recommendedRoute?.found && originPoint && destinationPoint
      ? `https://www.google.com/maps/dir/?${new URLSearchParams({
          api: '1',
          origin: `${originPoint.lat},${originPoint.lon}`,
          destination: `${destinationPoint.lat},${destinationPoint.lon}`,
          travelmode: 'driving',
        }).toString()}`
      : null;

  return (
                            <div
                              key={cat}
                              style={{ width: `${pct}%`, backgroundColor: RISK_COLORS[cat] }}
                              title={`${cat}: ${riskCounts[cat]}`}
                            />
                          );
                        })}
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                      {[
                        { cat: 'Low', bg: '#f0fdf4', border: '#bbf7d0' },
                        { cat: 'Moderate', bg: '#fffbeb', border: '#fde68a' },
                        { cat: 'High', bg: '#fff7ed', border: '#fed7aa' },
                        { cat: 'Very High', bg: '#fef2f2', border: '#fecaca' },
                      ].map(({ cat, bg, border }) => (
                        <div
                          key={cat}
                          style={{
                            padding: '8px 6px',
                            backgroundColor: bg,
                            border: `1px solid ${border}`,
                            borderRadius: '8px',
                            textAlign: 'center',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', fontSize: '12px', color: '#334e68' }}>
                            <span
                              style={{
                                width: '7px',
                                height: '7px',
                                borderRadius: '50%',
                                backgroundColor: RISK_COLORS[cat],
                                display: 'inline-block',
                              }}
                            />
                            <span>{cat === 'Very High' ? 'V. High' : cat}</span>
                          </div>
                          <div style={{ fontSize: '15px', fontWeight: '700', color: '#102a43', marginTop: '2px' }}>
                            {weatherUnavailable ? '—' : riskCounts[cat] ?? 0}
                          </div>
                        </div>
                      ))}
                    </div>

                    {riskAssessment.warnings && riskAssessment.warnings.length > 0 && (
                      <div
                        style={{
                          padding: '10px 12px',
                          backgroundColor: '#fffbeb',
                          borderRadius: '10px',
                          border: '1px solid #fde68a',
                          fontSize: '12px',
                          color: '#92400e',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '4px',
                        }}
                      >
                        {riskAssessment.warnings.map((w, idx) => (
                          <div key={idx}>• {w}</div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                <Legend mode="real" compact />
              </>
            )}
          </div>
        )}
      </section>

      {/* 3. JOURNEY PLANNING */}
      <section className="fs-card">
        <div className="fs-card-header">
          <div>
            <h2 className="fs-card-title">Journey Planning</h2>
            <p className="fs-card-subtitle">Select origin & destination directly on the map</p>
          </div>
          {(originPoint || destinationPoint) && (
            <button
              type="button"
              onClick={onClearPoints}
              disabled={busy || routeLoading}
              style={{
                background: 'none',
                border: 'none',
                color: '#0f766e',
                fontSize: '12.5px',
                fontWeight: '600',
                padding: '2px 4px',
              }}
            >
              Clear
            </button>
          )}
        </div>

        <div className="fs-card-body">
          {!activeNetwork ? (
            <div style={{ fontSize: '13px', color: '#64748b' }}>
              Load a road network to place origin (A) and destination (B) pins on the map.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <button
                  type="button"
                  disabled={busy || routeLoading || locatingUser}
                  onClick={() => onUseCurrentLocation && onUseCurrentLocation()}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 11px',
                    borderRadius: '8px',
                    border: `1px solid ${usingCurrentLocation ? '#2563eb' : '#d9e2ec'}`,
                    backgroundColor: usingCurrentLocation ? '#eff6ff' : '#ffffff',
                    color: usingCurrentLocation ? '#1d4ed8' : '#0f2942',
                    fontSize: '12px',
                    fontWeight: '600',
                  }}
                >
                  {locatingUser ? (
                    <span className="fs-spinner" />
                  ) : (
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="3" />
                      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                    </svg>
                  )}
                  <span>{locatingUser ? 'Detecting...' : 'Use My Location'}</span>
                </button>
                {usingCurrentLocation && (
                  <StatusPill label="Current location active" tone="blue" />
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button
                  type="button"
                  disabled={busy || routeLoading || locatingUser}
                  onClick={() => onStartPicking && onStartPicking('origin')}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: `1.5px solid ${
                      pickingPoint === 'origin'
                        ? '#0f766e'
                        : usingCurrentLocation
                        ? '#93c5fd'
                        : '#e2e5e9'
                    }`,
                    backgroundColor:
                      pickingPoint === 'origin'
                        ? '#eef7f6'
                        : usingCurrentLocation
                        ? '#eff6ff'
                        : '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <span
                    style={{
                      width: '26px',
                      height: '26px',
                      borderRadius: '50%',
                      backgroundColor: usingCurrentLocation ? '#2563eb' : '#0f766e',
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: '700',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    A
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '12px', fontWeight: '700', color: '#0f1b2d' }}>
                      {pickingPoint === 'origin'
                        ? 'Click map...'
                        : usingCurrentLocation
                        ? 'Origin (GPS)'
                        : 'Origin'}
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {originPoint
                        ? `${originPoint.lat.toFixed(4)}, ${originPoint.lon.toFixed(4)}`
                        : 'Select on map'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={busy || routeLoading}
                  onClick={() => onStartPicking && onStartPicking('destination')}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: `1.5px solid ${pickingPoint === 'destination' ? '#15803d' : '#e2e5e9'}`,
                    backgroundColor: pickingPoint === 'destination' ? '#f0fdf4' : '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <span
                    style={{
                      width: '26px',
                      height: '26px',
                      borderRadius: '50%',
                      backgroundColor: '#15803d',
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: '700',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    B
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '12px', fontWeight: '700', color: '#0f1b2d' }}>
                      {pickingPoint === 'destination' ? 'Click map...' : 'Destination'}
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {destinationPoint
                        ? `${destinationPoint.lat.toFixed(4)}, ${destinationPoint.lon.toFixed(4)}`
                        : 'Select on map'}
                    </div>
                  </div>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: '600', color: '#475569' }}>
                    Risk Avoidance
                  </span>
                  <span style={{ fontSize: '12px', color: '#64748b' }}>
                    {riskSensitivity === 0.5
                      ? 'Prefer shorter'
                      : riskSensitivity === 5.0
                      ? 'Avoid risky roads'
                      : 'Balanced'}
                  </span>
                </div>
                <div className="fs-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                  {SENSITIVITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={busy || routeLoading}
                      onClick={() => onChangeRiskSensitivity && onChangeRiskSensitivity(opt.value)}
                      className={`fs-segmented-btn ${riskSensitivity === opt.value ? 'is-active' : ''}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={busy || routeLoading || !originPoint || !destinationPoint}
                onClick={onRecommendRoute}
                style={{
                  width: '100%',
                  height: '44px',
                  backgroundColor:
                    busy || routeLoading || !originPoint || !destinationPoint ? '#cbd5e1' : '#0d9488',
                  color:
                    busy || routeLoading || !originPoint || !destinationPoint ? '#64748b' : '#ffffff',
                  border: 'none',
                  borderRadius: '10px',
                  fontSize: '14px',
                  fontWeight: '600',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                {routeLoading && <span className="fs-spinner" />}
                <span>{routeLoading ? 'Calculating Route...' : 'Recommend Route'}</span>
              </button>
            </>
          )}
        </div>
      </section>

      {/* 4. JOURNEY SUMMARY */}
      {activeNetwork && recommendedRoute && (
        <section className="fs-card" style={{ borderColor: recommendedRoute.found ? '#b8e0dc' : '#fecaca' }}>
          <div className="fs-card-header">
            <div>
              <h2 className="fs-card-title">Journey Summary</h2>
              <p className="fs-card-subtitle">
                {recommendedRoute.found ? 'Recommended flood-aware route' : 'Route unavailable'}
              </p>
            </div>
            {recommendedRoute.weather && (
              <StatusPill
                label={`Weather: ${recommendedRoute.weather.status}`}
                tone={
                  recommendedRoute.weather.status === 'unavailable'
                    ? 'red'
                    : recommendedRoute.weather.status === 'cached'
                    ? 'blue'
                    : 'green'
                }
              />
            )}
          </div>

          <div className="fs-card-body">
            {!recommendedRoute.found ? (
              <div
                style={{
                  padding: '11px 13px',
                  backgroundColor: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: '10px',
                  fontSize: '13px',
                  color: '#991b1b',
                  lineHeight: 1.45,
                }}
              >
                {recommendedRoute.message || 'No drivable route could be found between the selected points.'}
              </div>
            ) : (
              <>
                {/* Prominent Hero Metrics */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', padding: '12px 14px', borderRadius: '10px' }}>
                    <div style={{ fontSize: '12px', fontWeight: '500', color: '#1e40af' }}>Estimated Distance</div>
                    <div style={{ fontSize: '21px', fontWeight: '700', color: '#0f2942', lineHeight: 1.2, marginTop: '3px' }}>
                      {(recommendedRoute.total_distance_m / 1000).toFixed(2)} <span style={{ fontSize: '13px', fontWeight: '600', color: '#3b82f6' }}>km</span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#486581', marginTop: '2px' }}>
                      {recommendedRoute.total_distance_m} m
                    </div>
                  </div>

                  <div style={{ backgroundColor: '#f0fdfa', border: '1px solid #99f6e4', padding: '12px 14px', borderRadius: '10px' }}>
                    <div style={{ fontSize: '12px', fontWeight: '500', color: '#0f766e' }}>Est. Travel Time</div>
                    <div style={{ fontSize: '21px', fontWeight: '700', color: '#0f2942', lineHeight: 1.2, marginTop: '3px' }}>
                      ~{recommendedRoute.estimated_travel_time_min} <span style={{ fontSize: '13px', fontWeight: '600', color: '#0d9488' }}>min</span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#486581', marginTop: '2px' }}>
                      Excludes live traffic
                    </div>
                  </div>

                  <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', padding: '12px 14px', borderRadius: '10px' }}>
                    <div style={{ fontSize: '12px', fontWeight: '500', color: '#486581' }}>Overall Est. Risk</div>
                    <div
                      style={{
                        fontSize: '17px',
                        fontWeight: '700',
                        color:
                          recommendedRoute.weather?.status === 'unavailable'
                            ? '#b45309'
                            : RISK_COLORS[recommendedRoute.overall_risk_category] || '#102a43',
                        marginTop: '3px',
                      }}
                    >
                      {recommendedRoute.weather?.status === 'unavailable'
                        ? 'Uncertain'
                        : recommendedRoute.overall_risk_category}
                    </div>
                    <div style={{ fontSize: '12px', color: '#627d98', marginTop: '2px' }}>
                      Score: {recommendedRoute.overall_risk_score}
                    </div>
                  </div>

                  <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', padding: '12px 14px', borderRadius: '10px' }}>
                    <div style={{ fontSize: '12px', fontWeight: '500', color: '#486581' }}>Elevated Segments</div>
                    <div style={{ fontSize: '17px', fontWeight: '700', color: '#102a43', marginTop: '3px' }}>
                      {recommendedRoute.risk_summary?.elevated_risk_segments ?? 0} /{' '}
                      {recommendedRoute.risk_summary?.segment_count ?? 0}
                    </div>
                    <div style={{ fontSize: '12px', color: '#627d98', marginTop: '2px' }}>
                      {recommendedRoute.risk_summary?.elevated_risk_percentage ?? 0}% of route
                    </div>
                  </div>
                </div>

                {(recommendedRoute.weather?.observation_time || recommendedRoute.weather?.fetched_at) && (
                  <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                    Weather timestamp: {recommendedRoute.weather.observation_time || recommendedRoute.weather.fetched_at}
                  </div>
                )}

                {recommendedRoute.warnings && recommendedRoute.warnings.length > 0 && (
                  <div
                    style={{
                      padding: '10px 12px',
                      backgroundColor: '#fffbeb',
                      borderRadius: '10px',
                      border: '1px solid #fde68a',
                      fontSize: '12px',
                      color: '#92400e',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    {recommendedRoute.warnings.map((w, idx) => (
                      <div key={idx}>• {w}</div>
                    ))}
                  </div>
                )}

                {googleMapsUrl && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '2px' }}>
                    <a
                      href={googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        width: '100%',
                        height: '40px',
                        backgroundColor: '#0f2942',
                        color: '#ffffff',
                        borderRadius: '10px',
                        fontSize: '13.5px',
                        fontWeight: '600',
                        textDecoration: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                      }}
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polygon points="3 11 22 2 13 21 11 13 3 11" />
                      </svg>
                      <span>Navigate in Google Maps</span>
                    </a>
                    <div style={{ fontSize: '11.5px', color: '#627d98', lineHeight: 1.4 }}>
                      Google Maps calculates its own navigation route, which may differ from FloodSafe&apos;s risk-aware recommendation.
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
