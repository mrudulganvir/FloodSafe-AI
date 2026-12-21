"""
schemas.py
==========
Pydantic data models for API request and response serialization and validation.
"""

from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


# --------------------------------------------------------------------------
# Hazard Models
# --------------------------------------------------------------------------

class HazardInput(BaseModel):
    """
    Representation of simulated flood hazards.
    Contains pairs of node IDs indicating road segments that are blocked or risky.
    Example:
        blocked: [["N5", "N8"]]
        risky: [["N3", "N5"], ["N5", "N6"]]
    """
    blocked: list[list[str]] = Field(
        default_factory=list,
        description="List of [node_a, node_b] pairs that are impassable.",
    )
    risky: list[list[str]] = Field(
        default_factory=list,
        description="List of [node_a, node_b] pairs that carry a risk penalty.",
    )


# --------------------------------------------------------------------------
# Graph & Scenario Models
# --------------------------------------------------------------------------

class NodeSchema(BaseModel):
    """Intersections or points of interest on the road network."""
    id: str
    label: str
    lat: float
    lon: float
    is_shelter: bool = False
    note: Optional[str] = ""


class EdgeSchema(BaseModel):
    """Road segments connecting nodes."""
    model_config = ConfigDict(populate_by_name=True)

    id: Optional[str] = None
    from_node: str = Field(..., alias="from")
    to_node: str = Field(..., alias="to")
    length_m: float
    bidirectional: bool = True
    oneway: bool = False
    edge_key: int = 0
    label: Optional[str] = ""
    highway: Optional[str] = None
    tunnel: Optional[str] = None
    bridge: Optional[str] = None
    geometry: Optional[list[tuple[float, float]]] = None


class GraphSchema(BaseModel):
    """Full road network graph definition."""
    graph_id: str
    name: str
    description: str
    risk_penalty_m: float = 500.0
    notes: Optional[str] = ""
    nodes: list[NodeSchema]
    edges: list[EdgeSchema]


class ScenarioSummarySchema(BaseModel):
    """Summary of a scenario for listing."""
    id: str
    name: str
    description: str
    default_start: str
    default_destination: str
    teaching_note: Optional[str] = ""


class ScenarioDetailSchema(BaseModel):
    """Detailed scenario representation including its hazard overlay and graph data."""
    id: str
    name: str
    description: str
    default_start: str
    default_destination: str
    hazards: HazardInput
    teaching_note: Optional[str] = ""
    graph: GraphSchema


# --------------------------------------------------------------------------
# Route Comparison Models
# --------------------------------------------------------------------------

class RouteCompareRequest(BaseModel):
    """
    Request payload for comparing route-planning algorithms under simulated flood conditions.
    """
    scenario_id: str = Field(
        ...,
        description="Identifier of the scenario to load (e.g., 'sample_1', 'sample_2', 'sample_3').",
    )
    start_node: str = Field(
        ...,
        description="Source node ID from which evacuation begins.",
    )
    destination_node: str = Field(
        ...,
        description="Target node ID (typically an evacuation shelter).",
    )
    hazards: Optional[HazardInput] = Field(
        default=None,
        description="Optional additional simulated hazards to overlay on top of the scenario.",
    )
    algorithms: list[str] = Field(
        default_factory=lambda: ["bfs", "greedy", "astar"],
        description="List of algorithms to execute (supports 'bfs', 'greedy', 'astar').",
    )


class RouteResultSchema(BaseModel):
    """Outcome and execution metrics of an individual search algorithm."""
    algorithm: str
    found: bool
    path_node_ids: list[str] = Field(default_factory=list)
    path_coords: list[tuple[float, float]] = Field(default_factory=list)
    total_distance_m: float = 0.0
    total_risk_penalty: float = 0.0
    total_cost: float = 0.0
    nodes_explored: int = 0
    time_ms: float = 0.0
    explanation: str = ""


class RouteCompareResponse(BaseModel):
    """Response containing comparisons across all requested algorithms."""
    scenario_id: str
    start_node: str
    destination_node: str
    results: list[RouteResultSchema]
    hazard_summary: dict[str, int] = Field(
        default_factory=dict,
        description="Count of normal, risky, and blocked edges in the active graph.",
    )


# --------------------------------------------------------------------------
# Real-World Location Search & Road Network Models (Phase 1)
# --------------------------------------------------------------------------

class LocationCandidateSchema(BaseModel):
    """A geocoded location candidate returned by OpenStreetMap Nominatim."""
    place_id: str
    display_name: str
    lat: float
    lon: float
    type: str = ""
    boundingbox: Optional[list[float]] = None


class LocationSearchResponse(BaseModel):
    """Response for location search queries."""
    query: str
    results: list[LocationCandidateSchema] = Field(default_factory=list)


class RoadNetworkRequest(BaseModel):
    """Request payload for loading a real-world drivable road network."""
    query: Optional[str] = Field(
        default=None,
        description="Optional place name to geocode when lat/lon are not supplied.",
    )
    lat: Optional[float] = Field(
        default=None,
        ge=-90.0,
        le=90.0,
        description="Latitude of the network center.",
    )
    lon: Optional[float] = Field(
        default=None,
        ge=-180.0,
        le=180.0,
        description="Longitude of the network center.",
    )
    display_name: Optional[str] = Field(
        default=None,
        description="Human-readable label for the selected location.",
    )
    radius_m: int = Field(
        default=1000,
        ge=300,
        le=2500,
        description="Search radius in metres around the center point (300 to 2500).",
    )


class RoadNetworkResponse(BaseModel):
    """Response containing a converted real-world drivable road network."""
    network_id: str
    name: str
    center: tuple[float, float]
    radius_m: int
    cached: bool
    bounds: dict[str, float]
    stats: dict[str, int]
    graph: GraphSchema


# --------------------------------------------------------------------------
# Weather & Road Risk Estimation Models (Phase 2)
# --------------------------------------------------------------------------

class WeatherSummarySchema(BaseModel):
    """Weather observation and short-term forecast summary from Open-Meteo."""
    source: str = "Open-Meteo"
    status: str = Field(..., description="'current', 'cached', or 'unavailable'")
    observation_time: Optional[str] = None
    fetched_at: Optional[str] = None
    current_precipitation_mm: Optional[float] = None
    recent_6h_precipitation_mm: Optional[float] = None
    forecast_6h_precipitation_mm: Optional[float] = None
    forecast_peak_mm_h: Optional[float] = None
    rainfall_intensity: str = "Unavailable"
    is_partial: bool = False
    missing_fields: list[str] = Field(default_factory=list)


class EdgeRiskSchema(BaseModel):
    """Estimated weather-related risk assessment for a single road segment."""
    model_config = ConfigDict(populate_by_name=True)

    edge_id: str
    from_node: str = Field(..., alias="from")
    to_node: str = Field(..., alias="to")
    edge_key: int = 0
    risk_score: float = Field(..., ge=0.0, le=1.0)
    risk_category: str
    risk_indicators: list[str] = Field(default_factory=list)
    explanation: str


class RiskSummarySchema(BaseModel):
    """Aggregated risk statistics across all road segments in a network."""
    total_segments: int
    average_risk_score: float
    max_risk_score: float
    overall_risk_level: str
    counts: dict[str, int] = Field(default_factory=dict)


class NetworkRiskResponse(BaseModel):
    """Response for weather-based road risk estimation on a loaded road network."""
    network_id: str
    weather: WeatherSummarySchema
    risk_summary: RiskSummarySchema
    segments: list[EdgeRiskSchema] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    disclaimer: str


# --------------------------------------------------------------------------
# Risk-Aware Route Recommendation Models (Phase 3)
# --------------------------------------------------------------------------

class CoordinatePointSchema(BaseModel):
    """Geographic coordinate pair."""
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)


class SnappedPointSchema(BaseModel):
    """Origin or destination snapped to the nearest road-network junction."""
    node_id: str
    requested_lat: float
    requested_lon: float
    snapped_lat: float
    snapped_lon: float
    snap_distance_m: float


class RouteRecommendRequest(BaseModel):
    """Request payload for risk-aware route recommendation on a loaded road network."""
    network_id: str = Field(..., description="Identifier of the loaded road network.")
    origin: CoordinatePointSchema
    destination: CoordinatePointSchema
    risk_sensitivity: float = Field(
        default=2.0,
        ge=0.0,
        le=10.0,
        description="Risk sensitivity parameter alpha (0 = distance only, higher = stronger risk avoidance).",
    )


class RouteRiskSummarySchema(BaseModel):
    """Aggregated risk exposure summary along the recommended route."""
    segment_count: int = 0
    elevated_risk_segments: int = 0
    elevated_risk_percentage: float = 0.0
    missing_risk_segments: int = 0
    counts: dict[str, int] = Field(default_factory=dict)


class RouteRecommendResponse(BaseModel):
    """User-facing risk-aware route recommendation response (no internal algorithm details)."""
    network_id: str
    found: bool
    message: Optional[str] = None
    origin_snap: SnappedPointSchema
    destination_snap: SnappedPointSchema
    route_coords: list[tuple[float, float]] = Field(default_factory=list)
    total_distance_m: float = 0.0
    estimated_travel_time_min: float = 0.0
    overall_risk_score: float = 0.0
    overall_risk_category: str = "Unknown"
    risk_adjusted_cost: float = 0.0
    risk_sensitivity: float = 2.0
    risk_summary: RouteRiskSummarySchema
    warnings: list[str] = Field(default_factory=list)
    weather: Optional[WeatherSummarySchema] = None
    disclaimer: str
