"""
test_osm.py
===========
Unit and API integration tests for Phase 1 real-world OpenStreetMap road networks:
  - Geocoding location search (mocked Nominatim)
  - Graph conversion (coordinates, lengths in metres, one-way directionality, parallel edges)
  - Local GraphML caching
  - Graceful handling of invalid locations, empty results, and network errors
"""

from pathlib import Path
from unittest.mock import MagicMock, patch
import httpx
import networkx as nx
import pytest
from fastapi.testclient import TestClient
from shapely.geometry import LineString

from app.main import app
from app.algorithms.astar import astar_search
from app.algorithms.bfs import bfs_search
from app.services.osm_service import (
    InvalidLocationError,
    LocationNotFoundError,
    OSMNetworkError,
    convert_osmnx_graph,
    load_road_network,
    search_locations,
)


client = TestClient(app)


def _build_sample_osmnx_multidigraph() -> nx.MultiDiGraph:
    """
    Create a realistic small OSMnx-style MultiDiGraph with:
      - One-way edge: 101 -> 102 (no reverse edge)
      - Parallel edges: 102 -> 103 (key=0: 150m, key=1: 210m)
      - Two-way road: 103 <-> 104
      - Shapely LineString geometry on one edge
    """
    G = nx.MultiDiGraph()
    G.add_node(101, y=18.5204, x=73.8567)
    G.add_node(102, y=18.5214, x=73.8577)
    G.add_node(103, y=18.5224, x=73.8587)
    G.add_node(104, y=18.5234, x=73.8597)

    # One-way street 101 -> 102
    G.add_edge(
        101,
        102,
        key=0,
        length=140.5,
        oneway=True,
        name="FC Road",
        highway="primary",
        geometry=LineString([(73.8567, 18.5204), (73.8572, 18.5209), (73.8577, 18.5214)]),
    )

    # Parallel edges 102 -> 103
    G.add_edge(102, 103, key=0, length=150.0, oneway=True, name="Main Lane", highway="residential")
    G.add_edge(102, 103, key=1, length=210.0, oneway=True, name="Service Lane", highway="service")

    # Two-way road 103 <-> 104
    G.add_edge(103, 104, key=0, length=180.0, oneway=False, name="JM Road", highway="secondary")
    G.add_edge(104, 103, key=0, length=180.0, oneway=False, name="JM Road", highway="secondary")

    return G


class TestGraphConversionAndDirectionality:
    def test_convert_preserves_coordinates_and_lengths(self):
        G_raw = _build_sample_osmnx_multidigraph()
        G = convert_osmnx_graph(G_raw)

        assert isinstance(G, nx.MultiDiGraph)
        assert set(G.nodes()) == {"101", "102", "103", "104"}
        assert G.nodes["101"]["lat"] == pytest.approx(18.5204)
        assert G.nodes["101"]["lon"] == pytest.approx(73.8567)

        edge_data = G["101"]["102"][0]
        assert edge_data["length_m"] == pytest.approx(140.5)
        assert edge_data["label"] == "FC Road"
        assert edge_data["oneway"] is True
        assert edge_data["bidirectional"] is False
        assert len(edge_data["geometry"]) == 3
        assert edge_data["geometry"][0] == (18.5204, 73.8567)

    def test_convert_preserves_oneway_and_parallel_edges(self):
        G_raw = _build_sample_osmnx_multidigraph()
        G = convert_osmnx_graph(G_raw)

        # One-way: 101 -> 102 exists, 102 -> 101 does NOT exist
        assert G.has_edge("101", "102")
        assert not G.has_edge("102", "101")

        # Parallel edges: both key=0 and key=1 exist on 102 -> 103
        assert G.has_edge("102", "103", key=0)
        assert G.has_edge("102", "103", key=1)
        assert G["102"]["103"][0]["length_m"] == pytest.approx(150.0)
        assert G["102"]["103"][1]["length_m"] == pytest.approx(210.0)

        # Two-way: 103 <-> 104
        assert G.has_edge("103", "104")
        assert G.has_edge("104", "103")

    def test_existing_algorithms_respect_oneway_on_multidigraph(self):
        G = convert_osmnx_graph(_build_sample_osmnx_multidigraph())

        # Forward path 101 -> 104 is valid
        forward = astar_search(G, "101", "104")
        assert forward.found is True
        assert forward.path_node_ids == ["101", "102", "103", "104"]
        # Should pick the shorter 150m parallel edge for 102 -> 103
        assert forward.total_distance_m == pytest.approx(140.5 + 150.0 + 180.0)

        # Reverse path 104 -> 101 is blocked by one-way streets
        reverse_astar = astar_search(G, "104", "101")
        reverse_bfs = bfs_search(G, "104", "101")
        assert reverse_astar.found is False
        assert reverse_bfs.found is False


class TestCachingAndOSMService:
    def test_load_road_network_caches_graphml(self, tmp_path: Path):
        G_raw = _build_sample_osmnx_multidigraph()

        with patch("app.services.osm_service.ox.graph_from_point", return_value=G_raw) as mock_gfp:
            # First call: downloads and caches
            res1 = load_road_network(
                lat=18.5204,
                lon=73.8567,
                radius_m=1000,
                display_name="Pune, India",
                cache_dir=tmp_path,
            )
            assert res1["cached"] is False
            assert mock_gfp.call_count == 1
            assert res1["stats"]["node_count"] == 4
            assert res1["stats"]["edge_count"] == 5

            # Second call: loads from local GraphML cache without hitting OSMnx download
            res2 = load_road_network(
                lat=18.5204,
                lon=73.8567,
                radius_m=1000,
                display_name="Pune, India",
                cache_dir=tmp_path,
            )
            assert res2["cached"] is True
            assert mock_gfp.call_count == 1
            assert res2["stats"]["node_count"] == 4
            assert res2["stats"]["edge_count"] == 5
            assert res2["name"] == "Pune, India"

    def test_invalid_query_raises_error(self):
        with pytest.raises(InvalidLocationError):
            search_locations("a")
        with pytest.raises(InvalidLocationError):
            load_road_network(query="   ")

    def test_empty_geocoding_results_never_fall_back_to_bengaluru(self, tmp_path: Path):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = []

        with patch("app.services.osm_service.httpx.get", return_value=mock_resp):
            results = search_locations("AtlantisLostCityXYZ")
            assert results == []

            with pytest.raises(LocationNotFoundError):
                load_road_network(query="AtlantisLostCityXYZ", cache_dir=tmp_path)

    def test_network_error_raises_osm_network_error(self):
        with patch(
            "app.services.osm_service.httpx.get",
            side_effect=httpx.ConnectTimeout("Timed out"),
        ):
            with pytest.raises(OSMNetworkError):
                search_locations("Pune")


class TestLocationsAndNetworksAPI:
    def test_search_locations_endpoint_success(self):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = [
            {
                "place_id": "12345",
                "display_name": "Pune, Maharashtra, India",
                "lat": "18.5214",
                "lon": "73.8544",
                "type": "city",
                "boundingbox": ["18.4", "18.6", "73.7", "73.9"],
            }
        ]

        with patch("app.services.osm_service.httpx.get", return_value=mock_resp):
            resp = client.get("/api/locations/search?q=Pune")
            assert resp.status_code == 200
            body = resp.json()
            assert body["query"] == "Pune"
            assert len(body["results"]) == 1
            assert body["results"][0]["display_name"] == "Pune, Maharashtra, India"
            assert body["results"][0]["lat"] == pytest.approx(18.5214)

    def test_search_locations_short_query_returns_400(self):
        resp = client.get("/api/locations/search?q=x")
        assert resp.status_code == 400

    def test_search_locations_network_failure_returns_503(self):
        with patch(
            "app.services.osm_service.httpx.get",
            side_effect=httpx.ConnectError("Network unreachable"),
        ):
            resp = client.get("/api/locations/search?q=Mumbai")
            assert resp.status_code == 503

    def test_load_network_missing_inputs_returns_400(self):
        resp = client.post("/api/networks/load", json={"radius_m": 1000})
        assert resp.status_code == 400

    def test_load_network_endpoint_success(self, tmp_path: Path):
        G_raw = _build_sample_osmnx_multidigraph()

        with (
            patch("app.services.osm_service.CACHE_DIR", tmp_path),
            patch("app.services.osm_service.ox.graph_from_point", return_value=G_raw),
        ):
            resp = client.post(
                "/api/networks/load",
                json={
                    "lat": 18.5204,
                    "lon": 73.8567,
                    "display_name": "Pune, India",
                    "radius_m": 1000,
                },
            )
            assert resp.status_code == 200
            body = resp.json()
            assert body["name"] == "Pune, India"
            assert body["stats"]["node_count"] == 4
            assert body["stats"]["edge_count"] == 5
            assert body["stats"]["oneway_edges"] == 3
            assert len(body["graph"]["nodes"]) == 4
            assert len(body["graph"]["edges"]) == 5
