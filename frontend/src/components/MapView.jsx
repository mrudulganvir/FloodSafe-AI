import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { RISK_COLORS } from './Legend';

// Fix Leaflet's default marker icons in bundlers
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

function createNodeIcon(nodeId, type) {
  if (type === 'current') {
    return L.divIcon({
      className: 'custom-node-icon node-current-location',
      html: '<span style="width:10px;height:10px;border-radius:50%;background:#ffffff;display:block;"></span>',
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });
  }

  let cssClass = 'custom-node-icon node-normal';
  if (type === 'start') cssClass = 'custom-node-icon node-start';
  else if (type === 'shelter') cssClass = 'custom-node-icon node-shelter';

  return L.divIcon({
    className: cssClass,
    html: `<span>${nodeId}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export const ALGO_COLORS = {
  bfs: '#9333ea',    // Clear Purple
  greedy: '#ea580c', // Warm Amber/Orange
  astar: '#0d9488',  // Refined Teal
};

function FitBoundsController({ bounds, nodes }) {
  const map = useMap();

  useEffect(() => {
    if (
      bounds &&
      typeof bounds.south === 'number' &&
      typeof bounds.north === 'number' &&
      typeof bounds.west === 'number' &&
      typeof bounds.east === 'number' &&
      (bounds.south !== bounds.north || bounds.west !== bounds.east)
    ) {
      map.fitBounds(
        [
          [bounds.south, bounds.west],
          [bounds.north, bounds.east],
        ],
        { padding: [28, 28], maxZoom: 16 }
      );
      return;
    }

    if (nodes && nodes.length > 1) {
      const latLngs = nodes.map((n) => [n.lat, n.lon]);
      map.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36], maxZoom: 15 });
    }
  }, [map, bounds, nodes]);

  return null;
}

function MapResizeController() {
  const map = useMap();

  useEffect(() => {
    const container = map.getContainer();
    if (!container || typeof ResizeObserver === 'undefined') {
      const handleResize = () => map.invalidateSize();
      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize);
    }

    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);

  return null;
}

function MapClickHandler({ onMapClick }) {
  useMapEvents({
    click(e) {
      if (onMapClick) {
        onMapClick({ lat: e.latlng.lat, lon: e.latlng.lng });
      }
    },
  });
  return null;
}

export default function MapView({
  nodes = [],
  edges = [],
  hazards = { blocked: [], risky: [] },
  startNode,
  destinationNode,
  routes = [],
  onSelectNode,
  bounds = null,
  showNodeMarkers = true,
  segmentRisks = [],
  originPoint = null,
  usingCurrentLocation = false,
  destinationPoint = null,
  recommendedRoute = null,
  onMapClick = null,
  pickingPoint = null,
  networkLoading = false,
}) {
  const defaultCenter = [20.5937, 78.9629];
  const defaultZoom = 5;

  const riskByEdgeId = React.useMemo(() => {
    const map = {};
    (segmentRisks || []).forEach((seg) => {
      if (seg.edge_id) {
        map[seg.edge_id] = seg;
      }
    });
    return map;
  }, [segmentRisks]);

  const nodeMap = React.useMemo(() => {
    const map = {};
    nodes.forEach((n) => {
      map[n.id] = [n.lat, n.lon];
    });
    return map;
  }, [nodes]);

  const hazardStatus = React.useMemo(() => {
    const blockedSet = new Set(
      (hazards.blocked || []).map(([u, v]) => `${u}-${v}`).concat(
        (hazards.blocked || []).map(([u, v]) => `${v}-${u}`)
      )
    );
    const riskySet = new Set(
      (hazards.risky || []).map(([u, v]) => `${u}-${v}`).concat(
        (hazards.risky || []).map(([u, v]) => `${v}-${u}`)
      )
    );
    return { blockedSet, riskySet };
  }, [hazards]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      {networkLoading && (
        <div
          style={{
            position: 'absolute',
            top: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1001,
            backgroundColor: '#0f1b2d',
            color: '#f8fafc',
            padding: '9px 16px',
            borderRadius: '999px',
            fontSize: '12.5px',
            fontWeight: '600',
            boxShadow: '0 4px 16px rgba(15, 27, 45, 0.22)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          <span className="fs-spinner" />
          <span>Retrieving OpenStreetMap road network...</span>
        </div>
      )}
      {!showNodeMarkers && edges.length === 0 && !networkLoading && (
        <div
          style={{
            position: 'absolute',
            bottom: '22px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 999,
            backgroundColor: 'rgba(15, 27, 45, 0.88)',
            color: '#f8fafc',
            padding: '8px 16px',
            borderRadius: '999px',
            fontSize: '12.5px',
            fontWeight: '500',
            boxShadow: '0 4px 14px rgba(15, 27, 45, 0.18)',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          Search and load a location to view its drivable road network
        </div>
      )}
      {pickingPoint && (
        <div
          style={{
            position: 'absolute',
            top: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            backgroundColor: pickingPoint === 'origin' ? '#0f766e' : '#15803d',
            color: '#ffffff',
            padding: '8px 16px',
            borderRadius: '999px',
            fontSize: '12.5px',
            fontWeight: '600',
            boxShadow: '0 4px 14px rgba(15, 27, 45, 0.22)',
            pointerEvents: 'none',
          }}
        >
          {pickingPoint === 'origin'
            ? 'Click on the map to set origin (A)'
            : 'Click on the map to set destination (B)'}
        </div>
      )}
      <MapContainer
        center={defaultCenter}
        zoom={defaultZoom}
        style={{
          width: '100%',
          height: '100%',
          cursor: pickingPoint ? 'crosshair' : 'grab',
        }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapResizeController />
        <FitBoundsController bounds={bounds} nodes={nodes} />
        <MapClickHandler onMapClick={onMapClick} />

        {/* Base Road Network Edges */}
        {edges.map((edge, idx) => {
          const fromCoords = nodeMap[edge.from];
          const toCoords = nodeMap[edge.to];
          const positions =
            edge.geometry && edge.geometry.length >= 2
              ? edge.geometry
              : fromCoords && toCoords
              ? [fromCoords, toCoords]
              : null;

          if (!positions) return null;

          const key = `${edge.from}-${edge.to}`;
          const edgeId = edge.id || `${edge.from}-${edge.to}-${edge.edge_key ?? 0}`;
          const segmentRisk = riskByEdgeId[edgeId] || null;
          const isBlocked = hazardStatus.blockedSet.has(key);
          const isRisky = hazardStatus.riskySet.has(key);

          const hasRoute = Boolean(recommendedRoute?.found);
          let color = edge.oneway ? '#475569' : '#64748b';
          let weight = showNodeMarkers ? 3.5 : 2.2;
          let opacity = showNodeMarkers ? 0.85 : (hasRoute ? 0.35 : 0.58);
          let dashArray = null;

          if (segmentRisk) {
            color = RISK_COLORS[segmentRisk.risk_category] || color;
            const isElevated =
              segmentRisk.risk_category === 'Very High' || segmentRisk.risk_category === 'High';
            weight = isElevated ? 3.4 : 2.4;
            opacity = hasRoute ? (isElevated ? 0.65 : 0.38) : (isElevated ? 0.9 : 0.72);
          } else if (isBlocked) {
            color = '#dc2626'; // Red
            weight = 4.5;
            opacity = 0.9;
            dashArray = '6, 8';
          } else if (isRisky) {
            color = '#d97706'; // Amber
            weight = 4.5;
            opacity = 0.9;
          }

          return (
            <Polyline
              key={edge.id || `${key}-${idx}`}
              positions={positions}
              pathOptions={{ color, weight, dashArray, opacity }}
            >
              <Tooltip sticky>
                <div style={{ fontSize: '13px', lineHeight: 1.4, maxWidth: '260px', whiteSpace: 'normal' }}>
                  <span style={{ fontWeight: '600' }}>{edge.label || `${edge.from} → ${edge.to}`}</span><br />
                  Distance: {edge.length_m} m<br />
                  {edge.oneway !== undefined && (
                    <>
                      Direction: {edge.oneway ? 'One-way' : 'Two-way'}<br />
                    </>
                  )}
                  {segmentRisk ? (
                    <>
                      Estimated Risk: <strong>{segmentRisk.risk_category}</strong> ({segmentRisk.risk_score})<br />
                      <span style={{ fontSize: '12px', color: '#475569' }}>{segmentRisk.explanation}</span>
                    </>
                  ) : (
                    <>
                      Condition: {isBlocked ? 'Blocked (Flooded)' : isRisky ? 'Risky (+500m penalty)' : 'Open / Normal'}
                    </>
                  )}
                </div>
              </Tooltip>
            </Polyline>
          );
        })}

        {/* Algorithm Route Polylines */}
        {routes.map((route, idx) => {
          if (!route.found || !route.path_coords || route.path_coords.length < 2) return null;
          const color = ALGO_COLORS[route.algorithm.toLowerCase()] || '#0d9488';
          const offsetWeight = 6 - idx * 1.5;

          return (
            <Polyline
              key={`route-${route.algorithm}-${idx}`}
              positions={route.path_coords}
              pathOptions={{
                color,
                weight: Math.max(offsetWeight, 3.5),
                opacity: 0.95,
              }}
            >
              <Tooltip sticky>
                <div style={{ fontSize: '13px', lineHeight: 1.4 }}>
                  <span style={{ fontWeight: '600', color }}>{route.algorithm.toUpperCase()} Route</span><br />
                  Hops: {route.path_node_ids.length - 1}<br />
                  Total Cost: {route.total_cost} m<br />
                  Physical Distance: {route.total_distance_m} m
                </div>
              </Tooltip>
            </Polyline>
          );
        })}

        {/* Highlighted Recommended Route (Real-World Mode) */}
        {recommendedRoute?.found && recommendedRoute.route_coords?.length >= 2 && (
          <>
            <Polyline
              positions={recommendedRoute.route_coords}
              pathOptions={{
                color: '#ffffff',
                weight: 11,
                opacity: 0.96,
              }}
            />
            <Polyline
              positions={recommendedRoute.route_coords}
              pathOptions={{
                color: '#1d4ed8',
                weight: 5.5,
                opacity: 1,
              }}
            >
              <Tooltip sticky>
                <div style={{ fontSize: '13px', lineHeight: 1.4 }}>
                  <span style={{ fontWeight: '700', color: '#1d4ed8' }}>Recommended Route</span><br />
                  Distance: {(recommendedRoute.total_distance_m / 1000).toFixed(2)} km ({recommendedRoute.total_distance_m} m)<br />
                  Est. Time: ~{recommendedRoute.estimated_travel_time_min} min<br />
                  Estimated Risk: <strong>{recommendedRoute.overall_risk_category}</strong>
                </div>
              </Tooltip>
            </Polyline>
          </>
        )}

        {/* Real-World Origin & Destination Markers */}
        {originPoint && (
          <Marker
            position={[
              recommendedRoute?.origin_snap?.snapped_lat ?? originPoint.lat,
              recommendedRoute?.origin_snap?.snapped_lon ?? originPoint.lon,
            ]}
            icon={createNodeIcon(usingCurrentLocation ? 'You' : 'A', usingCurrentLocation ? 'current' : 'start')}
          >
            <Popup>
              <div style={{ fontSize: '13px', color: '#0f172a' }}>
                <strong>{usingCurrentLocation ? 'Current Location (Origin)' : 'Starting Point'}</strong><br />
                Selected: {originPoint.lat.toFixed(5)}, {originPoint.lon.toFixed(5)}
                {recommendedRoute?.origin_snap && (
                  <>
                    <br />
                    Snapped to road ({recommendedRoute.origin_snap.snap_distance_m} m away)
                  </>
                )}
              </div>
            </Popup>
          </Marker>
        )}

        {destinationPoint && (
          <Marker
            position={[
              recommendedRoute?.destination_snap?.snapped_lat ?? destinationPoint.lat,
              recommendedRoute?.destination_snap?.snapped_lon ?? destinationPoint.lon,
            ]}
            icon={createNodeIcon('B', 'shelter')}
          >
            <Popup>
              <div style={{ fontSize: '13px', color: '#0f172a' }}>
                <strong>Destination</strong><br />
                Selected: {destinationPoint.lat.toFixed(5)}, {destinationPoint.lon.toFixed(5)}
                {recommendedRoute?.destination_snap && (
                  <>
                    <br />
                    Snapped to road ({recommendedRoute.destination_snap.snap_distance_m} m away)
                  </>
                )}
              </div>
            </Popup>
          </Marker>
        )}

        {/* Node Markers (shown in Demo mode) */}
        {showNodeMarkers && nodes.map((node) => {
          let nodeType = 'normal';
          if (node.id === startNode) nodeType = 'start';
          else if (node.id === destinationNode || node.is_shelter) nodeType = 'shelter';

          const icon = createNodeIcon(node.id, nodeType);

          return (
            <Marker
              key={node.id}
              position={[node.lat, node.lon]}
              icon={icon}
              eventHandlers={{
                click: () => {
                  if (onSelectNode) onSelectNode(node.id);
                },
              }}
            >
              <Popup>
                <div style={{ color: '#0f172a', fontSize: '13px', minWidth: '170px' }}>
                  <div style={{ fontWeight: '700', fontSize: '14px', marginBottom: '2px' }}>
                    {node.id}: {node.label}
                  </div>
                  {node.is_shelter && (
                    <div style={{ color: '#15803d', fontWeight: '600', marginBottom: '4px' }}>
                      Designated Shelter
                    </div>
                  )}
                  {node.note && (
                    <div style={{ color: '#64748b', fontSize: '12px', marginBottom: '8px' }}>
                      {node.note}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                    <button
                      onClick={() => onSelectNode && onSelectNode(node.id, 'start')}
                      style={{
                        padding: '4px 10px',
                        fontSize: '12px',
                        fontWeight: '500',
                        backgroundColor: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '4px',
                      }}
                    >
                      Set Start
                    </button>
                    <button
                      onClick={() => onSelectNode && onSelectNode(node.id, 'dest')}
                      style={{
                        padding: '4px 10px',
                        fontSize: '12px',
                        fontWeight: '500',
                        backgroundColor: '#15803d',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '4px',
                      }}
                    >
                      Set Shelter
                    </button>
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}
