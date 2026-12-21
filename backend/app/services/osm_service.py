"""
osm_service.py
==============
Real-world OpenStreetMap geocoding, drivable road network retrieval via OSMnx,
local GraphML caching, and conversion into FloodSafe's NetworkX MultiDiGraph format.
"""

import logging
from pathlib import Path
from typing import Any, Optional
import httpx
import networkx as nx
import osmnx as ox
import requests

logger = logging.getLogger("floodsafe.osm")


NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "FloodSafeAI/1.0 (educational-route-planning)"
CACHE_DIR = Path(__file__).resolve().parents[2] / "cache"


class InvalidLocationError(ValueError):
    """Raised when the user supplies an invalid or empty location query/coordinates."""


class LocationNotFoundError(Exception):
    """Raised when geocoding or road network lookup yields no results."""


class OSMNetworkError(Exception):
    """Raised when OpenStreetMap / Overpass / Nominatim cannot be reached."""


def _parse_bool(value: Any) -> bool:
    """Safely parse boolean attributes that may be stored as strings in GraphML."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"true", "1", "yes"}
    return bool(value)


def _format_attr_str(value: Any) -> str:
    """Normalize OSM attributes that may be None, str, or list of str."""
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return ", ".join(str(v) for v in value if v)
    return str(value)


def make_cache_key(lat: float, lon: float, radius_m: int, network_type: str = "drive") -> str:
    """Build a deterministic, filesystem-safe cache key for a road network."""
    lat_part = f"{lat:.4f}".replace("-", "m").replace(".", "_")
    lon_part = f"{lon:.4f}".replace("-", "m").replace(".", "_")
    return f"osm_{lat_part}_{lon_part}_{radius_m}_{network_type}"


def get_cache_path(cache_key: str, cache_dir: Optional[Path] = None) -> Path:
    """Return the GraphML file path for a given cache key."""
    resolved_dir = cache_dir if cache_dir is not None else CACHE_DIR
    return resolved_dir / f"{cache_key}.graphml"


def search_locations(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """
    Search for real-world locations using OpenStreetMap Nominatim geocoding.

    Args:
        query: Free-text place name or address.
        limit: Maximum number of candidate results (1-10).

    Returns:
        List of candidate dicts with place_id, display_name, lat, lon, type, boundingbox.
    """
    cleaned = (query or "").strip()
    if len(cleaned) < 2:
        raise InvalidLocationError("Location query must be at least 2 characters.")

    clamped_limit = max(1, min(int(limit), 10))

    try:
        response = httpx.get(
            NOMINATIM_SEARCH_URL,
            params={
                "q": cleaned,
                "format": "jsonv2",
                "limit": clamped_limit,
                "addressdetails": 1,
            },
            headers={"User-Agent": USER_AGENT},
            timeout=10.0,
        )
    except (httpx.TimeoutException, httpx.RequestError) as exc:
        raise OSMNetworkError(
            "Unable to reach OpenStreetMap location search service. Please check your connection and try again."
        ) from exc

    if response.status_code >= 400:
        raise OSMNetworkError(
            f"OpenStreetMap location search returned HTTP {response.status_code}."
        )

    try:
        payload = response.json()
    except ValueError as exc:
        raise OSMNetworkError("Invalid JSON response from OpenStreetMap location search.") from exc

    if not isinstance(payload, list):
        return []

    candidates: list[dict[str, Any]] = []
    for item in payload:
        try:
            lat_val = float(item["lat"])
            lon_val = float(item["lon"])
        except (KeyError, TypeError, ValueError):
            continue

        raw_bbox = item.get("boundingbox")
        bbox: Optional[list[float]] = None
        if isinstance(raw_bbox, list) and len(raw_bbox) == 4:
            try:
                bbox = [float(x) for x in raw_bbox]
            except (TypeError, ValueError):
                bbox = None

        candidates.append(
            {
                "place_id": str(item.get("place_id", "")),
                "display_name": str(item.get("display_name", cleaned)),
                "lat": lat_val,
                "lon": lon_val,
                "type": str(item.get("type", "")),
                "boundingbox": bbox,
            }
        )

    return candidates


def convert_osmnx_graph(G_raw: nx.MultiDiGraph) -> nx.MultiDiGraph:
    """
    Convert an OSMnx MultiDiGraph into FloodSafe's normalized MultiDiGraph.

    Preserves:
      - One-way road directions (directed edges)
      - Parallel edges (multi-edge keys)
      - Geographic coordinates (lat, lon)
      - Physical road lengths in metres (length_m)
    """
    G = nx.MultiDiGraph()

    for node_id, data in G_raw.nodes(data=True):
        str_id = str(node_id)
        lat = float(data["y"])
        lon = float(data["x"])
        G.add_node(
            str_id,
            label=f"Junction {str_id}",
            lat=lat,
            lon=lon,
            is_shelter=False,
        )

    for u, v, key, data in G_raw.edges(keys=True, data=True):
        u_str = str(u)
        v_str = str(v)
        length_m = round(float(data.get("length", 0.0)), 2)
        oneway = _parse_bool(data.get("oneway", False))
        label = _format_attr_str(data.get("name"))
        highway = _format_attr_str(data.get("highway")) or None
        tunnel = _format_attr_str(data.get("tunnel")) or None
        bridge = _format_attr_str(data.get("bridge")) or None
        maxspeed = _format_attr_str(data.get("maxspeed")) or None

        geom = data.get("geometry")
        if geom is not None and hasattr(geom, "coords"):
            coords = [(round(float(y), 6), round(float(x), 6)) for x, y in geom.coords]
        else:
            u_node = G.nodes[u_str]
            v_node = G.nodes[v_str]
            coords = [
                (round(u_node["lat"], 6), round(u_node["lon"], 6)),
                (round(v_node["lat"], 6), round(v_node["lon"], 6)),
            ]

        G.add_edge(
            u_str,
            v_str,
            key=int(key),
            length_m=length_m,
            oneway=oneway,
            bidirectional=not oneway,
            label=label,
            highway=highway,
            tunnel=tunnel,
            bridge=bridge,
            maxspeed=maxspeed,
            geometry=coords,
            status="normal",
        )

    return G


def serialize_multidigraph(
    G: nx.MultiDiGraph,
    network_id: str,
    name: str,
) -> tuple[dict[str, Any], dict[str, float], dict[str, int]]:
    """
    Serialize a normalized MultiDiGraph into GraphSchema-compatible dict,
    geographic bounds, and network statistics.
    """
    nodes = [
        {
            "id": node_id,
            "label": data.get("label", node_id),
            "lat": data["lat"],
            "lon": data["lon"],
            "is_shelter": bool(data.get("is_shelter", False)),
            "note": "",
        }
        for node_id, data in G.nodes(data=True)
    ]

    edges = []
    oneway_count = 0
    for u, v, key, data in G.edges(keys=True, data=True):
        is_oneway = bool(data.get("oneway", False))
        if is_oneway:
            oneway_count += 1
        edges.append(
            {
                "id": f"{u}-{v}-{key}",
                "from": u,
                "to": v,
                "length_m": data["length_m"],
                "bidirectional": bool(data.get("bidirectional", not is_oneway)),
                "oneway": is_oneway,
                "edge_key": int(key),
                "label": data.get("label", ""),
                "highway": data.get("highway"),
                "tunnel": data.get("tunnel"),
                "bridge": data.get("bridge"),
                "geometry": data.get("geometry"),
            }
        )

    lats = [n["lat"] for n in nodes]
    lons = [n["lon"] for n in nodes]
    bounds = {
        "south": min(lats) if lats else 0.0,
        "north": max(lats) if lats else 0.0,
        "west": min(lons) if lons else 0.0,
        "east": max(lons) if lons else 0.0,
    }

    stats = {
        "node_count": len(nodes),
        "edge_count": len(edges),
        "oneway_edges": oneway_count,
    }

    graph_dict = {
        "graph_id": network_id,
        "name": name,
        "description": f"Drivable OpenStreetMap road network for {name}.",
        "risk_penalty_m": 500.0,
        "notes": "Real-world road network retrieved from OpenStreetMap via OSMnx.",
        "nodes": nodes,
        "edges": edges,
    }

    return graph_dict, bounds, stats


def load_road_network(
    lat: Optional[float] = None,
    lon: Optional[float] = None,
    radius_m: int = 1000,
    display_name: Optional[str] = None,
    query: Optional[str] = None,
    cache_dir: Optional[Path] = None,
) -> dict[str, Any]:
    """
    Retrieve (or load from local cache) a drivable OpenStreetMap road network.

    Either (lat, lon) or query must be provided. Never silently falls back to a
    hardcoded default location.
    """
    resolved_name = (display_name or query or "").strip()

    if lat is None or lon is None:
        if not query or not query.strip():
            raise InvalidLocationError(
                "Either coordinates (lat, lon) or a location query must be provided."
            )
        candidates = search_locations(query, limit=1)
        if not candidates:
            raise LocationNotFoundError(f"No matching location found for '{query.strip()}'.")
        lat = candidates[0]["lat"]
        lon = candidates[0]["lon"]
        if not resolved_name:
            resolved_name = candidates[0]["display_name"]

    if not resolved_name:
        resolved_name = f"{lat:.4f}, {lon:.4f}"

    resolved_cache_dir = cache_dir if cache_dir is not None else CACHE_DIR
    cache_key = make_cache_key(lat, lon, radius_m, network_type="drive")
    cache_path = get_cache_path(cache_key, cache_dir=resolved_cache_dir)

    if cache_path.exists():
        logger.info("Loading cached road network %s from %s", cache_key, cache_path)
        G_raw = ox.load_graphml(cache_path)
        cached = True
    else:
        logger.info("Downloading road network for (%s, %s) radius=%sm", lat, lon, radius_m)
        try:
            G_raw = ox.graph_from_point(
                (lat, lon),
                dist=radius_m,
                network_type="drive",
                simplify=True,
            )
        except (requests.exceptions.RequestException, TimeoutError, OSError) as exc:
            logger.warning("OSM network download failed for %s: %s", resolved_name, exc)
            raise OSMNetworkError(
                "Unable to download road network from OpenStreetMap. Please try again or use a smaller radius."
            ) from exc
        except ValueError as exc:
            raise LocationNotFoundError(
                f"No drivable road network found near '{resolved_name}'."
            ) from exc
        except Exception as exc:
            err_name = type(exc).__name__
            err_msg = str(exc).lower()
            if "InsufficientResponseError" in err_name or "no data" in err_msg:
                raise LocationNotFoundError(
                    f"No drivable road network found near '{resolved_name}'."
                ) from exc
            logger.error("Unexpected OSMnx error for %s: %s", resolved_name, exc)
            raise OSMNetworkError(
                f"Failed to retrieve road network for '{resolved_name}': {exc}"
            ) from exc

        if G_raw.number_of_nodes() == 0 or G_raw.number_of_edges() == 0:
            raise LocationNotFoundError(
                f"No drivable road network found near '{resolved_name}'."
            )

        resolved_cache_dir.mkdir(parents=True, exist_ok=True)
        ox.save_graphml(G_raw, cache_path)
        cached = False

    G_norm = convert_osmnx_graph(G_raw)
    graph_dict, bounds, stats = serialize_multidigraph(
        G_norm, network_id=cache_key, name=resolved_name
    )

    return {
        "network_id": cache_key,
        "name": resolved_name,
        "center": (lat, lon),
        "radius_m": radius_m,
        "cached": cached,
        "bounds": bounds,
        "stats": stats,
        "graph": graph_dict,
    }


def load_cached_multidigraph(
    network_id: str,
    cache_dir: Optional[Path] = None,
) -> tuple[nx.MultiDiGraph, tuple[float, float]]:
    """
    Load a previously cached road network MultiDiGraph by its network_id.
    Returns (normalized_MultiDiGraph, (center_lat, center_lon)).
    """
    cleaned_id = (network_id or "").strip()
    if not cleaned_id or any(ch in cleaned_id for ch in ("/", "\\", "..")):
        raise InvalidLocationError("Invalid network identifier.")

    cache_path = get_cache_path(cleaned_id, cache_dir=cache_dir)
    if not cache_path.exists():
        raise LocationNotFoundError(
            f"Road network '{cleaned_id}' was not found. Please load a location first."
        )

    G_raw = ox.load_graphml(cache_path)
    G_norm = convert_osmnx_graph(G_raw)
    if G_norm.number_of_nodes() == 0 or G_norm.number_of_edges() == 0:
        raise LocationNotFoundError(
            f"Road network '{cleaned_id}' contains no drivable road segments."
        )

    lats = [data["lat"] for _, data in G_norm.nodes(data=True)]
    lons = [data["lon"] for _, data in G_norm.nodes(data=True)]
    center = (
        round(sum(lats) / len(lats), 6),
        round(sum(lons) / len(lons), 6),
    )
    return G_norm, center
