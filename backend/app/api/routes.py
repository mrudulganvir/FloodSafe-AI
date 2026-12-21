"""
routes.py
=========
FastAPI API router for algorithm execution and route comparison under simulated flood conditions.
"""

from fastapi import APIRouter, HTTPException
from app.models.schemas import (
    RouteCompareRequest,
    RouteCompareResponse,
    RouteRecommendRequest,
    RouteRecommendResponse,
)
from app.services.osm_service import InvalidLocationError, LocationNotFoundError
from app.services.route_service import compare_routes
from app.services.routing_service import (
    InvalidCoordinateError,
    PointOutsideNetworkError,
    SameOriginDestinationError,
    recommend_route_for_network,
)

router = APIRouter(prefix="/routes", tags=["Routes"])


@router.post("/compare", response_model=RouteCompareResponse)
def compare_routing_algorithms(request: RouteCompareRequest) -> RouteCompareResponse:
    """
    Execute selected pathfinding algorithms (BFS, Greedy Best-First, A*) on the
    specified scenario and hazard state, returning comparative performance metrics.
    """
    try:
        response = compare_routes(
            scenario_id=request.scenario_id,
            start_node=request.start_node,
            destination_node=request.destination_node,
            hazards=request.hazards,
            algorithms=request.algorithms,
        )
        return response
    except ValueError as e:
        err_msg = str(e)
        if "not found" in err_msg.lower():
            raise HTTPException(status_code=404, detail=err_msg)
        else:
            raise HTTPException(status_code=400, detail=err_msg)


@router.post("/recommend", response_model=RouteRecommendResponse)
def recommend_safe_route(request: RouteRecommendRequest) -> RouteRecommendResponse:
    """
    Recommend a risk-aware driving route between two coordinates on a loaded
    real-world road network, incorporating Open-Meteo weather exposure estimates.
    """
    try:
        result = recommend_route_for_network(
            network_id=request.network_id,
            origin_lat=request.origin.lat,
            origin_lon=request.origin.lon,
            dest_lat=request.destination.lat,
            dest_lon=request.destination.lon,
            risk_sensitivity=request.risk_sensitivity,
        )
        return RouteRecommendResponse(**result)
    except LocationNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (
        InvalidLocationError,
        InvalidCoordinateError,
        PointOutsideNetworkError,
        SameOriginDestinationError,
        ValueError,
    ) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
