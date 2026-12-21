"""
routing_service.py
==================
Phase 3: Risk-Aware Route Recommendation Engine.

Implements:
  - Geographic nearest-node snapping with out-of-bounds validation
  - Dijkstra shortest-path routing on directed MultiDiGraph networks
  - Risk-adjusted edge cost model:
        C(e) = L(e) * (1 + alpha * R(e))
    where L(e) is physical length in metres, R(e) in [0, 1] is estimated road
    risk (defaulting to MISSING_RISK_FALLBACK = 0.35 when unknown, never 0),
    and alpha >= 0 is the configurable risk sensitivity parameter.
  - Exact parallel-edge & geometry reconstruction in travel order
  - Estimated travel time from OSM maxspeed or documented highway-class fallbacks
"""

import heapq
import itertools
import logging
import math
import re
from typing import Any, Optional
import networkx as nx

logger = logging.getLogger("floodsafe.routing")

from app.services.graph_service import haversine_distance
from app.services.osm_service import load_cached_multidigraph
from app.services.risk_service import (
    MISSING_WEATHER_BASELINE,
    RISK_DISCLAIMER,
    apply_risk_to_graph,
    categorize_risk_score,
)
from app.services.weather_service import (
    WeatherUnavailableError,
    get_weather_for_location,
)


# --------------------------------------------------------------------------
# Configurable constants & assumptions
# --------------------------------------------------------------------------

DEFAULT_RISK_SENSITIVITY: float = 2.0
MAX_SNAP_DISTANCE_M: float = 500.0
MISSING_RISK_FALLBACK: float = MISSING_WEATHER_BASELINE  # 0.35 (never 0.0)

# Fallback speeds (km/h) when OSM 'maxspeed' is missing or unparseable.
# These are static free-flow estimates, NOT live traffic speeds.
DEFAULT_SPEEDS_KMH: dict[str, float] = {
    "motorway": 80.0,
    "motorway_link": 50.0,
    "trunk": 65.0,
    "trunk_link": 45.0,
    "primary": 50.0,
    "primary_link": 35.0,
    "secondary": 45.0,
    "secondary_link": 30.0,
    "tertiary": 35.0,
    "tertiary_link": 25.0,
    "residential": 25.0,
    "living_street": 15.0,
    "unclassified": 25.0,
    "service": 20.0,
}
FALLBACK_DEFAULT_SPEED_KMH: float = 30.0

ROUTE_DISCLAIMER = (
    f"{RISK_DISCLAIMER} Travel time is an estimate based on road speed limits or "
    "road-class defaults and does not include live traffic conditions."
)


class InvalidCoordinateError(ValueError):
    """Raised when latitude or longitude values are invalid."""


class PointOutsideNetworkError(ValueError):
    """Raised when a selected point is too far from the loaded road network."""


class SameOriginDestinationError(ValueError):
    """Raised when origin and destination snap to the same road junction."""


def _validate_lat_lon(lat: float, lon: float) -> None:
    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise InvalidCoordinateError("Coordinates must be finite numbers.")
    if lat < -90.0 or lat > 90.0 or lon < -180.0 or lon > 180.0:
        raise InvalidCoordinateError("Coordinates are out of valid geographic range.")


def snap_to_nearest_node(
    G: nx.MultiDiGraph,
    lat: float,
    lon: float,
    max_snap_distance_m: float = MAX_SNAP_DISTANCE_M,
) -> dict[str, Any]:
    """
    Snap (lat, lon) to the nearest road-network node using Haversine distance.
    Raises PointOutsideNetworkError if the nearest node is farther than max_snap_distance_m.
    """
    _validate_lat_lon(lat, lon)

    if G.number_of_nodes() == 0:
        raise ValueError("Loaded road network contains no nodes.")

    best_node: Optional[str] = None
    best_dist = math.inf
    best_lat = 0.0
    best_lon = 0.0

    for node_id, data in G.nodes(data=True):
        n_lat = float(data["lat"])
        n_lon = float(data["lon"])
        dist = haversine_distance(lat, lon, n_lat, n_lon)
        if dist < best_dist:
            best_dist = dist
            best_node = str(node_id)
            best_lat = n_lat
            best_lon = n_lon

    assert best_node is not None
    rounded_dist = round(best_dist, 1)

    if best_dist > max_snap_distance_m:
        raise PointOutsideNetworkError(
            f"Selected location is {rounded_dist} m away from the nearest road in this network "
            f"(maximum allowed is {int(max_snap_distance_m)} m). Please select a point within the loaded area."
        )

    return {
        "node_id": best_node,
        "requested_lat": round(lat, 6),
        "requested_lon": round(lon, 6),
        "snapped_lat": round(best_lat, 6),
        "snapped_lon": round(best_lon, 6),
        "snap_distance_m": rounded_dist,
    }


def parse_maxspeed_kmh(maxspeed_raw: Any, highway_raw: Any) -> tuple[float, bool]:
    """
    Parse OSM maxspeed into km/h. Falls back to highway-class defaults when missing.
    Returns (speed_kmh, used_fallback).
    """
    if maxspeed_raw:
        text = str(maxspeed_raw).strip().lower()
        match = re.search(r"(\d+(?:\.\d+)?)", text)
        if match:
            val = float(match.group(1))
            if "mph" in text:
                val *= 1.60934
            if 5.0 <= val <= 130.0:
                return round(val, 1), False

    highway_str = str(highway_raw or "").strip().lower()
    primary_class = highway_str.split(",")[0].strip() if highway_str else ""
    fallback = DEFAULT_SPEEDS_KMH.get(primary_class, FALLBACK_DEFAULT_SPEED_KMH)
    return fallback, True


def compute_edge_routing_cost(
    edge_data: dict[str, Any],
    risk_sensitivity: float = DEFAULT_RISK_SENSITIVITY,
) -> tuple[float, float, bool]:
    """
    Compute risk-adjusted routing cost C(e) = L(e) * (1 + alpha * R(e)).
    Returns (cost, effective_risk_score, risk_was_missing).
    """
    if edge_data.get("status") == "blocked":
        return math.inf, 1.0, False

    length_m = max(float(edge_data.get("length_m", 0.0)), 0.0)
    raw_risk = edge_data.get("risk_score")
    if raw_risk is None:
        eff_risk = MISSING_RISK_FALLBACK
        missing = True
    else:
        eff_risk = min(max(float(raw_risk), 0.0), 1.0)
        missing = False

    cost = length_m * (1.0 + max(risk_sensitivity, 0.0) * eff_risk)
    return cost, eff_risk, missing


def find_risk_aware_route(
    G: nx.MultiDiGraph,
    origin_node: str,
    dest_node: str,
    risk_sensitivity: float = DEFAULT_RISK_SENSITIVITY,
) -> dict[str, Any]:
    """
    Run Dijkstra's algorithm on a directed MultiDiGraph using risk-adjusted edge costs.
    Respects one-way directionality, parallel edges, and blocked edges.
    Reconstructs exact road geometry, physical distance, length-weighted risk, and travel time.
    """
    if origin_node not in G or dest_node not in G:
        raise ValueError("Origin or destination node does not exist in the graph.")

    dist_cost: dict[str, float] = {origin_node: 0.0}
    parent_edge: dict[str, tuple[str, int]] = {}
    visited: set[str] = set()
    tie_breaker = itertools.count()
    frontier: list[tuple[float, int, str]] = [(0.0, next(tie_breaker), origin_node)]

    found = False
    while frontier:
        curr_cost, _, u = heapq.heappop(frontier)
        if u in visited:
            continue
        visited.add(u)

        if u == dest_node:
            found = True
            break

        for v in G.neighbors(u):
            if v in visited:
                continue

            # Evaluate all parallel edges between u -> v and select lowest-cost non-blocked edge
            best_edge_cost = math.inf
            best_key: Optional[int] = None
            edges_uv = G[u][v] if G.is_multigraph() else {0: G[u][v]}

            for key, data in edges_uv.items():
                edge_cost, _, _ = compute_edge_routing_cost(data, risk_sensitivity=risk_sensitivity)
                if edge_cost < best_edge_cost:
                    best_edge_cost = edge_cost
                    best_key = int(key)

            if math.isinf(best_edge_cost) or best_key is None:
                continue

            candidate_cost = curr_cost + best_edge_cost
            if candidate_cost < dist_cost.get(v, math.inf):
                dist_cost[v] = candidate_cost
                parent_edge[v] = (u, best_key)
                heapq.heappush(frontier, (candidate_cost, next(tie_breaker), v))

    if not found:
        return {
            "found": False,
            "message": (
                "No drivable route could be found between the selected origin and destination. "
                "One-way street restrictions or disconnected road segments may prevent access."
            ),
            "route_coords": [],
            "total_distance_m": 0.0,
            "estimated_travel_time_min": 0.0,
            "overall_risk_score": 0.0,
            "overall_risk_category": "Unknown",
            "risk_adjusted_cost": 0.0,
            "risk_summary": {
                "segment_count": 0,
                "elevated_risk_segments": 0,
                "elevated_risk_percentage": 0.0,
                "missing_risk_segments": 0,
                "counts": {"Low": 0, "Moderate": 0, "High": 0, "Very High": 0},
            },
            "warnings": [],
            "used_speed_fallback": False,
            "has_tunnels": False,
        }

    # Reconstruct exact ordered edge sequence (u, v, key)
    edge_sequence: list[tuple[str, str, int]] = []
    curr = dest_node
    while curr != origin_node:
        prev_u, key = parent_edge[curr]
        edge_sequence.append((prev_u, curr, key))
        curr = prev_u
    edge_sequence.reverse()

    route_coords: list[tuple[float, float]] = []
    total_distance_m = 0.0
    total_time_s = 0.0
    weighted_risk_sum = 0.0
    counts = {"Low": 0, "Moderate": 0, "High": 0, "Very High": 0}
    elevated_segments = 0
    missing_risk_segments = 0
    used_speed_fallback = False
    has_tunnels = False

    for u, v, key in edge_sequence:
        data = G[u][v][key] if G.is_multigraph() else G[u][v]
        length_m = max(float(data.get("length_m", 0.0)), 0.0)
        total_distance_m += length_m

        _, eff_risk, is_missing = compute_edge_routing_cost(data, risk_sensitivity=risk_sensitivity)
        weighted_risk_sum += length_m * eff_risk
        if is_missing:
            missing_risk_segments += 1

        cat = data.get("risk_category") or categorize_risk_score(eff_risk)
        counts[cat] = counts.get(cat, 0) + 1
        if cat in {"High", "Very High"}:
            elevated_segments += 1

        if str(data.get("tunnel") or "").strip().lower() in {"yes", "building_passage", "culvert"}:
            has_tunnels = True

        speed_kmh, fallback_used = parse_maxspeed_kmh(data.get("maxspeed"), data.get("highway"))
        if fallback_used:
            used_speed_fallback = True
        total_time_s += (length_m / 1000.0) / speed_kmh * 3600.0

        geom = data.get("geometry")
        if geom and len(geom) >= 2:
            seg_pts = [(float(pt[0]), float(pt[1])) for pt in geom]
        else:
            seg_pts = [
                (float(G.nodes[u]["lat"]), float(G.nodes[u]["lon"])),
                (float(G.nodes[v]["lat"]), float(G.nodes[v]["lon"])),
            ]

        for pt in seg_pts:
            if not route_coords or route_coords[-1] != pt:
                route_coords.append(pt)

    segment_count = len(edge_sequence)
    overall_risk_score = round(weighted_risk_sum / total_distance_m, 3) if total_distance_m > 0 else 0.0
    overall_risk_category = categorize_risk_score(overall_risk_score)
    elevated_pct = round((elevated_segments / segment_count) * 100.0, 1) if segment_count > 0 else 0.0

    return {
        "found": True,
        "message": None,
        "route_coords": route_coords,
        "total_distance_m": round(total_distance_m, 1),
        "estimated_travel_time_min": round(total_time_s / 60.0, 1),
        "overall_risk_score": overall_risk_score,
        "overall_risk_category": overall_risk_category,
        "risk_adjusted_cost": round(dist_cost[dest_node], 1),
        "risk_summary": {
            "segment_count": segment_count,
            "elevated_risk_segments": elevated_segments,
            "elevated_risk_percentage": elevated_pct,
            "missing_risk_segments": missing_risk_segments,
            "counts": counts,
        },
        "warnings": [],
        "used_speed_fallback": used_speed_fallback,
        "has_tunnels": has_tunnels,
    }


def recommend_route_for_network(
    network_id: str,
    origin_lat: float,
    origin_lon: float,
    dest_lat: float,
    dest_lon: float,
    risk_sensitivity: float = DEFAULT_RISK_SENSITIVITY,
) -> dict[str, Any]:
    """
    Full Phase 3 pipeline:
      1. Load cached MultiDiGraph for network_id
      2. Snap origin & destination to nearest road nodes
      3. Fetch Open-Meteo weather & apply road risk (or mark weather unavailable without assuming Low risk)
      4. Compute risk-adjusted route via Dijkstra
      5. Assemble warnings, weather freshness, and disclaimers
    """
    G, (center_lat, center_lon) = load_cached_multidigraph(network_id)

    origin_snap = snap_to_nearest_node(G, origin_lat, origin_lon)
    dest_snap = snap_to_nearest_node(G, dest_lat, dest_lon)

    if origin_snap["node_id"] == dest_snap["node_id"]:
        raise SameOriginDestinationError(
            "Origin and destination snapped to the same road junction. "
            "Please select a destination farther from your starting point."
        )

    warnings: list[str] = []
    weather_summary: dict[str, Any]

    try:
        weather_summary = get_weather_for_location(center_lat, center_lon)
        G_routable, _, _, _ = apply_risk_to_graph(G, weather_summary)
        if weather_summary.get("is_partial"):
            warnings.append(
                "Weather data from Open-Meteo is partial; missing precipitation fields "
                "use a conservative moderate-uncertainty baseline."
            )
        if weather_summary.get("status") == "cached":
            warnings.append("Weather data was loaded from recent local cache (within 10-minute TTL).")
    except WeatherUnavailableError:
        # Never silently assign Low risk when weather is unavailable
        G_routable = G
        weather_summary = {
            "source": "Open-Meteo",
            "status": "unavailable",
            "observation_time": None,
            "fetched_at": None,
            "current_precipitation_mm": None,
            "recent_6h_precipitation_mm": None,
            "forecast_6h_precipitation_mm": None,
            "forecast_peak_mm_h": None,
            "rainfall_intensity": "Unavailable",
            "is_partial": True,
            "missing_fields": ["current_precipitation_mm", "recent_6h_precipitation_mm", "forecast_6h_precipitation_mm"],
        }
        warnings.append(
            "Live weather data is unavailable. Roads are NOT assumed to be low risk; "
            "a conservative moderate-uncertainty baseline was used for routing."
        )

    route_res = find_risk_aware_route(
        G_routable,
        origin_snap["node_id"],
        dest_snap["node_id"],
        risk_sensitivity=risk_sensitivity,
    )

    if route_res["found"]:
        rs = route_res["risk_summary"]
        if rs["elevated_risk_segments"] > 0:
            warnings.append(
                f"Route traverses {rs['elevated_risk_segments']} of {rs['segment_count']} segments "
                f"({rs['elevated_risk_percentage']}%) with High or Very High estimated rainfall exposure."
            )
        if route_res["has_tunnels"]:
            warnings.append(
                "Route includes tunnel or underpass segments, which may carry higher water-accumulation exposure."
            )
        if route_res["used_speed_fallback"]:
            warnings.append(
                "Estimated travel time uses road-class speed defaults where OpenStreetMap speed limits were unavailable."
            )

    return {
        "network_id": network_id,
        "found": route_res["found"],
        "message": route_res["message"],
        "origin_snap": origin_snap,
        "destination_snap": dest_snap,
        "route_coords": route_res["route_coords"],
        "total_distance_m": route_res["total_distance_m"],
        "estimated_travel_time_min": route_res["estimated_travel_time_min"],
        "overall_risk_score": route_res["overall_risk_score"],
        "overall_risk_category": route_res["overall_risk_category"],
        "risk_adjusted_cost": route_res["risk_adjusted_cost"],
        "risk_sensitivity": risk_sensitivity,
        "risk_summary": route_res["risk_summary"],
        "warnings": warnings,
        "weather": weather_summary,
        "disclaimer": ROUTE_DISCLAIMER,
    }
