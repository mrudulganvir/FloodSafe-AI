"""
test_routing_recommend.py
=========================
Phase 3 unit and API integration tests for risk-aware route recommendation:
  - Directed road traversal & one-way restrictions
  - Parallel edge selection & geometry reconstruction
  - Nearest-node snapping & out-of-network / invalid coordinate handling
  - Risk-adjusted path selection C(e) = L(e) * (1 + alpha * R(e))
  - Physical distance, length-weighted risk aggregation, and travel-time estimation
  - Unreachable destinations & missing risk / unavailable weather handling
  - POST /api/routes/recommend API validation
"""

from pathlib import Path
from unittest.mock import patch
import networkx as nx
import osmnx as ox
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.osm_service import get_cache_path, make_cache_key
from app.services.routing_service import (
    InvalidCoordinateError,
    MISSING_RISK_FALLBACK,
    PointOutsideNetworkError,
    find_risk_aware_route,
    parse_maxspeed_kmh,
    snap_to_nearest_node,
)
from app.services.weather_service import WeatherUnavailableError


client = TestClient(app)


def _build_routing_multidigraph() -> nx.MultiDiGraph:
    """
    Build a directed MultiDiGraph with:
      - Route A (short, high risk): 1 -> 2 -> 4 (500m + 500m = 1000m, risk 0.9)
      - Route B (longer, low risk): 1 -> 3 -> 4 (700m + 700m = 1400m, risk 0.1)
      - Parallel edges on 1 -> 3 (key=0: 900m, key=1: 700m)
      - One-way restriction: no edge back from 4 -> 1
    """
    G = nx.MultiDiGraph()
    G.add_node("1", lat=18.5200, lon=73.8560)
    G.add_node("2", lat=18.5220, lon=73.8560)
    G.add_node("3", lat=18.5200, lon=73.8600)
    G.add_node("4", lat=18.5220, lon=73.8600)
    G.add_node("5", lat=18.5250, lon=73.8650)  # disconnected node

    G.add_edge(
        "1", "2", key=0, length_m=500.0, oneway=True, highway="primary", maxspeed="50",
        risk_score=0.9, risk_category="Very High",
        geometry=[(18.5200, 73.8560), (18.5220, 73.8560)],
    )
    G.add_edge(
        "2", "4", key=0, length_m=500.0, oneway=True, highway="primary", maxspeed="50",
        risk_score=0.9, risk_category="Very High",
        geometry=[(18.5220, 73.8560), (18.5220, 73.8600)],
    )

    # Parallel edges on 1 -> 3: key=0 is 900m, key=1 is 700m
    G.add_edge(
        "1", "3", key=0, length_m=900.0, oneway=True, highway="residential",
        risk_score=0.1, risk_category="Low",
        geometry=[(18.5200, 73.8560), (18.5200, 73.8600)],
    )
    G.add_edge(
        "1", "3", key=1, length_m=700.0, oneway=True, highway="secondary", maxspeed="40",
        risk_score=0.1, risk_category="Low",
        geometry=[(18.5200, 73.8560), (18.5201, 73.8580), (18.5200, 73.8600)],
    )
    G.add_edge(
        "3", "4", key=0, length_m=700.0, oneway=True, highway="secondary", maxspeed="40",
        risk_score=0.1, risk_category="Low",
        geometry=[(18.5200, 73.8600), (18.5220, 73.8600)],
    )

    return G


class TestSnappingAndSpeeds:
    def test_snap_to_nearest_node_selects_closest_junction(self):
        G = _build_routing_multidigraph()
        snap = snap_to_nearest_node(G, 18.5201, 73.8561)
        assert snap["node_id"] == "1"
        assert snap["snap_distance_m"] < 50.0

    def test_snap_outside_network_raises_error(self):
        G = _build_routing_multidigraph()
        with pytest.raises(PointOutsideNetworkError):
            snap_to_nearest_node(G, 19.0760, 72.8777, max_snap_distance_m=500.0)

    def test_invalid_coordinates_raise_error(self):
        G = _build_routing_multidigraph()
        with pytest.raises(InvalidCoordinateError):
            snap_to_nearest_node(G, 95.0, 73.85)
        with pytest.raises(InvalidCoordinateError):
            snap_to_nearest_node(G, float("nan"), 73.85)

    def test_parse_maxspeed_kmh_and_fallbacks(self):
        speed_exact, fb1 = parse_maxspeed_kmh("60 km/h", "primary")
        assert speed_exact == 60.0
        assert fb1 is False

        speed_mph, fb2 = parse_maxspeed_kmh("30 mph", "primary")
        assert speed_mph == pytest.approx(48.3, abs=0.1)
        assert fb2 is False

        speed_fb, fb3 = parse_maxspeed_kmh(None, "residential")
        assert speed_fb == 25.0
        assert fb3 is True


class TestDijkstraRoutingEngine:
    def test_risk_adjusted_path_selection_and_parallel_edge(self):
        G = _build_routing_multidigraph()

        # With alpha = 0 (distance only): picks 1 -> 2 -> 4 (1000m)
        short_res = find_risk_aware_route(G, "1", "4", risk_sensitivity=0.0)
        assert short_res["found"] is True
        assert short_res["total_distance_m"] == pytest.approx(1000.0)
        assert short_res["overall_risk_score"] == pytest.approx(0.9)
        assert short_res["overall_risk_category"] == "Very High"

        # With alpha = 2.0: Route A cost = 1000*(1+2*0.9)=2800, Route B cost = 1400*(1+2*0.1)=1680
        # Must pick Route B using the shorter 700m parallel edge (key=1, 3 geometry points)
        safe_res = find_risk_aware_route(G, "1", "4", risk_sensitivity=2.0)
        assert safe_res["found"] is True
        assert safe_res["total_distance_m"] == pytest.approx(1400.0)
        assert safe_res["risk_adjusted_cost"] == pytest.approx(1680.0)
        assert safe_res["overall_risk_score"] == pytest.approx(0.1)
        assert safe_res["overall_risk_category"] == "Low"
        # Geometry includes intermediate point from parallel edge key=1
        assert (18.5201, 73.8580) in safe_res["route_coords"]
        # 1.4 km at 40 km/h = 2.1 min
        assert safe_res["estimated_travel_time_min"] == pytest.approx(2.1)

    def test_oneway_restriction_and_unreachable_destination(self):
        G = _build_routing_multidigraph()
        # Reverse 4 -> 1 is impossible due to one-way roads
        rev = find_risk_aware_route(G, "4", "1", risk_sensitivity=2.0)
        assert rev["found"] is False
        assert "no drivable route" in rev["message"].lower()

        # Disconnected node 5
        disc = find_risk_aware_route(G, "1", "5", risk_sensitivity=2.0)
        assert disc["found"] is False

    def test_blocked_edge_excluded_and_missing_risk_uses_fallback(self):
        G = _build_routing_multidigraph()
        # Remove risk_score from Route B edges and block Route A
        G["1"]["2"][0]["status"] = "blocked"
        del G["1"]["3"][0]["risk_score"]
        del G["1"]["3"][1]["risk_score"]
        del G["3"]["4"][0]["risk_score"]

        res = find_risk_aware_route(G, "1", "4", risk_sensitivity=2.0)
        assert res["found"] is True
        assert res["total_distance_m"] == pytest.approx(1400.0)
        assert res["overall_risk_score"] == pytest.approx(MISSING_RISK_FALLBACK)
        assert res["risk_summary"]["missing_risk_segments"] == 2


class TestRecommendRouteAPI:
    def _save_sample_graphml(self, tmp_path: Path) -> str:
        G_raw = nx.MultiDiGraph()
        G_raw.add_node(1, y=18.5200, x=73.8560)
        G_raw.add_node(2, y=18.5210, x=73.8570)
        G_raw.add_node(3, y=18.5220, x=73.8580)
        G_raw.add_edge(1, 2, key=0, length=150.0, oneway=True, highway="primary", maxspeed="40")
        G_raw.add_edge(2, 3, key=0, length=150.0, oneway=True, highway="primary", maxspeed="40")

        network_id = make_cache_key(18.5210, 73.8570, 1000, "drive")
        tmp_path.mkdir(parents=True, exist_ok=True)
        ox.save_graphml(G_raw, get_cache_path(network_id, cache_dir=tmp_path))
        return network_id

    def test_recommend_route_endpoint_success(self, tmp_path: Path):
        network_id = self._save_sample_graphml(tmp_path)
        mock_weather = {
            "source": "Open-Meteo",
            "status": "current",
            "observation_time": "2026-12-19T05:00",
            "fetched_at": "2026-12-19T05:05:00+00:00",
            "current_precipitation_mm": 0.0,
            "recent_6h_precipitation_mm": 0.0,
            "forecast_6h_precipitation_mm": 0.0,
            "forecast_peak_mm_h": 0.0,
            "rainfall_intensity": "None",
            "is_partial": False,
            "missing_fields": [],
        }

        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch("app.services.routing_service.get_weather_for_location", return_value=mock_weather),
        ):
            resp = client.post(
                "/api/routes/recommend",
                json={
                    "network_id": network_id,
                    "origin": {"lat": 18.5200, "lon": 73.8560},
                    "destination": {"lat": 18.5220, "lon": 73.8580},
                    "risk_sensitivity": 2.0,
                },
            )
            assert resp.status_code == 200
            body = resp.json()
            assert body["found"] is True
            assert body["total_distance_m"] == pytest.approx(300.0)
            assert body["overall_risk_category"] == "Low"
            assert body["weather"]["status"] == "current"
            assert len(body["route_coords"]) >= 3

    def test_recommend_route_weather_unavailable_warns_and_avoids_low_risk(self, tmp_path: Path):
        network_id = self._save_sample_graphml(tmp_path)

        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch(
                "app.services.routing_service.get_weather_for_location",
                side_effect=WeatherUnavailableError("Open-Meteo down"),
            ),
        ):
            resp = client.post(
                "/api/routes/recommend",
                json={
                    "network_id": network_id,
                    "origin": {"lat": 18.5200, "lon": 73.8560},
                    "destination": {"lat": 18.5220, "lon": 73.8580},
                },
            )
            assert resp.status_code == 200
            body = resp.json()
            assert body["found"] is True
            assert body["weather"]["status"] == "unavailable"
            assert body["overall_risk_category"] != "Low"
            assert any("unavailable" in w.lower() for w in body["warnings"])

    def test_recommend_route_error_cases(self, tmp_path: Path):
        network_id = self._save_sample_graphml(tmp_path)

        with patch("app.services.osm_service.CACHE_DIR", tmp_path):
            # Unknown network -> 404
            r404 = client.post(
                "/api/routes/recommend",
                json={
                    "network_id": "missing_network",
                    "origin": {"lat": 18.52, "lon": 73.85},
                    "destination": {"lat": 18.522, "lon": 73.858},
                },
            )
            assert r404.status_code == 404

            # Same node snap -> 400
            r_same = client.post(
                "/api/routes/recommend",
                json={
                    "network_id": network_id,
                    "origin": {"lat": 18.5200, "lon": 73.8560},
                    "destination": {"lat": 18.5200, "lon": 73.8560},
                },
            )
            assert r_same.status_code == 400

            # Outside network -> 400
            r_out = client.post(
                "/api/routes/recommend",
                json={
                    "network_id": network_id,
                    "origin": {"lat": 19.0760, "lon": 72.8777},
                    "destination": {"lat": 18.5220, "lon": 73.8580},
                },
            )
            assert r_out.status_code == 400
