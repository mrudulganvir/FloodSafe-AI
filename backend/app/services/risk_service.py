"""
risk_service.py
===============
Explainable, configurable weather-based road risk estimation engine (Phase 2).

IMPORTANT ASSUMPTION & DISCLAIMER:
  Rainfall is NOT the same as flooding. This module estimates potential
  weather-related road exposure using Open-Meteo precipitation metrics and
  defensible road attributes. It does NOT verify whether an individual road is
  flooded or passable.

SCORING MODEL (0.0 to 1.0):
  1. Weather Exposure Score (weather_score, 0.0 to 1.0):
       weather_score = 0.50 * current_score + 0.25 * recent_score + 0.25 * forecast_score
     - Current precipitation (mm/h): piecewise linear up to 25.0 mm/h -> 1.0
     - Recent 6h cumulative precipitation (mm): linear up to 30.0 mm -> 1.0
     - Forecast 6h cumulative precipitation (mm): linear up to 25.0 mm -> 1.0
     - Missing weather component: assigned MISSING_WEATHER_BASELINE (0.35),
       never treated as zero risk.

  2. Road Attribute Exposure Adjustment (road_adjustment):
     - Tunnel ('tunnel' == 'yes'): +0.12 (enclosed underpass drainage exposure)
     - Major corridor ('motorway', 'trunk', 'primary', 'secondary'): +0.05
     - Local/service road ('residential', 'unclassified', 'service', 'living_street'): +0.02
     - Unknown road class (missing 'highway'): +0.04 (uncertainty, not zero)
     - Bridge ('bridge' == 'yes'): 0.0 (neither assumed safe nor flooded)

  3. Combined Score:
     - When weather_score > 0 or weather is partial:
         risk_score = clamp(weather_score + road_adjustment, 0.0, 1.0)
     - When all weather metrics are confirmed 0.0 (dry):
         risk_score = clamp(min(road_adjustment, 0.15), 0.0, 1.0)

  4. Risk Categories:
       Low       : risk_score < 0.25
       Moderate  : 0.25 <= risk_score < 0.50
       High      : 0.50 <= risk_score < 0.75
       Very High : risk_score >= 0.75
"""

from typing import Any, Optional
import networkx as nx

from app.services.weather_service import WeatherUnavailableError


# --------------------------------------------------------------------------
# Configurable thresholds and weights
# --------------------------------------------------------------------------

WEIGHT_CURRENT_PRECIP = 0.50
WEIGHT_RECENT_6H = 0.25
WEIGHT_FORECAST_6H = 0.25

CURRENT_PRECIP_SATURATION_MM_H = 25.0
RECENT_6H_SATURATION_MM = 30.0
FORECAST_6H_SATURATION_MM = 25.0

MISSING_WEATHER_BASELINE = 0.35

TUNNEL_ADJUSTMENT = 0.12
MAJOR_ROAD_ADJUSTMENT = 0.05
LOCAL_ROAD_ADJUSTMENT = 0.02
UNKNOWN_HIGHWAY_ADJUSTMENT = 0.04
DRY_WEATHER_ROAD_CAP = 0.15

MAJOR_HIGHWAY_CLASSES = {"motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link"}
LOCAL_HIGHWAY_CLASSES = {"residential", "unclassified", "service", "living_street", "tertiary", "tertiary_link"}

CATEGORY_THRESHOLDS = (
    (0.75, "Very High"),
    (0.50, "High"),
    (0.25, "Moderate"),
    (0.00, "Low"),
)

RISK_DISCLAIMER = (
    "Estimated weather-related road risk is based on Open-Meteo rainfall data and "
    "OpenStreetMap road attributes. Rainfall alone does not confirm flooding, and "
    "no road is guaranteed safe or passable."
)


def categorize_risk_score(score: float) -> str:
    """Map a numerical risk score in [0.0, 1.0] to a risk category."""
    for threshold, label in CATEGORY_THRESHOLDS:
        if score >= threshold:
            return label
    return "Low"


def _normalize_precip(value: Optional[float], saturation: float) -> tuple[float, bool]:
    """Normalize precipitation to [0.0, 1.0]; return (score, is_missing)."""
    if value is None:
        return MISSING_WEATHER_BASELINE, True
    if value <= 0.0:
        return 0.0, False
    return min(value / saturation, 1.0), False


def compute_weather_risk_component(weather: dict[str, Any]) -> tuple[float, list[str], bool]:
    """
    Compute the weather-driven risk component in [0.0, 1.0] from normalized weather data.
    Returns (weather_score, indicators, any_missing).
    """
    if not weather or weather.get("status") == "unavailable":
        raise WeatherUnavailableError(
            "Weather data is unavailable; road risk cannot be estimated."
        )

    current_mm = weather.get("current_precipitation_mm")
    recent_mm = weather.get("recent_6h_precipitation_mm")
    forecast_mm = weather.get("forecast_6h_precipitation_mm")

    if current_mm is None and recent_mm is None and forecast_mm is None:
        raise WeatherUnavailableError(
            "All precipitation fields are missing; road risk cannot be estimated."
        )

    cur_score, cur_missing = _normalize_precip(current_mm, CURRENT_PRECIP_SATURATION_MM_H)
    rec_score, rec_missing = _normalize_precip(recent_mm, RECENT_6H_SATURATION_MM)
    fc_score, fc_missing = _normalize_precip(forecast_mm, FORECAST_6H_SATURATION_MM)

    weather_score = (
        WEIGHT_CURRENT_PRECIP * cur_score
        + WEIGHT_RECENT_6H * rec_score
        + WEIGHT_FORECAST_6H * fc_score
    )

    indicators: list[str] = []
    any_missing = cur_missing or rec_missing or fc_missing

    if current_mm is not None and current_mm >= 7.5:
        indicators.append("heavy_current_rainfall")
    elif current_mm is not None and current_mm >= 2.5:
        indicators.append("moderate_current_rainfall")
    elif current_mm is not None and current_mm > 0.0:
        indicators.append("light_current_rainfall")

    if recent_mm is not None and recent_mm >= 10.0:
        indicators.append("elevated_recent_rainfall")

    if forecast_mm is not None and forecast_mm >= 7.5:
        indicators.append("forecast_rainfall_expected")

    if any_missing:
        indicators.append("partial_weather_data_uncertainty")

    return round(weather_score, 4), indicators, any_missing


def estimate_edge_risk(
    edge_data: dict[str, Any],
    weather: dict[str, Any],
    weather_component: Optional[tuple[float, list[str], bool]] = None,
) -> dict[str, Any]:
    """
    Estimate weather-related risk for a single road segment.
    Returns dict with risk_score, risk_category, risk_indicators, explanation.
    """
    if weather_component is None:
        weather_score, base_indicators, any_missing = compute_weather_risk_component(weather)
    else:
        weather_score, base_indicators, any_missing = weather_component

    indicators = list(base_indicators)
    road_adjustment = 0.0
    reasons: list[str] = []

    # Weather explanation
    cur_mm = weather.get("current_precipitation_mm")
    rec_mm = weather.get("recent_6h_precipitation_mm")
    fc_mm = weather.get("forecast_6h_precipitation_mm")

    if any_missing:
        reasons.append(
            "Partial weather data (missing fields treated with moderate uncertainty baseline, not zero)"
        )
    elif weather_score == 0.0:
        reasons.append("No current, recent, or forecast rainfall reported")
    else:
        parts = []
        if cur_mm is not None:
            parts.append(f"current {cur_mm} mm/h")
        if rec_mm is not None:
            parts.append(f"past 6h {rec_mm} mm")
        if fc_mm is not None:
            parts.append(f"forecast 6h {fc_mm} mm")
        reasons.append(f"Rainfall exposure ({', '.join(parts)})")

    # Defensible road attribute exposure adjustments
    tunnel_val = str(edge_data.get("tunnel") or "").strip().lower()
    if tunnel_val in {"yes", "building_passage", "culvert"}:
        road_adjustment += TUNNEL_ADJUSTMENT
        indicators.append("tunnel_underpass_exposure")
        reasons.append("tunnel/underpass segment may have higher water-accumulation exposure")

    highway_raw = str(edge_data.get("highway") or "").strip().lower()
    highway_primary = highway_raw.split(",")[0].strip() if highway_raw else ""

    if not highway_primary:
        road_adjustment += UNKNOWN_HIGHWAY_ADJUSTMENT
        indicators.append("unknown_road_class")
        reasons.append("road classification unavailable (uncertainty adjustment applied)")
    elif highway_primary in MAJOR_HIGHWAY_CLASSES:
        road_adjustment += MAJOR_ROAD_ADJUSTMENT
        indicators.append("major_corridor_exposure")
    elif highway_primary in LOCAL_HIGHWAY_CLASSES:
        road_adjustment += LOCAL_ROAD_ADJUSTMENT

    if weather_score == 0.0 and not any_missing:
        raw_score = min(road_adjustment, DRY_WEATHER_ROAD_CAP)
    else:
        raw_score = weather_score + road_adjustment

    risk_score = round(min(max(raw_score, 0.0), 1.0), 3)
    risk_category = categorize_risk_score(risk_score)

    if not indicators:
        indicators.append("minimal_weather_exposure")

    explanation = "; ".join(reasons) + "."

    return {
        "risk_score": risk_score,
        "risk_category": risk_category,
        "risk_indicators": indicators,
        "explanation": explanation,
    }


def apply_risk_to_graph(
    G: nx.MultiDiGraph,
    weather: dict[str, Any],
) -> tuple[nx.MultiDiGraph, dict[str, Any], list[dict[str, Any]], list[str]]:
    """
    Apply weather-based risk estimates to a COPY of a MultiDiGraph.
    Preserves all original edge attributes (length_m, oneway, parallel keys, geometry, etc.).

    Returns:
        (G_with_risk, risk_summary, segment_risks, warnings)
    """
    if G.number_of_edges() == 0:
        raise ValueError("Cannot estimate risk on an empty road network.")

    weather_component = compute_weather_risk_component(weather)
    G_risk = G.copy()

    counts = {"Low": 0, "Moderate": 0, "High": 0, "Very High": 0}
    segment_risks: list[dict[str, Any]] = []
    total_score = 0.0
    max_score = 0.0
    has_tunnels = False

    for u, v, key, data in G_risk.edges(keys=True, data=True):
        assessment = estimate_edge_risk(data, weather, weather_component=weather_component)
        data["risk_score"] = assessment["risk_score"]
        data["risk_category"] = assessment["risk_category"]
        data["risk_indicators"] = assessment["risk_indicators"]
        data["risk_explanation"] = assessment["explanation"]

        cat = assessment["risk_category"]
        counts[cat] = counts.get(cat, 0) + 1
        total_score += assessment["risk_score"]
        if assessment["risk_score"] > max_score:
            max_score = assessment["risk_score"]
        if "tunnel_underpass_exposure" in assessment["risk_indicators"]:
            has_tunnels = True

        segment_risks.append(
            {
                "edge_id": f"{u}-{v}-{key}",
                "from": u,
                "to": v,
                "edge_key": int(key),
                "risk_score": assessment["risk_score"],
                "risk_category": cat,
                "risk_indicators": assessment["risk_indicators"],
                "explanation": assessment["explanation"],
            }
        )

    total_segments = len(segment_risks)
    avg_score = round(total_score / total_segments, 3) if total_segments else 0.0
    max_score = round(max_score, 3)

    risk_summary = {
        "total_segments": total_segments,
        "average_risk_score": avg_score,
        "max_risk_score": max_score,
        "overall_risk_level": categorize_risk_score(avg_score),
        "counts": counts,
    }

    warnings: list[str] = []
    if weather.get("is_partial"):
        missing_str = ", ".join(weather.get("missing_fields", []))
        warnings.append(
            f"Partial weather data from Open-Meteo (missing: {missing_str}). "
            "Conservative uncertainty baseline applied."
        )
    if weather.get("status") == "cached":
        warnings.append(
            "Weather data was loaded from recent local cache (within 10-minute TTL)."
        )
    if counts["High"] > 0 or counts["Very High"] > 0:
        warnings.append(
            "Elevated rainfall exposure detected on some road segments. "
            "Verify local conditions before travelling."
        )
    if has_tunnels:
        warnings.append(
            "Some segments include tunnels or underpasses, which carry higher potential water-accumulation exposure."
        )

    return G_risk, risk_summary, segment_risks, warnings
