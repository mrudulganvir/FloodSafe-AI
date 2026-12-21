"""
locations.py
============
FastAPI API routers for OpenStreetMap location search and real-world road network loading.
"""

from fastapi import APIRouter, HTTPException, Query
from app.models.schemas import (
    LocationSearchResponse,
    NetworkRiskResponse,
    RoadNetworkRequest,
    RoadNetworkResponse,
)
from app.services.osm_service import (
    InvalidLocationError,
    LocationNotFoundError,
    OSMNetworkError,
    load_cached_multidigraph,
    load_road_network,
    search_locations,
)
from app.services.risk_service import RISK_DISCLAIMER, apply_risk_to_graph
from app.services.weather_service import (
    WeatherUnavailableError,
    get_weather_for_location,
)

locations_router = APIRouter(prefix="/locations", tags=["Locations"])
networks_router = APIRouter(prefix="/networks", tags=["Road Networks"])


@locations_router.get("/search", response_model=LocationSearchResponse)
def search_osm_locations(
    q: str = Query(..., description="Location name or address to search."),
    limit: int = Query(5, ge=1, le=10, description="Maximum number of results to return."),
) -> LocationSearchResponse:
    """
    Search for real-world locations using OpenStreetMap Nominatim geocoding.
    """
    try:
        results = search_locations(query=q, limit=limit)
        return LocationSearchResponse(query=q.strip(), results=results)
    except InvalidLocationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSMNetworkError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@networks_router.post("/{network_id}/risk", response_model=NetworkRiskResponse)
def assess_network_weather_risk(
    network_id: str,
    refresh: bool = Query(False, description="Force refresh weather data from Open-Meteo."),
) -> NetworkRiskResponse:
    """
    Fetch Open-Meteo weather data for a loaded road network and estimate
    potential weather-related risk per road segment.
    """
    try:
        G, (center_lat, center_lon) = load_cached_multidigraph(network_id)
        weather = get_weather_for_location(
            lat=center_lat,
            lon=center_lon,
            force_refresh=refresh,
        )
        _, risk_summary, segments, warnings = apply_risk_to_graph(G, weather)
        return NetworkRiskResponse(
            network_id=network_id,
            weather=weather,
            risk_summary=risk_summary,
            segments=segments,
            warnings=warnings,
            disclaimer=RISK_DISCLAIMER,
        )
    except (InvalidLocationError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LocationNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except WeatherUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@networks_router.post("/load", response_model=RoadNetworkResponse)
def load_osm_road_network(request: RoadNetworkRequest) -> RoadNetworkResponse:
    """
    Retrieve (or load from local cache) a drivable road network for a selected location.
    Preserves one-way road directions, parallel edges, coordinates, and lengths in metres.
    """
    try:
        data = load_road_network(
            lat=request.lat,
            lon=request.lon,
            radius_m=request.radius_m,
            display_name=request.display_name,
            query=request.query,
        )
        return RoadNetworkResponse(**data)
    except InvalidLocationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LocationNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except OSMNetworkError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@networks_router.post("/{network_id}/risk", response_model=NetworkRiskResponse)
def assess_network_weather_risk(
    network_id: str,
    refresh: bool = Query(False, description="Force refresh weather data from Open-Meteo."),
) -> NetworkRiskResponse:
    """
    Fetch Open-Meteo weather data for a loaded road network and estimate
    potential weather-related risk per road segment.
    """
    try:
        G, (center_lat, center_lon) = load_cached_multidigraph(network_id)
        weather = get_weather_for_location(
            lat=center_lat,
            lon=center_lon,
            force_refresh=refresh,
        )
        _, risk_summary, segments, warnings = apply_risk_to_graph(G, weather)
        return NetworkRiskResponse(
            network_id=network_id,
            weather=weather,
            risk_summary=risk_summary,
            segments=segments,
            warnings=warnings,
            disclaimer=RISK_DISCLAIMER,
        )
    except (InvalidLocationError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LocationNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except WeatherUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
