"""
test_weather_risk.py
====================
Unit and API integration tests for Phase 2:
  - Open-Meteo response parsing & intensity classification
  - Weather API failure handling & TTL caching
  - Road risk scoring, thresholds, and missing-value handling
  - MultiDiGraph risk integration preserving directionality & parallel edges
  - POST /api/networks/{network_id}/risk endpoint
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
from app.services.osm_service import convert_osmnx_graph, get_cache_path, make_cache_key
from app.services.risk_service import (
    MISSING_WEATHER_BASELINE,
    apply_risk_to_graph,
    categorize_risk_score,
    estimate_edge_risk,
)
from app.services.weather_service import (
    WeatherUnavailableError,
    _weather_cache_path,
    get_weather_for_location,
    parse_open_meteo_response,
)


client = TestClient(app)


def _sample_open_meteo_payload(
    current_precip: float = 4.0,
    hourly_values: list[float] | None = None,
) -> dict:
    if hourly_values is None:
        # 6 past/current hours + 6 forecast hours
        hourly_values = [1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 4.0, 2.0, 1.0, 0.5]
    times = [f"2026-12-19T{h:02d}:00" for h in range(len(hourly_values))]
    return {
        "current": {
            "time": "2026-12-19T05:00",
            "precipitation": current_precip,
            "rain": current_precip,
        },
        "hourly": {
            "time": times,
            "precipitation": hourly_values,
            "rain": hourly_values,
        },
    }


def _build_test_multidigraph() -> nx.MultiDiGraph:
    G = nx.MultiDiGraph()
    G.add_node(1, y=18.5204, x=73.8567)
    G.add_node(2, y=18.5214, x=73.8577)
    G.add_node(3, y=18.5224, x=73.8587)

    # One-way tunnel
    G.add_edge(1, 2, key=0, length=200.0, oneway=True, highway="primary", tunnel="yes", name="Underpass")
    # Parallel edges 2 -> 3
    G.add_edge(2, 3, key=0, length=150.0, oneway=True, highway="residential", name="Main St")
    G.add_edge(2, 3, key=1, length=180.0, oneway=True, highway="service", name="Service St")
    return G


class TestWeatherService:
    def test_parse_open_meteo_response_splits_recent_and_forecast(self):
        payload = _sample_open_meteo_payload(current_precip=4.0)
        parsed = parse_open_meteo_response(payload, fetched_at="2026-12-19T05:05:00+00:00")

        assert parsed["source"] == "Open-Meteo"
        assert parsed["status"] == "current"
        assert parsed["observation_time"] == "2026-12-19T05:00"
        assert parsed["current_precipitation_mm"] == pytest.approx(4.0)
        # First 6 hours (00:00..05:00): 1+1.5+2+2.5+3+4 = 14.0
        assert parsed["recent_6h_precipitation_mm"] == pytest.approx(14.0)
        # Next 6 hours (06:00..11:00): 5+6+4+2+1+0.5 = 18.5
        assert parsed["forecast_6h_precipitation_mm"] == pytest.approx(18.5)
        assert parsed["forecast_peak_mm_h"] == pytest.approx(6.0)
        assert parsed["rainfall_intensity"] == "Moderate"
        assert parsed["is_partial"] is False
        assert parsed["missing_fields"] == []

    def test_parse_open_meteo_preserves_missing_fields_as_none(self):
        payload = {
            "current": {"time": "2026-12-19T05:00", "precipitation": None, "rain": None},
            "hourly": {"time": ["2026-12-19T06:00"], "precipitation": [3.0]},
        }
        parsed = parse_open_meteo_response(payload, fetched_at="2026-12-19T05:05:00+00:00")
        assert parsed["current_precipitation_mm"] is None
        assert parsed["recent_6h_precipitation_mm"] is None
        assert parsed["forecast_6h_precipitation_mm"] == pytest.approx(3.0)
        assert parsed["is_partial"] is True
        assert "current_precipitation_mm" in parsed["missing_fields"]

    def test_weather_caching_and_no_stale_fallback(self, tmp_path: Path):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = _sample_open_meteo_payload(current_precip=2.0)

        with patch("app.services.weather_service.httpx.get", return_value=mock_resp) as mock_get:
            w1 = get_weather_for_location(18.5204, 73.8567, cache_dir=tmp_path, ttl_seconds=600)
            assert w1["status"] == "current"
            assert mock_get.call_count == 1

            # Second call within TTL uses cache
            w2 = get_weather_for_location(18.5204, 73.8567, cache_dir=tmp_path, ttl_seconds=600)
            assert w2["status"] == "cached"
            assert mock_get.call_count == 1

        # Expire the cache file manually, then simulate API timeout -> must raise WeatherUnavailableError
        cache_file = _weather_cache_path(18.5204, 73.8567, cache_dir=tmp_path)
        with open(cache_file, "r", encoding="utf-8") as f:
            data = json.load(f)
        data["fetched_at"] = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        with open(cache_file, "w", encoding="utf-8") as f:
            json.dump(data, f)

        with patch(
            "app.services.weather_service.httpx.get",
            side_effect=httpx.ConnectTimeout("Timeout"),
        ):
            with pytest.raises(WeatherUnavailableError):
                get_weather_for_location(18.5204, 73.8567, cache_dir=tmp_path, ttl_seconds=600)

    def test_weather_api_http_error_raises_unavailable(self, tmp_path: Path):
        mock_resp = MagicMock()
        mock_resp.status_code = 502

        with patch("app.services.weather_service.httpx.get", return_value=mock_resp):
            with pytest.raises(WeatherUnavailableError):
                get_weather_for_location(18.5204, 73.8567, cache_dir=tmp_path)


class TestRiskEstimationEngine:
    def test_risk_category_thresholds(self):
        assert categorize_risk_score(0.0) == "Low"
        assert categorize_risk_score(0.249) == "Low"
        assert categorize_risk_score(0.25) == "Moderate"
        assert categorize_risk_score(0.499) == "Moderate"
        assert categorize_risk_score(0.50) == "High"
        assert categorize_risk_score(0.749) == "High"
        assert categorize_risk_score(0.75) == "Very High"
        assert categorize_risk_score(1.0) == "Very High"

    def test_dry_weather_yields_low_risk(self):
        dry_weather = {
            "status": "current",
            "current_precipitation_mm": 0.0,
            "recent_6h_precipitation_mm": 0.0,
            "forecast_6h_precipitation_mm": 0.0,
        }
        res = estimate_edge_risk({"highway": "residential"}, dry_weather)
        assert res["risk_score"] < 0.25
        assert res["risk_category"] == "Low"

    def test_heavy_rain_and_tunnel_yields_high_or_very_high_risk(self):
        heavy_weather = {
            "status": "current",
            "current_precipitation_mm": 22.0,
            "recent_6h_precipitation_mm": 24.0,
            "forecast_6h_precipitation_mm": 20.0,
        }
        res = estimate_edge_risk({"highway": "primary", "tunnel": "yes"}, heavy_weather)
        assert res["risk_score"] >= 0.75
        assert res["risk_category"] == "Very High"
        assert "tunnel_underpass_exposure" in res["risk_indicators"]

    def test_missing_weather_values_not_treated_as_zero(self):
        partial_weather = {
            "status": "current",
            "current_precipitation_mm": None,
            "recent_6h_precipitation_mm": None,
            "forecast_6h_precipitation_mm": 0.0,
        }
        res = estimate_edge_risk({"highway": "residential"}, partial_weather)
        # Missing current & recent each contribute 0.35 * weight -> > 0.25 (not zero / not Low)
        assert res["risk_score"] >= MISSING_WEATHER_BASELINE * 0.5
        assert res["risk_category"] != "Low"
        assert "partial_weather_data_uncertainty" in res["risk_indicators"]

    def test_apply_risk_to_multidigraph_preserves_attributes_and_parallel_edges(self):
        G = convert_osmnx_graph(_build_test_multidigraph())
        weather = {
            "status": "current",
            "current_precipitation_mm": 8.0,
            "recent_6h_precipitation_mm": 12.0,
            "forecast_6h_precipitation_mm": 10.0,
            "is_partial": False,
            "missing_fields": [],
        }

        G_risk, summary, segments, warnings = apply_risk_to_graph(G, weather)

        assert G_risk.is_multigraph()
        assert G_risk.has_edge("1", "2")
        assert not G_risk.has_edge("2", "1")  # one-way preserved
        assert G_risk.has_edge("2", "3", key=0)
        assert G_risk.has_edge("2", "3", key=1)  # parallel edge preserved
        assert G_risk["1"]["2"][0]["length_m"] == pytest.approx(200.0)
        assert "risk_score" in G_risk["1"]["2"][0]
        assert "risk_category" in G_risk["1"]["2"][0]
        assert summary["total_segments"] == 3
        assert len(segments) == 3
        assert any("tunnel" in w.lower() for w in warnings)


class TestNetworkRiskAPI:
    def test_assess_network_risk_endpoint_success(self, tmp_path: Path):
        G_raw = _build_test_multidigraph()
        network_id = make_cache_key(18.5204, 73.8567, 1000, "drive")
        cache_path = get_cache_path(network_id, cache_dir=tmp_path)
        tmp_path.mkdir(parents=True, exist_ok=True)
        ox.save_graphml(G_raw, cache_path)

        mock_weather = {
            "source": "Open-Meteo",
            "status": "current",
            "observation_time": "2026-12-19T05:00",
            "fetched_at": "2026-12-19T05:05:00+00:00",
            "current_precipitation_mm": 5.0,
            "recent_6h_precipitation_mm": 10.0,
            "forecast_6h_precipitation_mm": 8.0,
            "forecast_peak_mm_h": 5.0,
            "rainfall_intensity": "Moderate",
            "is_partial": False,
            "missing_fields": [],
        }

        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch("app.api.locations.get_weather_for_location", return_value=mock_weather),
        ):
            resp = client.post(f"/api/networks/{network_id}/risk")
            assert resp.status_code == 200
            body = resp.json()
            assert body["network_id"] == network_id
            assert body["weather"]["status"] == "current"
            assert body["risk_summary"]["total_segments"] == 3
            assert len(body["segments"]) == 3
            assert "not" in body["disclaimer"].lower()

    def test_assess_network_risk_unknown_network_returns_404(self, tmp_path: Path):
        with patch("app.services.osm_service.CACHE_DIR", tmp_path):
            resp = client.post("/api/networks/nonexistent_network_id/risk")
            assert resp.status_code == 404

    def test_assess_network_risk_weather_unavailable_returns_503(self, tmp_path: Path):
        G_raw = _build_test_multidigraph()
        network_id = make_cache_key(18.5204, 73.8567, 1000, "drive")
        cache_path = get_cache_path(network_id, cache_dir=tmp_path)
        tmp_path.mkdir(parents=True, exist_ok=True)
        ox.save_graphml(G_raw, cache_path)

        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch(
                "app.api.locations.get_weather_for_location",
                side_effect=WeatherUnavailableError("Open-Meteo down"),
            ),
        ):
            resp = client.post(f"/api/networks/{network_id}/risk")
            assert resp.status_code == 503
            assert "open-meteo" in resp.json()["detail"].lower()
