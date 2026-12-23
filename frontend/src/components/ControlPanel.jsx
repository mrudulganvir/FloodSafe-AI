import React from 'react';

export default function ControlPanel({
  scenarios = [],
  selectedScenarioId,
  onSelectScenario,
  nodes = [],
  startNode,
  destinationNode,
  onChangeStart,
  onChangeDestination,
  selectedAlgorithms = [],
  onToggleAlgorithm,
  onCompare,
  loading = false,
  hazardCounts = { normal: 0, risky: 0, blocked: 0 },
}) {
  return (
    <section className="fs-card">
      <div className="fs-card-header">
        <div>
          <h2 className="fs-card-title">Bengaluru Demo Simulation</h2>
          <p className="fs-card-subtitle">Compare classical pathfinding under simulated hazards</p>
        </div>
      </div>

      <div className="fs-card-body">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label htmlFor="scenario-select" style={{ fontSize: '12.5px', fontWeight: '600', color: '#475569' }}>
            Flood Scenario
          </label>
          <select
            id="scenario-select"
            className="fs-select"
            value={selectedScenarioId}
            onChange={(e) => onSelectScenario(e.target.value)}
            disabled={loading}
          >
            {scenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label
              htmlFor="start-node-select"
              style={{
                fontSize: '12.5px',
                fontWeight: '600',
                color: '#0f766e',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#0f766e', display: 'inline-block' }} />
              Start Node
            </label>
            <select
              id="start-node-select"
              className="fs-select"
              value={startNode}
              onChange={(e) => onChangeStart(e.target.value)}
              disabled={loading}
            >
              {nodes.map((n) => (
                <option key={`start-${n.id}`} value={n.id}>
                  {n.id}: {n.label}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label
              htmlFor="dest-node-select"
              style={{
                fontSize: '12.5px',
                fontWeight: '600',
                color: '#15803d',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#15803d', display: 'inline-block' }} />
              Shelter Node
            </label>
            <select
              id="dest-node-select"
              className="fs-select"
              value={destinationNode}
              onChange={(e) => onChangeDestination(e.target.value)}
              disabled={loading}
            >
              {nodes.map((n) => (
                <option key={`dest-${n.id}`} value={n.id}>
                  {n.id}: {n.label} {n.is_shelter ? '(Shelter)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '12.5px', fontWeight: '600', color: '#475569' }}>
            Algorithms
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {[
              { id: 'bfs', label: 'BFS (Fewest segments)', color: '#9333ea' },
              { id: 'greedy', label: 'Greedy (Heuristic search)', color: '#ea580c' },
              { id: 'astar', label: 'A* (Cost-optimal)', color: '#0d9488' },
            ].map((algo) => (
              <label
                key={algo.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  backgroundColor: '#f8f8f6',
                  cursor: 'pointer',
                  fontSize: '13px',
                  color: '#0f1b2d',
                  userSelect: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={selectedAlgorithms.includes(algo.id)}
                  onChange={() => onToggleAlgorithm(algo.id)}
                  disabled={loading}
                  style={{ width: '15px', height: '15px', accentColor: algo.color }}
                />
                <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: algo.color, display: 'inline-block' }} />
                <span>{algo.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '9px 12px',
            backgroundColor: '#f8f8f6',
            borderRadius: '10px',
            fontSize: '12.5px',
            color: '#475569',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#64748b' }} />
            Open: <strong style={{ color: '#0f1b2d' }}>{hazardCounts.normal || 0}</strong>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#d97706' }} />
            Risky: <strong style={{ color: '#0f1b2d' }}>{hazardCounts.risky || 0}</strong>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#dc2626' }} />
            Blocked: <strong style={{ color: '#0f1b2d' }}>{hazardCounts.blocked || 0}</strong>
          </span>
        </div>

        <button
          type="button"
          onClick={onCompare}
          disabled={loading || selectedAlgorithms.length === 0}
          style={{
            width: '100%',
            height: '44px',
            backgroundColor: loading || selectedAlgorithms.length === 0 ? '#cbd5e1' : '#0f766e',
            color: loading || selectedAlgorithms.length === 0 ? '#64748b' : '#ffffff',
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
          {loading && <span className="fs-spinner" />}
          <span>{loading ? 'Evaluating Paths...' : 'Compare Routes'}</span>
        </button>
      </div>
    </section>
  );
}
