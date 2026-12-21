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
  const [riskAssessment, setRiskAssessment] = useState(null);
  const [riskLoading, setRiskLoading] = useState(false);
  const [riskUnavailableMessage, setRiskUnavailableMessage] = useState(null);

  const [pickingPoint, setPickingPoint] = useState(null); // 'origin' | 'destination' | null
  const [originPoint, setOriginPoint] = useState(null);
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
        setError(`Unable to connect to backend: ${err.message}. Ensure backend is running at http://localhost:8000.`);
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

  const headerLocationLabel = isDemo
    ? 'Bengaluru Demo Network'
    : (realNetwork ? realNetwork.name : 'No location loaded');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', backgroundColor: '#f8fafc' }}>
      {/* 1. Header / Navigation */}
      <header
        style={{
          backgroundColor: '#090d16',
          borderBottom: '1px solid #1e293b',
          padding: '14px 28px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {/* Subtle GIS/Route Icon */}
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#0d9488"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
            <line x1="9" y1="3" x2="9" y2="18" />
            <line x1="15" y1="6" x2="15" y2="21" />
          </svg>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
            <span style={{ fontSize: '18px', fontWeight: '700', letterSpacing: '-0.02em', color: '#f8fafc' }}>
              FloodSafe AI
            </span>
            <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: '400' }}>
              Flood-aware pathfinding simulation
            </span>
          </div>
        </div>

        <div style={{ fontSize: '12px', color: '#94a3b8', fontWeight: '500', maxWidth: '420px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {headerLocationLabel}
        </div>
      </header>

      {/* 2. Main Content Container */}
      <main style={{ maxWidth: '1600px', width: '100%', margin: '0 auto', padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
        {error && (
          <div
            style={{
              backgroundColor: '#fef2f2',
              color: '#991b1b',
              padding: '12px 16px',
              borderRadius: '6px',
              border: '1px solid #fecaca',
              fontSize: '14px',
            }}
          >
            {error}
          </div>
        )}

        {/* Top Section: Sidebar + Map */}
        <div className="floodsafe-layout">
          {/* Left Column: Sidebar Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Mode Switcher */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '6px',
                padding: '6px',
                backgroundColor: '#ffffff',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('real');
                }}
                style={{
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: '600',
                  backgroundColor: mode === 'real' ? '#0d9488' : 'transparent',
                  color: mode === 'real' ? '#ffffff' : '#475569',
                }}
              >
                Real-World Map
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('demo');
                }}
                style={{
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: '600',
                  backgroundColor: mode === 'demo' ? '#0d9488' : 'transparent',
                  color: mode === 'demo' ? '#ffffff' : '#475569',
                }}
              >
                Bengaluru Demo
              </button>
            </div>

            {isDemo ? (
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
            ) : (
              <LocationSearchPanel
                activeNetwork={realNetwork}
                radiusM={radiusM}
                onChangeRadius={setRadiusM}
                onNetworkLoaded={(network) => {
                  setRealNetwork(network);
                  setRiskAssessment(null);
                  setRiskUnavailableMessage(null);
                  setOriginPoint(null);
                  setDestinationPoint(null);
                  setRecommendedRoute(null);
                  setPickingPoint('origin');
                }}
                riskAssessment={riskAssessment}
                riskLoading={riskLoading}
                riskUnavailableMessage={riskUnavailableMessage}
                onAssessRisk={handleAssessRisk}
                originPoint={originPoint}
                destinationPoint={destinationPoint}
                pickingPoint={pickingPoint}
                onStartPicking={(role) => setPickingPoint(role)}
                onClearPoints={() => {
                  setOriginPoint(null);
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
          </div>

          {/* Right Column: Interactive Map & Map Legend */}
          <div className="floodsafe-map-column">
            <div className="floodsafe-map-frame">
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
                destinationPoint={isDemo ? null : destinationPoint}
                recommendedRoute={isDemo ? null : recommendedRoute}
                onMapClick={isDemo ? null : handleMapClick}
                pickingPoint={isDemo ? null : pickingPoint}
              />
            </div>

            <Legend mode={mode} />
          </div>
        </div>

        {/* Bottom Section: Comparison Metrics Cards (Demo Mode Only) */}
        {isDemo && <ResultsCards results={results} loading={loading} />}
      </main>

      {/* 3. Discreet Footer */}
      <footer
        style={{
          marginTop: 'auto',
          padding: '20px 28px',
          textAlign: 'center',
          fontSize: '12px',
          color: '#64748b',
          borderTop: '1px solid #e2e8f0',
          backgroundColor: '#ffffff',
        }}
      >
        Academic simulation — flood hazards are simulated, not live data.
      </footer>
    </div>
  );
}
