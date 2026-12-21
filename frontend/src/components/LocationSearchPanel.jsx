import React, { useState } from 'react';
import { searchLocations, loadRoadNetwork } from '../services/api';
import { RISK_COLORS } from './Legend';

export default function LocationSearchPanel({
  activeNetwork,
  onNetworkLoaded,
  radiusM = 500,
  onChangeRadius,
  riskAssessment,
  riskLoading = false,
  riskUnavailableMessage = null,
  onAssessRisk,
  originPoint = null,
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
  const [selectedPlaceId, setSelectedPlaceId] = useState(null);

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
      setCandidates(data.results || []);
      setHasSearched(true);
    } catch (err) {
      setCandidates([]);
      if (onError) onError(`Location search failed: ${err.message}`);
    } finally {
      setSearching(false);
    }
  };

  const handleSelectCandidate = async (candidate) => {
    try {
      setLoadingNetwork(true);
      setSelectedPlaceId(candidate.place_id);
      if (onError) onError(null);

      const network = await loadRoadNetwork({
        lat: candidate.lat,
        lon: candidate.lon,
        display_name: candidate.display_name,
        radius_m: Number(radiusM),
      });

      if (onNetworkLoaded) onNetworkLoaded(network);
    } catch (err) {
      if (onError) onError(`Failed to load road network: ${err.message}`);
    } finally {
      setLoadingNetwork(false);
    }
  };

  const busy = searching || loadingNetwork;

  return (
    <div
      style={{
        backgroundColor: '#ffffff',
        padding: '24px',
        borderRadius: '8px',
        border: '1px solid #e2e8f0',
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
      }}
    >
      <div>
        <h2
          style={{
            fontSize: '13px',
            fontWeight: '600',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            color: '#475569',
            marginBottom: '6px',
          }}
        >
          Real-World Location Search
        </h2>
        <p style={{ fontSize: '13px', color: '#64748b', margin: 0 }}>
          Search any city, neighbourhood, or street to load its drivable OpenStreetMap road network.
        </p>
      </div>

      <form onSubmit={handleSearch} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search city or neighbourhood..."
            disabled={busy}
            aria-label="Search location"
            style={{
              flex: 1,
              padding: '10px 12px',
              backgroundColor: '#f8fafc',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              fontSize: '14px',
              outline: 'none',
            }}
          />
          <button
            type="submit"
            disabled={busy}
            style={{
              padding: '10px 16px',
              backgroundColor: busy ? '#94a3b8' : '#0d9488',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              fontSize: '14px',
              fontWeight: '600',
              whiteSpace: 'nowrap',
            }}
          >
            {searching ? 'Searching...' : 'Search'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <label htmlFor="radius-select" style={{ fontSize: '13px', color: '#475569', fontWeight: '500' }}>
            Network Radius
          </label>
          <select
            id="radius-select"
            value={radiusM}
            onChange={(e) => onChangeRadius && onChangeRadius(Number(e.target.value))}
            disabled={busy}
            style={{
              padding: '6px 10px',
              backgroundColor: '#f8fafc',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              fontSize: '13px',
            }}
          >
            <option value={500}>500 m (fast)</option>
            <option value={1000}>1,000 m (standard)</option>
            <option value={1500}>1,500 m (wider)</option>
            <option value={2000}>2,000 m (large)</option>
          </select>
        </div>
      </form>

      {/* Search Results */}
      {hasSearched && candidates.length === 0 && (
        <div
          style={{
            padding: '12px',
            backgroundColor: '#f8fafc',
            borderRadius: '6px',
            border: '1px solid #e2e8f0',
            fontSize: '13px',
            color: '#64748b',
          }}
        >
          No matching locations found. Try a broader city or neighbourhood name.
        </div>
      )}

      {candidates.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: '600', color: '#64748b', textTransform: 'uppercase' }}>
            Select a location to load roads
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
            {candidates.map((cand) => {
              const isSelected = selectedPlaceId === cand.place_id;
              return (
                <button
                  key={cand.place_id || `${cand.lat}-${cand.lon}`}
                  type="button"
                  disabled={busy}
                  onClick={() => handleSelectCandidate(cand)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    backgroundColor: isSelected ? '#f0fdfa' : '#f8fafc',
                    border: `1px solid ${isSelected ? '#0d9488' : '#e2e8f0'}`,
                    borderRadius: '6px',
                    color: '#0f172a',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '3px',
                  }}
                >
                  <span style={{ fontSize: '13px', fontWeight: '600', lineHeight: 1.35 }}>
                    {cand.display_name}
                  </span>
                  <span style={{ fontSize: '12px', color: '#64748b' }}>
                    {cand.type ? `${cand.type} · ` : ''}
                    {cand.lat.toFixed(4)}, {cand.lon.toFixed(4)}
                    {loadingNetwork && isSelected ? ' · Loading road network...' : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Network Summary & Weather Risk Controls */}
      {activeNetwork && (
        <div
          style={{
            padding: '14px',
            backgroundColor: '#f0fdfa',
            borderRadius: '6px',
            border: '1px solid #99f6e4',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: '700', color: '#0f766e', textTransform: 'uppercase' }}>
              Loaded Road Network
            </span>
            <span
              style={{
                fontSize: '11px',
                fontWeight: '600',
                padding: '2px 7px',
                borderRadius: '999px',
                backgroundColor: activeNetwork.cached ? '#e0f2fe' : '#dcfce7',
                color: activeNetwork.cached ? '#0369a1' : '#15803d',
              }}
            >
              {activeNetwork.cached ? 'Cached Map' : 'Live OSM'}
            </span>
          </div>
          <div style={{ fontSize: '13px', fontWeight: '600', color: '#0f172a', lineHeight: 1.35 }}>
            {activeNetwork.name}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '12px', color: '#475569' }}>
            <span>Road segments: <strong>{activeNetwork.stats?.edge_count ?? 0}</strong></span>
            <span>One-way: <strong>{activeNetwork.stats?.oneway_edges ?? 0}</strong></span>
          </div>

          <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
            <button
              type="button"
              disabled={busy || riskLoading}
              onClick={() => onAssessRisk && onAssessRisk(false)}
              style={{
                flex: 1,
                padding: '10px 12px',
                backgroundColor: riskLoading ? '#94a3b8' : '#0f766e',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                fontSize: '13px',
                fontWeight: '600',
              }}
            >
              {riskLoading
                ? 'Assessing Weather Risk...'
                : riskAssessment
                ? 'Re-assess Risk'
                : 'Assess Weather Risk'}
            </button>
            {riskAssessment && (
              <button
                type="button"
                disabled={busy || riskLoading}
                onClick={() => onAssessRisk && onAssessRisk(true)}
                title="Fetch fresh weather data from Open-Meteo"
                style={{
                  padding: '10px 12px',
                  backgroundColor: '#ffffff',
                  color: '#0f766e',
                  border: '1px solid #0f766e',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: '600',
                }}
              >
                Refresh
              </button>
            )}
          </div>
        </div>
      )}

      {/* Weather Unavailable State */}
      {activeNetwork && riskUnavailableMessage && (
        <div
          style={{
            padding: '12px 14px',
            backgroundColor: '#fef2f2',
            borderRadius: '6px',
            border: '1px solid #fecaca',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', fontWeight: '700', color: '#991b1b', textTransform: 'uppercase' }}>
              Weather Data
            </span>
            <span
              style={{
                fontSize: '11px',
                fontWeight: '600',
                padding: '2px 7px',
                borderRadius: '999px',
                backgroundColor: '#fee2e2',
                color: '#b91c1c',
              }}
            >
              Unavailable
            </span>
          </div>
          <p style={{ fontSize: '12px', color: '#991b1b', margin: 0, lineHeight: 1.4 }}>
            {riskUnavailableMessage}
          </p>
        </div>
      )}

      {/* Weather Summary & Risk Distribution */}
      {activeNetwork && riskAssessment && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Weather Summary */}
          <div
            style={{
              padding: '12px 14px',
              backgroundColor: '#f8fafc',
              borderRadius: '6px',
              border: '1px solid #e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: '700', color: '#334155', textTransform: 'uppercase' }}>
                Weather ({riskAssessment.weather?.source || 'Open-Meteo'})
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: '600',
                  padding: '2px 7px',
                  borderRadius: '999px',
                  backgroundColor:
                    riskAssessment.weather?.status === 'cached' ? '#e0f2fe' : '#dcfce7',
                  color:
                    riskAssessment.weather?.status === 'cached' ? '#0369a1' : '#15803d',
                  textTransform: 'capitalize',
                }}
              >
                {riskAssessment.weather?.status || 'current'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px', color: '#475569' }}>
              <div>
                Intensity: <strong>{riskAssessment.weather?.rainfall_intensity || 'Unavailable'}</strong>
              </div>
              <div>
                Current:{' '}
                <strong>
                  {riskAssessment.weather?.current_precipitation_mm != null
                    ? `${riskAssessment.weather.current_precipitation_mm} mm/h`
                    : 'Missing'}
                </strong>
              </div>
              <div>
                Past 6h:{' '}
                <strong>
                  {riskAssessment.weather?.recent_6h_precipitation_mm != null
                    ? `${riskAssessment.weather.recent_6h_precipitation_mm} mm`
                    : 'Missing'}
                </strong>
              </div>
              <div>
                Next 6h:{' '}
                <strong>
                  {riskAssessment.weather?.forecast_6h_precipitation_mm != null
                    ? `${riskAssessment.weather.forecast_6h_precipitation_mm} mm`
                    : 'Missing'}
                </strong>
              </div>
            </div>

            {(riskAssessment.weather?.observation_time || riskAssessment.weather?.fetched_at) && (
              <div style={{ fontSize: '11px', color: '#64748b' }}>
                Timestamp:{' '}
                {riskAssessment.weather?.observation_time || riskAssessment.weather?.fetched_at}
              </div>
            )}
          </div>

          {/* Risk Distribution */}
          <div
            style={{
              padding: '12px 14px',
              backgroundColor: '#f8fafc',
              borderRadius: '6px',
              border: '1px solid #e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: '700', color: '#334155', textTransform: 'uppercase' }}>
                Estimated Road Risk
              </span>
              <span style={{ fontSize: '12px', fontWeight: '700', color: '#0f172a' }}>
                Overall: {riskAssessment.risk_summary?.overall_risk_level}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '12px' }}>
              {['Low', 'Moderate', 'High', 'Very High'].map((cat) => (
                <div
                  key={cat}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '4px',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#334155' }}>
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        backgroundColor: RISK_COLORS[cat],
                        display: 'inline-block',
                      }}
                    />
                    {cat}
                  </span>
                  <strong>{riskAssessment.risk_summary?.counts?.[cat] ?? 0}</strong>
                </div>
              ))}
            </div>
          </div>

          {/* Warnings */}
          {riskAssessment.warnings && riskAssessment.warnings.length > 0 && (
            <div
              style={{
                padding: '10px 12px',
                backgroundColor: '#fffbeb',
                borderRadius: '6px',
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

          {/* Explicit Disclaimer */}
          <div
            style={{
              padding: '10px 12px',
              backgroundColor: '#f1f5f9',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              fontSize: '11px',
              color: '#475569',
              lineHeight: 1.4,
            }}
          >
            <strong>Estimate only:</strong> {riskAssessment.disclaimer}
          </div>
        </div>
      )}

      {/* Route Planning Controls (Phase 3) */}
      {activeNetwork && (
        <div
          style={{
            padding: '14px',
            backgroundColor: '#f8fafc',
            borderRadius: '6px',
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', fontWeight: '700', color: '#334155', textTransform: 'uppercase' }}>
              Route Planner
            </span>
            {(originPoint || destinationPoint) && (
              <button
                type="button"
                onClick={onClearPoints}
                disabled={busy || routeLoading}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#64748b',
                  fontSize: '12px',
                  textDecoration: 'underline',
                  padding: 0,
                }}
              >
                Clear points
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <button
              type="button"
              disabled={busy || routeLoading}
              onClick={() => onStartPicking && onStartPicking('origin')}
              style={{
                textAlign: 'left',
                padding: '9px 12px',
                borderRadius: '6px',
                border: `1px solid ${pickingPoint === 'origin' ? '#2563eb' : '#cbd5e1'}`,
                backgroundColor: pickingPoint === 'origin' ? '#eff6ff' : '#ffffff',
                color: '#0f172a',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}
            >
              <span style={{ fontSize: '12px', fontWeight: '700', color: '#1e3a8a' }}>
                {pickingPoint === 'origin' ? 'Click map to set Starting Point...' : 'Starting Point (A)'}
              </span>
              <span style={{ fontSize: '12px', color: '#475569' }}>
                {originPoint
                  ? `${originPoint.lat.toFixed(5)}, ${originPoint.lon.toFixed(5)}`
                  : 'Click to select on map'}
              </span>
            </button>

            <button
              type="button"
              disabled={busy || routeLoading}
              onClick={() => onStartPicking && onStartPicking('destination')}
              style={{
                textAlign: 'left',
                padding: '9px 12px',
                borderRadius: '6px',
                border: `1px solid ${pickingPoint === 'destination' ? '#15803d' : '#cbd5e1'}`,
                backgroundColor: pickingPoint === 'destination' ? '#f0fdf4' : '#ffffff',
                color: '#0f172a',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}
            >
              <span style={{ fontSize: '12px', fontWeight: '700', color: '#14532d' }}>
                {pickingPoint === 'destination' ? 'Click map to set Destination...' : 'Destination (B)'}
              </span>
              <span style={{ fontSize: '12px', color: '#475569' }}>
                {destinationPoint
                  ? `${destinationPoint.lat.toFixed(5)}, ${destinationPoint.lon.toFixed(5)}`
                  : 'Click to select on map'}
              </span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <label htmlFor="risk-sensitivity-select" style={{ fontSize: '12px', color: '#475569', fontWeight: '500' }}>
              Risk Avoidance
            </label>
            <select
              id="risk-sensitivity-select"
              value={riskSensitivity}
              onChange={(e) => onChangeRiskSensitivity && onChangeRiskSensitivity(Number(e.target.value))}
              disabled={busy || routeLoading}
              style={{
                padding: '6px 10px',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                fontSize: '12px',
              }}
            >
              <option value={0.5}>Low (prefer shorter)</option>
              <option value={2.0}>Balanced (recommended)</option>
              <option value={5.0}>High (avoid risky roads)</option>
            </select>
          </div>

          <button
            type="button"
            disabled={busy || routeLoading || !originPoint || !destinationPoint}
            onClick={onRecommendRoute}
            style={{
              width: '100%',
              padding: '11px 14px',
              backgroundColor:
                routeLoading || !originPoint || !destinationPoint ? '#94a3b8' : '#2563eb',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              fontSize: '14px',
              fontWeight: '600',
            }}
          >
            {routeLoading ? 'Finding Recommended Route...' : 'Recommend Route'}
          </button>
        </div>
      )}

      {/* Journey Summary (Phase 3) */}
      {activeNetwork && recommendedRoute && (
        <div
          style={{
            padding: '14px',
            backgroundColor: recommendedRoute.found ? '#eff6ff' : '#fef2f2',
            borderRadius: '6px',
            border: `1px solid ${recommendedRoute.found ? '#bfdbfe' : '#fecaca'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: '700',
                color: recommendedRoute.found ? '#1e3a8a' : '#991b1b',
                textTransform: 'uppercase',
              }}
            >
              {recommendedRoute.found ? 'Journey Summary' : 'No Route Found'}
            </span>
            {recommendedRoute.weather && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: '600',
                  padding: '2px 7px',
                  borderRadius: '999px',
                  backgroundColor:
                    recommendedRoute.weather.status === 'unavailable'
                      ? '#fee2e2'
                      : recommendedRoute.weather.status === 'cached'
                      ? '#e0f2fe'
                      : '#dcfce7',
                  color:
                    recommendedRoute.weather.status === 'unavailable'
                      ? '#b91c1c'
                      : recommendedRoute.weather.status === 'cached'
                      ? '#0369a1'
                      : '#15803d',
                  textTransform: 'capitalize',
                }}
              >
                Weather: {recommendedRoute.weather.status}
              </span>
            )}
          </div>

          {!recommendedRoute.found ? (
            <p style={{ fontSize: '13px', color: '#991b1b', margin: 0, lineHeight: 1.45 }}>
              {recommendedRoute.message || 'No drivable route could be found between the selected points.'}
            </p>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div style={{ backgroundColor: '#ffffff', padding: '8px 10px', borderRadius: '6px', border: '1px solid #dbeafe' }}>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Distance</div>
                  <div style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a' }}>
                    {(recommendedRoute.total_distance_m / 1000).toFixed(2)} km
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    {recommendedRoute.total_distance_m} m
                  </div>
                </div>

                <div style={{ backgroundColor: '#ffffff', padding: '8px 10px', borderRadius: '6px', border: '1px solid #dbeafe' }}>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Est. Travel Time</div>
                  <div style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a' }}>
                    ~{recommendedRoute.estimated_travel_time_min} min
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>No live traffic</div>
                </div>

                <div style={{ backgroundColor: '#ffffff', padding: '8px 10px', borderRadius: '6px', border: '1px solid #dbeafe' }}>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Overall Est. Risk</div>
                  <div
                    style={{
                      fontSize: '15px',
                      fontWeight: '700',
                      color: RISK_COLORS[recommendedRoute.overall_risk_category] || '#0f172a',
                    }}
                  >
                    {recommendedRoute.overall_risk_category}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    Score: {recommendedRoute.overall_risk_score}
                  </div>
                </div>

                <div style={{ backgroundColor: '#ffffff', padding: '8px 10px', borderRadius: '6px', border: '1px solid #dbeafe' }}>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Elevated Risk</div>
                  <div style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a' }}>
                    {recommendedRoute.risk_summary?.elevated_risk_segments ?? 0} /{' '}
                    {recommendedRoute.risk_summary?.segment_count ?? 0}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    {recommendedRoute.risk_summary?.elevated_risk_percentage ?? 0}% of segments
                  </div>
                </div>
              </div>

              {(recommendedRoute.weather?.observation_time || recommendedRoute.weather?.fetched_at) && (
                <div style={{ fontSize: '11px', color: '#475569' }}>
                  Weather timestamp:{' '}
                  {recommendedRoute.weather.observation_time || recommendedRoute.weather.fetched_at}
                </div>
              )}

              {recommendedRoute.warnings && recommendedRoute.warnings.length > 0 && (
                <div
                  style={{
                    padding: '9px 11px',
                    backgroundColor: '#fffbeb',
                    borderRadius: '6px',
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

              <div style={{ fontSize: '11px', color: '#475569', lineHeight: 1.4 }}>
                <strong>Disclaimer:</strong> {recommendedRoute.disclaimer}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
