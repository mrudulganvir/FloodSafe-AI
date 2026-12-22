# FloodSafe AI

**Risk-Aware Emergency Route Planning & Flood Pathfinding Simulation**

FloodSafe AI is a web-based application designed to recommend driving routes based on estimated weather-related road risk. It combines real-world OpenStreetMap road networks, Open-Meteo rainfall data, and risk-aware shortest-path routing to help users evaluate potentially lower-exposure routes during rainfall conditions.

The application supports two distinct modes:

- **Real-World Mode:** Searches locations via Nominatim, loads drivable road networks from OpenStreetMap via OSMnx, estimates weather-related road risk using Open-Meteo data, and recommends a route based on physical distance and estimated risk.
- **Bengaluru Demo Mode:** Provides a controlled 12-node academic simulation environment for visualizing simulated flood hazards and comparing classical pathfinding algorithms (BFS, Greedy Best-First Search, and A*).

> **Disclaimer:** FloodSafe AI is an educational and experimental project. Its risk scores are modelled estimates based on area-level weather information and OpenStreetMap road attributes—not verified road-level flood measurements, live traffic, or official road-closure data. Rainfall alone does not establish that a road is flooded, and no route is guaranteed safe or passable. Never rely on this application during an actual emergency.

---

## Features

### 1. Real-World Road Network Mapping
- Search for cities, neighbourhoods, or streets using OpenStreetMap Nominatim geocoding.
- Retrieve drivable road networks (`MultiDiGraph`) using OpenStreetMap and OSMnx.
- Preserve one-way road directions, parallel edges, road geometry, and physical lengths in metres.
- Cache downloaded road networks locally as GraphML files to speed up repeated loads.

### 2. Weather-Based Risk Estimation
- Retrieve current, recent (past 6 hours), and short-term forecast (next 6 hours) rainfall data from Open-Meteo without requiring an API key.
- Estimate per-segment road risk scores (`0.0` to `1.0`) using weather exposure and defensible road attributes (such as tunnels/underpasses and road classifications).
- Classify segments into `Low`, `Moderate`, `High`, and `Very High` risk categories with human-readable explanations.
- Cache weather responses locally with a 10-minute TTL and handle unavailable or partial weather data conservatively without silently assigning `Low` risk.

### 3. Risk-Aware Route Recommendation
- Select starting point (`A`) and destination (`B`) directly on the interactive Leaflet map with geographic nearest-node snapping.
- Compute a recommended route using Dijkstra's shortest-path algorithm on a directed `MultiDiGraph`.
- Adjust route preference using a configurable risk-sensitivity parameter (`Low`, `Balanced`, or `High` risk avoidance).
- Display physical distance, estimated travel time (based on OSM `maxspeed` or documented road-class defaults, without live traffic), overall estimated risk, elevated-risk segment exposure, warnings, and weather data freshness.

### 4. Academic Pathfinding Demonstration (Bengaluru Demo Mode)
- Predefined 12-node Bengaluru corridor scenarios (`sample_1`, `sample_2`, `sample_3`) with simulated blocked and risky road segments.
- Side-by-side comparison of **Breadth-First Search (BFS)**, **Greedy Best-First Search**, and **A* Search** to illustrate how different algorithms behave under hazard constraints.

---

## How It Works

### Real-World Mode

1. **Location Search & Network Loading:** The user searches for a location via Nominatim and loads the surrounding drivable road network using OSMnx.
2. **Weather Retrieval:** The backend queries Open-Meteo for current, past 6h, and next 6h precipitation at the network centre.
3. **Risk Estimation:** Each road segment receives an estimated risk score $R(e) \in [0, 1]$ and category (`Low`, `Moderate`, `High`, `Very High`). Missing weather fields use a conservative `0.35` uncertainty baseline rather than `0.0`.
4. **Route Recommendation:** Dijkstra's algorithm computes the lowest-cost path using:

$$C(e) = L(e) \times (1 + \alpha R(e))$$

Where:
- $C(e)$ = Risk-adjusted routing cost of road segment $e$
- $L(e)$ = Physical length of the segment in metres
- $R(e)$ = Estimated risk score between `0` and `1` (`0.35` fallback if weather is unavailable)
- $\alpha$ = Configurable risk-sensitivity parameter (`0.5` low, `2.0` balanced default, `5.0` high)

### Bengaluru Demo Mode

Uses a predefined offline road graph (`backend/app/data/sample_graph.json`) with simulated hazards to compare BFS, Greedy Best-First Search, and A* on hop count, physical distance, risk penalty, and nodes explored.

---

## Technology Stack

| Component | Technologies |
| :--- | :--- |
| Backend | Python 3.12+, FastAPI, Pydantic, Uvicorn |
| Graph Processing | NetworkX, OSMnx |
| Frontend | React, Vite, JavaScript |
| Map Visualization | Leaflet, React-Leaflet, OpenStreetMap |
| Weather Data | Open-Meteo API |
| Geocoding | OpenStreetMap Nominatim |
| Testing | Pytest, HTTPX |
| Version Control | Git, GitHub |

---

## Project Architecture

```mermaid
flowchart LR
    UI["React + Leaflet Frontend"] -->|"REST JSON (/api)"| API["FastAPI Backend"]
    API --> OSM["osm_service.py (Nominatim + OSMnx)"]
    API --> Weather["weather_service.py (Open-Meteo + TTL Cache)"]
    API --> Risk["risk_service.py (Road Risk Engine)"]
    API --> Routing["routing_service.py (Dijkstra + Snapping)"]
    API --> Demo["route_service.py (BFS / Greedy / A* Demo)"]
    OSM --> Cache[("backend/cache/*.graphml")]
    Weather --> WCache[("backend/cache/weather/*.json")]
    Demo --> Sample[("backend/app/data/sample_graph.json")]
```

```text
FloodSafe-AI/
├── backend/
│   ├── app/
│   │   ├── algorithms/       # BFS, Greedy Best-First, A* (Demo Mode)
│   │   ├── api/              # FastAPI routers (locations, networks, routes, scenarios)
│   │   ├── data/             # Offline Bengaluru sample graph and scenarios
│   │   ├── models/           # Pydantic request/response schemas
│   │   ├── services/         # osm_service, weather_service, risk_service, routing_service, route_service
│   │   └── main.py           # FastAPI application entry point
│   ├── tests/                # Pytest unit and API integration tests
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/       # MapView, LocationSearchPanel, ControlPanel, Legend, ResultsCards
│   │   ├── services/         # Backend REST API client
│   │   └── App.jsx
│   └── package.json
├── README.md
└── .gitignore
```

---

## Getting Started

### Prerequisites
- Python 3.12+
- Node.js 18+ and npm
- Git

### 1. Clone the repository
```bash
git clone https://github.com/mrudulganvir/FloodSafe-AI.git
cd FloodSafe-AI
```

### 2. Set up the backend
Create and activate a virtual environment:
```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```
Install dependencies and start the FastAPI server from the repository root:
```powershell
pip install -r backend\requirements.txt
uvicorn app.main:app --reload --port 8000 --app-dir backend
```
Interactive API documentation is available at `http://127.0.0.1:8000/docs`.

### 3. Set up the frontend
Open a separate terminal:
```bash
cd frontend
npm install
npm run dev
```
Open the local URL displayed by Vite (typically `http://localhost:5173`).

---

## API Endpoints

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Backend health check |
| `GET` | `/api/locations/search?q=...&limit=5` | Search locations via OpenStreetMap Nominatim |
| `POST` | `/api/networks/load` | Retrieve or load cached drivable OSM road network |
| `POST` | `/api/networks/{network_id}/risk` | Assess Open-Meteo weather-based road risk |
| `POST` | `/api/routes/recommend` | Recommend a risk-aware route between coordinates |
| `GET` | `/api/scenarios` | List Bengaluru demo scenarios |
| `GET` | `/api/scenarios/{scenario_id}` | Get Bengaluru demo scenario graph and hazards |
| `POST` | `/api/routes/compare` | Compare BFS, Greedy Best-First, and A* on demo scenarios |

---

## Running Tests

Run the complete backend test suite (external OpenStreetMap and Open-Meteo requests are mocked):
```powershell
.\venv\Scripts\python.exe -m pytest backend\tests -v
```

Build the frontend for production:
```bash
cd frontend
npm run build
```

---

## Limitations

- **No machine learning or flood sensors:** Risk scores are heuristic estimates based on area-level Open-Meteo rainfall data and OpenStreetMap road attributes, not verified floodwater depth or road-level sensor measurements.
- **No live traffic or official road closures:** Travel-time estimates use static OSM `maxspeed` tags or road-class defaults.
- **Incomplete OSM metadata:** Road classifications, speed limits, and tunnel/bridge tags depend on OpenStreetMap coverage.
- **Public API rate limits:** Uncached location searches and road network downloads depend on public Nominatim and Overpass API availability.
- **No verified shelter directory:** The real-world mode does not provide verified emergency shelters or emergency-service coordination.

---

## Future Improvements

- Integration of verified floodwater-level and official road-closure datasets.
- Historical rainfall and drainage-basin exposure analysis.
- Docker-based deployment and environment configuration.
- Additional accessibility and mobile usability enhancements.

---

## Author

**Mrudul Ganvir**  
Third-Year Computer Engineering  
Pune Institute of Computer Technology (PICT)  
GitHub: [mrudulganvir](https://github.com/mrudulganvir)  
Repository: [https://github.com/mrudulganvir/FloodSafe-AI.git](https://github.com/mrudulganvir/FloodSafe-AI.git)
