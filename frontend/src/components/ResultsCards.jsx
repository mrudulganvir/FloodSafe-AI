import React from 'react';
import { ALGO_COLORS } from './MapView';

export default function ResultsCards({ results = [], loading = false }) {
  if (loading) {
    return (
      <div className="fs-card" style={{ padding: '18px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
        Running selected search algorithms...
      </div>
    );
  }

  if (!results || results.length === 0) {
    return (
      <div className="fs-card" style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
        Select parameters and click <strong>Compare Routes</strong> to evaluate algorithms.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
        <span style={{ fontSize: '14px', fontWeight: '600', color: '#0f2942' }}>
          Algorithm Comparison
        </span>
        <span style={{ fontSize: '12px', color: '#627d98' }}>
          {results.length} evaluated
        </span>
      </div>

      {results.map((res) => {
        const algoKey = res.algorithm.toLowerCase();
        const themeColor = ALGO_COLORS[algoKey] || '#0f766e';
        const hopCount = res.path_node_ids ? Math.max(res.path_node_ids.length - 1, 0) : 0;

        return (
          <div
            key={res.algorithm}
            className="fs-card"
            style={{
              borderLeft: `4px solid ${themeColor}`,
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '14px', fontWeight: '700', color: '#0f2942', textTransform: 'uppercase' }}>
                {res.algorithm}
              </span>
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: '600',
                  padding: '3px 9px',
                  borderRadius: '999px',
                  backgroundColor: res.found ? '#f0fdf4' : '#fef2f2',
                  color: res.found ? '#15803d' : '#b91c1c',
                }}
              >
                {res.found ? 'Route Found' : 'No Route'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', fontSize: '12px' }}>
              <div style={{ backgroundColor: '#f8f8f6', padding: '8px 10px', borderRadius: '8px' }}>
                <div style={{ fontSize: '11px', color: '#64748b' }}>Cost</div>
                <strong style={{ color: themeColor, fontSize: '13.5px' }}>{res.found ? `${res.total_cost} m` : '—'}</strong>
              </div>
              <div style={{ backgroundColor: '#f8f8f6', padding: '8px 10px', borderRadius: '8px' }}>
                <div style={{ fontSize: '11px', color: '#64748b' }}>Distance</div>
                <strong style={{ color: '#0f1b2d', fontSize: '13.5px' }}>{res.found ? `${res.total_distance_m} m` : '—'}</strong>
              </div>
              <div style={{ backgroundColor: '#f8f8f6', padding: '8px 10px', borderRadius: '8px' }}>
                <div style={{ fontSize: '11px', color: '#64748b' }}>Hops / Risk</div>
                <strong style={{ color: '#0f1b2d', fontSize: '13.5px' }}>
                  {res.found ? `${hopCount} / +${res.total_risk_penalty}m` : '—'}
                </strong>
              </div>
            </div>

            {res.found && res.path_node_ids && res.path_node_ids.length > 0 && (
              <div
                style={{
                  fontSize: '12px',
                  color: '#475569',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  wordBreak: 'break-word',
                }}
              >
                {res.path_node_ids.join(' → ')}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
