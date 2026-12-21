"""
weather_service.py
==================
Open-Meteo weather integration for FloodSafe AI (Phase 2).

Retrieves current, recent (past 6 hours), and short-term forecast (next 6 hours)
precipitation data for a given latitude/longitude without requiring an API key.
Caches responses locally with a strict TTL and never silently serves expired
responses as current.
"""

from datetime import datetime, timezone
import json
import logging
from pathlib import Path
from typing import Any, Optional
import httpx

logger = logging.getLogger("floodsafe.weather")


OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
WEATHER_CACHE_DIR = Path(__file__).resolve().parents[2] / "cache" / "weather"
WEATHER_CACHE_TTL_SECONDS = 600  # 10 minutes


class WeatherUnavailableError(Exception):
    """Raised when Open-Meteo is unreachable, times out, or returns unusable data."""


def classify_rainfall_intensity(
    current_mm_h: Optional[float],
    forecast_peak_mm_h: Optional[float],
) -> str:
    """
    Classify rainfall intensity from current and near-term peak precipitation (mm/h).
    Returns 'Unavailable' if neither value is present.
    """
    values = [v for v in (current_mm_h, forecast_peak_mm_h) if v is not None]
    if not values:
        return "Unavailable"

    peak = max(values)
    if peak <= 0.0:
        return "None"
    if peak < 2.5:
        return "Light"
    if peak < 7.5:
        return "Moderate"
    if peak < 20.0:
        return "Heavy"
    return "Very Heavy"


def _to_float_or_none(value: Any) -> Optional[float]:
    """Convert numeric value to float, preserving None instead of coercing to 0."""
    if value is None:
        return None
    try:
        num = float(value)
        return round(num, 2)
    except (TypeError, ValueError):
        return None


def _weather_cache_path(lat: float, lon: float, cache_dir: Optional[Path] = None) -> Path:
    resolved_dir = cache_dir if cache_dir is not None else WEATHER_CACHE_DIR
    lat_part = f"{lat:.4f}".replace("-", "m").replace(".", "_")
    lon_part = f"{lon:.4f}".replace("-", "m").replace(".", "_")
    return resolved_dir / f"weather_{lat_part}_{lon_part}.json"


def parse_open_meteo_response(payload: dict[str, Any], fetched_at: str) -> dict[str, Any]:
    """
    Parse Open-Meteo /v1/forecast JSON into a normalized weather summary dict.
    Distinguishes current observations, recent 6h totals, and forecast 6h totals.
    Preserves missing values as None rather than treating them as zero.
    """
    if not isinstance(payload, dict):
        raise WeatherUnavailableError("Invalid weather response format from Open-Meteo.")

    current_block = payload.get("current") or {}
    hourly_block = payload.get("hourly") or {}

    observation_time = current_block.get("time")
    current_precip = _to_float_or_none(current_block.get("precipitation"))
    if current_precip is None:
        current_precip = _to_float_or_none(current_block.get("rain"))

    times = hourly_block.get("time") or []
    hourly_precip = hourly_block.get("precipitation") or hourly_block.get("rain") or []

    recent_values: list[float] = []
    forecast_values: list[float] = []

    if isinstance(times, list) and isinstance(hourly_precip, list) and len(times) > 0:
        limit = min(len(times), len(hourly_precip))
        for idx in range(limit):
            val = _to_float_or_none(hourly_precip[idx])
            if val is None:
                continue
            t_str = str(times[idx])
            if observation_time:
                if t_str <= str(observation_time):
                    recent_values.append(val)
                else:
                    forecast_values.append(val)
            else:
                # Without current.time, split past_hours / forecast_hours evenly
                if idx < limit // 2:
                    recent_values.append(val)
                else:
                    forecast_values.append(val)

    recent_6h_precip: Optional[float] = round(sum(recent_values), 2) if recent_values else None
    forecast_6h_precip: Optional[float] = round(sum(forecast_values), 2) if forecast_values else None
    forecast_peak: Optional[float] = round(max(forecast_values), 2) if forecast_values else None

    missing_fields: list[str] = []
    if current_precip is None:
        missing_fields.append("current_precipitation_mm")
    if recent_6h_precip is None:
        missing_fields.append("recent_6h_precipitation_mm")
    if forecast_6h_precip is None:
        missing_fields.append("forecast_6h_precipitation_mm")

    if len(missing_fields) == 3:
        raise WeatherUnavailableError(
            "Open-Meteo returned no usable precipitation observations or forecasts."
        )

    intensity = classify_rainfall_intensity(current_precip, forecast_peak)

    return {
        "source": "Open-Meteo",
        "status": "current",
        "observation_time": str(observation_time) if observation_time else None,
        "fetched_at": fetched_at,
        "current_precipitation_mm": current_precip,
        "recent_6h_precipitation_mm": recent_6h_precip,
        "forecast_6h_precipitation_mm": forecast_6h_precip,
        "forecast_peak_mm_h": forecast_peak,
        "rainfall_intensity": intensity,
        "is_partial": len(missing_fields) > 0,
        "missing_fields": missing_fields,
    }


def get_weather_for_location(
    lat: float,
    lon: float,
    cache_dir: Optional[Path] = None,
    ttl_seconds: int = WEATHER_CACHE_TTL_SECONDS,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """
    Fetch weather data for (lat, lon) from local TTL cache or Open-Meteo API.
    Never returns expired cache data as current.
    """
    resolved_cache_dir = cache_dir if cache_dir is not None else WEATHER_CACHE_DIR
    cache_path = _weather_cache_path(lat, lon, cache_dir=resolved_cache_dir)

    if not force_refresh and cache_path.exists():
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                cached_entry = json.load(f)
            fetched_at_str = cached_entry.get("fetched_at")
            if fetched_at_str:
                fetched_dt = datetime.fromisoformat(fetched_at_str)
                age_seconds = (datetime.now(timezone.utc) - fetched_dt).total_seconds()
                if 0 <= age_seconds <= ttl_seconds:
                    cached_entry["status"] = "cached"
                    return cached_entry
        except (OSError, ValueError, TypeError):
            # Corrupt cache file is ignored; fetch fresh data
            pass

    try:
        response = httpx.get(
            OPEN_METEO_URL,
            params={
                "latitude": round(lat, 4),
                "longitude": round(lon, 4),
                "current": "precipitation,rain",
                "hourly": "precipitation,rain",
                "past_hours": 6,
                "forecast_hours": 6,
                "timezone": "auto",
            },
            timeout=10.0,
        )
    except (httpx.TimeoutException, httpx.RequestError) as exc:
        raise WeatherUnavailableError(
            "Weather service (Open-Meteo) is currently unreachable or timed out. "
            "Road risk assessment could not be updated."
        ) from exc

    if response.status_code >= 400:
        raise WeatherUnavailableError(
            f"Weather service (Open-Meteo) returned HTTP {response.status_code}. "
            "Road risk assessment could not be updated."
        )

    try:
        payload = response.json()
    except ValueError as exc:
        raise WeatherUnavailableError(
            "Weather service (Open-Meteo) returned invalid JSON. "
            "Road risk assessment could not be updated."
        ) from exc

    fetched_at = datetime.now(timezone.utc).isoformat()
    weather_summary = parse_open_meteo_response(payload, fetched_at=fetched_at)

    resolved_cache_dir.mkdir(parents=True, exist_ok=True)
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(weather_summary, f, indent=2)

    return weather_summary
