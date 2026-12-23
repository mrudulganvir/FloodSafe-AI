import React from 'react';
import { ALGO_COLORS } from './MapView';

export const RISK_COLORS = {
  Low: '#16a34a',
  Moderate: '#eab308',
  High: '#ea580c',
  'Very High': '#dc2626',
};

export default function Legend({ mode = 'demo', compact = false }) {
  if (mode === 'real') {
    const riskItems = [
      { label: 'Low', color: RISK_COLORS.Low },
      { label: 'Moderate', color: RISK_COLORS.Moderate },
      { label: 'High', color: RISK_COLORS.High },
      { label: 'Very High', color: RISK_COLORS['Very High'] },
      { label: 'Unassessed', color: '#94a3b8' },
    ];

    return (
      <div
        style={{
          backgroundColor: compact ? '#f8f8f6' : 'rgba(255, 255, 255, 0.96)',
          padding: compact ? '9px 12px' : '8px 14px',
          borderRadius: compact ? '10px' : '999px',
          border: '1px solid rgba(15, 27, 45, 0.08)',
          fontSize: '12px',
          color: '#334155',
          display: 'flex',
          flexWrap: 'wrap',
          gap: compact ? '8px 14px' : '14px',
          alignItems: 'center',
          boxShadow: compact ? 'none' : '0 4px 14px rgba(15, 27, 45, 0.1)',
        }}
      >
        <span style={{ fontWeight: '600', color: '#0f1b2d' }}>Road Risk:</span>
        {riskItems.map((item) => (
          <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '12px',
                height: '3.5px',
                backgroundColor: item.color,
                display: 'inline-block',
                borderRadius: '999px',
              }}
            />
            <span>{item.label}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      style={{
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        padding: '8px 14px',
        borderRadius: '999px',
        border: '1px solid rgba(15, 27, 45, 0.08)',
        fontSize: '12px',
        color: '#334155',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '10px 14px',
        alignItems: 'center',
        boxShadow: '0 4px 14px rgba(15, 27, 45, 0.1)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#0f766e', display: 'inline-block' }} />
        <span>Start</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#15803d', display: 'inline-block' }} />
        <span>Shelter</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: '14px', height: '3px', backgroundColor: '#94a3b8', display: 'inline-block' }} />
        <span>Open</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: '14px', height: '3px', backgroundColor: '#d97706', display: 'inline-block' }} />
        <span>Risky</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: '14px', height: '3px', borderTop: '2px dashed #dc2626', display: 'inline-block' }} />
        <span>Blocked</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: '12px', height: '3.5px', backgroundColor: ALGO_COLORS.bfs, display: 'inline-block', borderRadius: '2px' }} />
        <span>BFS</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: '12px', height: '3.5px', backgroundColor: ALGO_COLORS.greedy, display: 'inline-block', borderRadius: '2px' }} />
        <span>Greedy</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: '12px', height: '3.5px', backgroundColor: ALGO_COLORS.astar, display: 'inline-block', borderRadius: '2px' }} />
        <span>A*</span>
      </div>
    </div>
  );
}
