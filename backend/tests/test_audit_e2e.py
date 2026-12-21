"""
test_audit_e2e.py
=================
Targeted End-to-End Correctness Audit tests for Phase 3:
  1. Risk propagation from /api/networks/{id}/risk -> /api/routes/recommend
  2. Risk sensitivity changing route selection on a deterministic graph
  3. Missing weather, expired cache, partial weather, and route-without-prior-risk-call
"""

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from unittest.mock import MagicMock, patch
import httpx
import networkx as nx
import osmnx as ox
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.osm_service import get_cache_path, make_cache_key
from app.services.risk_service import MISSING_WEATHER_BASELINE
from app.services.weather_service import _weather_cache_path


client = TestClient(app)


def _create_deterministic_audit_network(tmp_path: Path) -> str:
    """
    Create a deterministic directed MultiDiGraph where:
      - Short route (1 -> 2 -> 4): 200m + 200m = 400m, primary + tunnel="yes"
        Under moderate/heavy rain, tunnel gets +0.12 + 0.05 = +0.17 higher risk than residential!
      - Long route  (1 -> 3 -> 4): 260m + 260m = 520m, residential (no tunnel)
    """
    G_raw = nx.MultiDiGraph()
    G_raw.add_node(1, y=18.5200, x=73.8560)
    G_raw.add_node(2, y=18.5210, x=73.8560)
    G_raw.add_node(3, y=18.5200, x=73.8585)
    G_raw.add_node(4, y=18.5210, x=73.8585)

    # Short, higher-exposure tunnel corridor (400m total)
    G_raw.add_edge(1, 2, key=0, length=200.0, oneway=True, highway="primary", tunnel="yes", maxspeed="50")
    G_raw.add_edge(2, 4, key=0, length=200.0, oneway=True, highway="primary", tunnel="yes", maxspeed="50")

    # Longer, lower-exposure residential corridor (440m total)
    G_raw.add_edge(1, 3, key=0, length=220.0, oneway=True, highway="residential", maxspeed="30")
    G_raw.add_edge(3, 4, key=0, length=220.0, oneway=True, highway="residential", maxspeed="30")

    network_id = make_cache_key(18.5205, 73.8572, 1000, "drive")
    tmp_path.mkdir(parents=True, exist_ok=True)
    ox.save_graphml(G_raw, get_cache_path(network_id, cache_dir=tmp_path))
    return network_id


def _mock_open_meteo_rain(current_mm: float = 12.0, hourly_mm: float = 10.0) -> MagicMock:
    hourly_vals = [hourly_mm] * 12
    times = [f"2026-12-19T{h:02d}:00" for h in range(12)]
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "current": {"time": "2026-12-19T05:00", "precipitation": current_mm, "rain": current_mm},
        "hourly": {"time": times, "precipitation": hourly_vals, "rain": hourly_vals},
    }
    return resp


class TestEndToEndRiskPropagationAndSensitivity:
    def test_risk_assessment_propagates_to_route_recommendation(self, tmp_path: Path):
        network_id = _create_deterministic_audit_network(tmp_path)
        weather_cache = tmp_path / "weather"
        mock_resp = _mock_open_meteo_rain(current_mm=15.0, hourly_mm=12.0)

        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch("app.services.weather_service.WEATHER_CACHE_DIR", weather_cache),
            patch("app.services.weather_service.httpx.get", return_value=mock_resp) as mock_get,
        ):
            # Step 1: Assess weather risk
            risk_resp = client.post(f"/api/networks/{network_id}/risk")
            assert risk_resp.status_code == 200
            risk_body = risk_resp.json()
            assert mock_get.call_count == 1

            # Map assessed segment scores by edge_id
            assessed_by_id = {seg["edge_id"]: seg["risk_score"] for seg in risk_body["segments"]}
            assert assessed_by_id["1-2-0"] > assessed_by_id["1-3-0"]

            # Step 2: Recommend route with low sensitivity (alpha=0.1) -> prefers shorter 400m tunnel route
            low_sens_resp = client.post(
                "/api/routes/recommend",
                json={
                    "network_id": network_id,
                    "origin": {"lat": 18.5200, "lon": 73.8560},
                    "destination": {"lat": 18.5210, "lon": 73.8585},
                    "risk_sensitivity": 0.1,
                },
            )
            assert low_sens_resp.status_code == 200
            low_body = low_sens_resp.json()
            assert low_body["found"] is True
            assert low_body["total_distance_m"] == pytest.approx(400.0)
            assert low_body["risk_summary"]["missing_risk_segments"] == 0
            assert low_body["overall_risk_score"] == pytest.approx(assessed_by_id["1-2-0"], abs=0.002)
            assert low_body["risk_adjusted_cost"] > low_body["total_distance_m"]
            assert low_body["weather"]["status"] == "cached"
            assert mock_get.call_count == 1  # used weather cache

            # Step 3: Recommend route with high sensitivity (alpha=8.0) -> switches to longer 440m residential route
            high_sens_resp = client.post(
                "/api/routes/recommend",
                json={
                    "network_id": network_id,
                    "origin": {"lat": 18.5200, "lon": 73.8560},
                    "destination": {"lat": 18.5210, "lon": 73.8585},
                    "risk_sensitivity": 8.0,
                },
            )
            assert high_sens_resp.status_code == 200
            high_body = high_sens_resp.json()
            assert high_body["found"] is True
            assert high_body["total_distance_m"] == pytest.approx(440.0)
            assert high_body["risk_summary"]["missing_risk_segments"] == 0
            assert high_body["overall_risk_score"] == pytest.approx(assessed_by_id["1-3-0"], abs=0.002)
            assert high_body["overall_risk_score"] < low_body["overall_risk_score"]

    def test_route_without_prior_risk_call_and_unavailable_weather(self, tmp_path: Path):
        network_id = _create_deterministic_audit_network(tmp_path)
        weather_cache = tmp_path / "weather"

        # Request route directly without calling /risk first, while weather API is down
        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch("app.services.weather_service.WEATHER_CACHE_DIR", weather_cache),
            patch("app.services.weather_service.httpx.get", side_effect=httpx.ConnectTimeout("Timeout")),
        ):
            resp = client.post(
                "/api/routes/recommend",
                json={
                    "network_id": network_id,
                    "origin": {"lat": 18.5200, "lon": 73.8560},
                    "destination": {"lat": 18.5210, "lon": 73.8585},
                    "risk_sensitivity": 2.0,
                },
            )
            assert resp.status_code == 200
            body = resp.json()
            assert body["found"] is True
            assert body["weather"]["status"] == "unavailable"
            assert body["overall_risk_score"] == pytest.approx(MISSING_WEATHER_BASELINE)
            assert body["overall_risk_category"] == "Moderate"
            assert body["risk_summary"]["missing_risk_segments"] == 2
            assert any("not assumed to be low risk" in w.lower() for w in body["warnings"])

    def test_expired_weather_cache_with_partial_or_failed_api(self, tmp_path: Path):
        network_id = _create_deterministic_audit_network(tmp_path)
        weather_cache = tmp_path / "weather"
        mock_resp = _mock_open_meteo_rain(current_mm=5.0, hourly_mm=5.0)

        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch("app.services.weather_service.WEATHER_CACHE_DIR", weather_cache),
            patch("app.services.weather_service.httpx.get", return_value=mock_resp),
        ):
            assert client.post(f"/api/networks/{network_id}/risk").status_code == 200

        # Expire the weather cache file
        cache_file = _weather_cache_path(18.5205, 73.8572, cache_dir=weather_cache)
        with open(cache_file, "r", encoding="utf-8") as f:
            cached = json.load(f)
        cached["fetched_at"] = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
        with open(cache_file, "w", encoding="utf-8") as f:
            json.dump(cached, f)

        # Now API fails -> /risk must return 503 (never serve expired cache as current)
        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch("app.services.weather_service.WEATHER_CACHE_DIR", weather_cache),
            patch("app.services.weather_service.httpx.get", side_effect=httpx.ConnectError("Offline")),
        ):
            resp = client.post(f"/api/networks/{network_id}/risk")
            assert resp.status_code == 503
