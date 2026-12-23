import React, { useState, useEffect } from 'react';
import MapView from './components/MapView';
import ControlPanel from './components/ControlPanel';
import LocationSearchPanel from './components/LocationSearchPanel';
import ResultsCards from './components/ResultsCards';
import Legend from './components/Legend';
import { getScenarios, getScenarioDetails, compareRoutes, assessNetworkRisk, recommendRoute } from './services/api';

export default function App() {
  const [mode, setMode] = useState('real'); // 'real' | 'demo'
  const [radiusM, setRadiusM] = useState(500);
  const [realNetwork, setRealNetwork] = useState(null);
  const [networkLoading, setNetworkLoading] = useState(false);
  const [riskAssessment, setRiskAssessment] = useState(null);
  const [riskLoading, setRiskLoading] = useState(false);
  const [riskUnavailableMessage, setRiskUnavailableMessage] = useState(null);

  const [pickingPoint, setPickingPoint] = useState(null); // 'origin' | 'destination' | null
  const [originPoint, setOriginPoint] = useState(null);
  const [usingCurrentLocation, setUsingCurrentLocation] = useState(false);
  const [locatingUser, setLocatingUser] = useState(false);
  const [destinationPoint, setDestinationPoint] = useState(null);
  const [riskSensitivity, setRiskSensitivity] = useState(2.0);
  const [recommendedRoute, setRecommendedRoute] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);

  const [scenarios, setScenarios] = useState([]);
  const [selectedScenarioId, setSelectedScenarioId] = useState('sample_1');
  const [scenarioDetail, setScenarioDetail] = useState(null);

  const [startNode, setStartNode] = useState('N1');
  const [destinationNode, setDestinationNode] = useState('N12');
  const [selectedAlgorithms, setSelectedAlgorithms] = useState(['bfs', 'greedy', 'astar']);

  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (mode !== 'demo') return;
    async function loadInitial() {
      try {
        setError(null);
        const data = await getScenarios();
        setScenarios(data);
        if (data && data.length > 0) {
          setSelectedScenarioId(data[0].id);
        }
      } catch (err) {
        setError(`Unable to connect to backend: ${err.message}`);
      }
    }
    loadInitial();
  }, [mode]);

  useEffect(() => {
    if (mode !== 'demo' || !selectedScenarioId) return;
    async function loadScenario() {
      try {
        setError(null);
        setResults([]);
        const detail = await getScenarioDetails(selectedScenarioId);
        setScenarioDetail(detail);
        if (detail.default_start) setStartNode(detail.default_start);
        if (detail.default_destination) setDestinationNode(detail.default_destination);
      } catch (err) {
        setError(`Failed to load scenario ${selectedScenarioId}: ${err.message}`);
      }
    }
    loadScenario();
  }, [mode, selectedScenarioId]);

  const handleCompare = async () => {
    if (!selectedScenarioId || !startNode || !destinationNode) return;
    try {
      setLoading(true);
      setError(null);
      const payload = {
        scenario_id: selectedScenarioId,
        start_node: startNode,
        destination_node: destinationNode,
        algorithms: selectedAlgorithms,
        hazards: scenarioDetail ? scenarioDetail.hazards : { blocked: [], risky: [] },
      };
      const response = await compareRoutes(payload);
      setResults(response.results || []);
    } catch (err) {
      setError(`Route planning error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleAlgorithm = (algoId) => {
    setSelectedAlgorithms((prev) =>
      prev.includes(algoId) ? prev.filter((id) => id !== algoId) : [...prev, algoId]
    );
  };

  const handleAssessRisk = async (refresh = false) => {
    if (!realNetwork?.network_id) return;
    try {
      setRiskLoading(true);
      setRiskUnavailableMessage(null);
      setError(null);
      const assessment = await assessNetworkRisk(realNetwork.network_id, refresh);
      setRiskAssessment(assessment);
    } catch (err) {
      setRiskAssessment(null);
      setRiskUnavailableMessage(
        `${err.message} Road risk levels could not be updated and are not assumed to be Low.`
      );
    } finally {
      setRiskLoading(false);
    }
  };

  const handleMapClick = (latlng) => {
    if (mode !== 'real' || !realNetwork || !pickingPoint) return;
    setError(null);
    if (pickingPoint === 'origin') {
      setOriginPoint(latlng);
      setUsingCurrentLocation(false);
      setRecommendedRoute(null);
      if (!destinationPoint) {
        setPickingPoint('destination');
      } else {
        setPickingPoint(null);
      }
    } else if (pickingPoint === 'destination') {
      setDestinationPoint(latlng);
      setRecommendedRoute(null);
      setPickingPoint(null);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!realNetwork) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Geolocation is not supported by your browser. Please select your starting point manually on the map.');
      return;
    }

    setError(null);
    setLocatingUser(true);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocatingUser(false);
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;

        const bounds = realNetwork.bounds;
        if (bounds) {
          const marginDeg = 0.005; // ~500m snap tolerance
          const outsideBounds =
            lat < bounds.south - marginDeg ||
            lat > bounds.north + marginDeg ||
            lon < bounds.west - marginDeg ||
            lon > bounds.east + marginDeg;

          if (outsideBounds) {
            setError(
              `Your current location (${lat.toFixed(4)}, ${lon.toFixed(4)}) is outside the loaded road network. Load a network near your location or select a starting point manually on the map.`
            );
            return;
          }
        }

        setOriginPoint({ lat, lon });
        setUsingCurrentLocation(true);
        setRecommendedRoute(null);
        if (!destinationPoint) {
          setPickingPoint('destination');
        } else {
          setPickingPoint(null);
        }
      },
      (geoErr) => {
        setLocatingUser(false);
        if (geoErr.code === 1) {
          setError('Location permission was denied. You can still select your starting point manually on the map.');
        } else if (geoErr.code === 3) {
          setError('Location request timed out. Please try again or select your starting point manually on the map.');
        } else {
          setError('Unable to determine your current location. Please select your starting point manually on the map.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleRecommendRoute = async () => {
    if (!realNetwork?.network_id || !originPoint || !destinationPoint) return;
    try {
      setRouteLoading(true);
      setError(null);
      const res = await recommendRoute({
        network_id: realNetwork.network_id,
        origin: originPoint,
        destination: destinationPoint,
        risk_sensitivity: riskSensitivity,
      });
      setRecommendedRoute(res);
    } catch (err) {
      setError(`Route recommendation failed: ${err.message}`);
    } finally {
      setRouteLoading(false);
    }
  };

  const handleSelectNodeFromMap = (nodeId, asRole) => {
    if (asRole === 'start') setStartNode(nodeId);
    else if (asRole === 'dest') setDestinationNode(nodeId);
    else {
      if (nodeId !== startNode) setDestinationNode(nodeId);
    }
  };

  const isDemo = mode === 'demo';
  const nodes = isDemo ? (scenarioDetail?.graph?.nodes || []) : (realNetwork?.graph?.nodes || []);
  const edges = isDemo ? (scenarioDetail?.graph?.edges || []) : (realNetwork?.graph?.edges || []);
  const hazards = isDemo ? (scenarioDetail?.hazards || { blocked: [], risky: [] }) : { blocked: [], risky: [] };

  const totalEdges = edges.length;
  const blockedCount = (hazards.blocked || []).length;
  const riskyCount = (hazards.risky || []).length;
  const normalCount = Math.max(totalEdges - blockedCount - riskyCount, 0);

  return (
    <div className="fs-app-shell">
      {/* Refined Deep Navy Header */}
      <header className="fs-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: 'rgba(20, 184, 166, 0.16)',
              border: '1px solid rgba(45, 212, 191, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#2dd4bf"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
              <line x1="9" y1="3" x2="9" y2="18" />
              <line x1="15" y1="6" x2="15" y2="21" />
            </svg>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <span
              style={{
                fontSize: '16.5px',
                fontWeight: '700',
                letterSpacing: '-0.02em',
                color: '#ffffff',
                whiteSpace: 'nowrap',
              }}
            >
              FloodSafe AI
            </span>
            <span
              style={{
                width: '1px',
                height: '14px',
                backgroundColor: 'rgba(255, 255, 255, 0.2)',
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontSize: '13px',
                color: '#cbd5e1',
                fontWeight: '400',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Flood-aware route planning
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '3px',
              padding: '3px',
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
              borderRadius: '9px',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode('real');
              }}
              style={{
                padding: '5px 12px',
                borderRadius: '6px',
                border: 'none',
                fontSize: '12.5px',
                fontWeight: '600',
                backgroundColor: mode === 'real' ? '#0d9488' : 'transparent',
                color: mode === 'real' ? '#ffffff' : '#cbd5e1',
              }}
            >
              Real-World
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode('demo');
              }}
              style={{
                padding: '5px 12px',
                borderRadius: '6px',
                border: 'none',
                fontSize: '12.5px',
                fontWeight: '600',
                backgroundColor: mode === 'demo' ? '#0d9488' : 'transparent',
                color: mode === 'demo' ? '#ffffff' : '#cbd5e1',
              }}
            >
              Bengaluru Demo
            </button>
          </div>
        </div>
      </header>

      {/* Main 60/40 Workspace */}
      <main className="fs-workspace">
        {/* LEFT SIDE: Interactive Map (~60% width) */}
        <div className="fs-map-pane">
          <MapView
            nodes={nodes}
            edges={edges}
            hazards={hazards}
            startNode={isDemo ? startNode : null}
            destinationNode={isDemo ? destinationNode : null}
            routes={isDemo ? results : []}
            onSelectNode={isDemo ? handleSelectNodeFromMap : null}
            bounds={isDemo ? null : (realNetwork?.bounds || null)}
            showNodeMarkers={isDemo}
            segmentRisks={isDemo ? [] : (riskAssessment?.segments || [])}
            originPoint={isDemo ? null : originPoint}
            usingCurrentLocation={isDemo ? false : usingCurrentLocation}
            destinationPoint={isDemo ? null : destinationPoint}
            recommendedRoute={isDemo ? null : recommendedRoute}
            onMapClick={isDemo ? null : handleMapClick}
            pickingPoint={isDemo ? null : pickingPoint}
            networkLoading={isDemo ? false : networkLoading}
          />

          <div style={{ position: 'absolute', bottom: '18px', left: '18px', zIndex: 998, maxWidth: 'calc(100% - 36px)' }}>
            <Legend mode={mode} />
          </div>
        </div>

        {/* RIGHT SIDE: Spacious Scrollable Control Panel (~40% width) */}
        <aside className="fs-control-pane">
          <div className="fs-control-scroll">
            {error && (
              <div
                role="alert"
                style={{
                  backgroundColor: '#fef2f2',
                  color: '#991b1b',
                  padding: '11px 14px',
                  borderRadius: '10px',
                  border: '1px solid #fecaca',
                  fontSize: '12.5px',
                  lineHeight: 1.45,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '10px',
                }}
              >
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="Dismiss error"
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#991b1b',
                    fontWeight: '700',
                    fontSize: '15px',
                    lineHeight: 1,
                    padding: '0 2px',
                  }}
                >
                  ×
                </button>
              </div>
            )}

            {isDemo ? (
              <>
                <ControlPanel
                  scenarios={scenarios}
                  selectedScenarioId={selectedScenarioId}
                  onSelectScenario={setSelectedScenarioId}
                  nodes={nodes}
                  startNode={startNode}
                  destinationNode={destinationNode}
                  onChangeStart={setStartNode}
                  onChangeDestination={setDestinationNode}
                  selectedAlgorithms={selectedAlgorithms}
                  onToggleAlgorithm={handleToggleAlgorithm}
                  onCompare={handleCompare}
                  loading={loading}
                  hazardCounts={{ normal: normalCount, risky: riskyCount, blocked: blockedCount }}
                />
                <ResultsCards results={results} loading={loading} />
              </>
            ) : (
              <LocationSearchPanel
                activeNetwork={realNetwork}
                radiusM={radiusM}
                onChangeRadius={setRadiusM}
                onNetworkLoadingChange={setNetworkLoading}
                onNetworkLoaded={(network) => {
                  setRealNetwork(network);
                  setRiskAssessment(null);
                  setRiskUnavailableMessage(null);
                  setOriginPoint(null);
                  setUsingCurrentLocation(false);
                  setDestinationPoint(null);
                  setRecommendedRoute(null);
                  setPickingPoint('origin');
                }}
                riskAssessment={riskAssessment}
                riskLoading={riskLoading}
                riskUnavailableMessage={riskUnavailableMessage}
                onAssessRisk={handleAssessRisk}
                originPoint={originPoint}
                usingCurrentLocation={usingCurrentLocation}
                locatingUser={locatingUser}
                onUseCurrentLocation={handleUseCurrentLocation}
                destinationPoint={destinationPoint}
                pickingPoint={pickingPoint}
                onStartPicking={(role) => setPickingPoint(role)}
                onClearPoints={() => {
                  setOriginPoint(null);
                  setUsingCurrentLocation(false);
                  setDestinationPoint(null);
                  setRecommendedRoute(null);
                  setPickingPoint(null);
                }}
                riskSensitivity={riskSensitivity}
                onChangeRiskSensitivity={(val) => {
                  setRiskSensitivity(val);
                  setRecommendedRoute(null);
                }}
                onRecommendRoute={handleRecommendRoute}
                routeLoading={routeLoading}
                recommendedRoute={recommendedRoute}
                onError={setError}
              />
            )}

            <p
              style={{
                marginTop: 'auto',
                paddingTop: '8px',
                fontSize: '11.5px',
                color: '#64748b',
                lineHeight: 1.45,
                textAlign: 'center',
              }}
            >
              Risk estimates are indicative and do not confirm actual road flooding or road safety.
            </p>
          </div>
        </aside>
      </main>
    </div>
  );
}
