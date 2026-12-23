# FloodSafe AI

**Flood-Aware Route Recommendation & Weather-Risk Pathfinding System**

FloodSafe AI is a full-stack web application that recommends driving routes using real-world OpenStreetMap road networks, Open-Meteo rainfall data, and a configurable risk-aware routing engine. It helps users evaluate potentially lower-exposure routes during rainfall conditions and hand off selected journeys to Google Maps for turn-by-turn navigation.

The application provides two modes:

- **Real-World Mode:** Searches locations via OpenStreetMap Nominatim, loads drivable road networks with OSMnx, estimates per-segment road risk from Open-Meteo precipitation data and road attributes, supports browser GPS origin detection, recommends a risk-adjusted route, and generates a Google Maps Directions link.
- **Bengaluru Demo Mode:** An academic simulation environment using an offline 12-node Bengaluru corridor graph with predefined hazard scenarios to compare **BFS**, **Greedy Best-First Search**, and **A\*** side by side.

> **Disclaimer:** FloodSafe AI is an educational and experimental project. Its risk scores are heuristic estimates based on area-level Open-Meteo rainfall data and OpenStreetMap road attributes—not verified road-level floodwater measurements, live traffic, or official road-closure data. Rainfall alone does not establish that a road is flooded, and no route is guaranteed safe or passable.

---

## Key Features

- **Real-World Road Network Loading (OSMnx):** Search cities, neighbourhoods, or streets via Nominatim and retrieve drivable `MultiDiGraph` networks (`500 m` to `2,000 m` radius) preserving one-way restrictions, parallel edges, road geometry, and physical lengths. Downloaded networks are cached locally as GraphML files; first-time downloads for an area may take longer while OSM data is fetched and cached.
- **Weather-Based Road Risk Estimation (Open-Meteo):** Fetches current, past 6-hour, and next 6-hour precipitation without an API key, caches responses with a 10-minute TTL, and scores each road segment (`0.0`–`1.0`) into `Low`, `Moderate`, `High`, or `Very High` risk categories. Unavailable or partial weather data is handled conservatively and is never silently treated as `Low` risk.
- **Risk-Aware Route Recommendation:** Computes a lowest-cost route on the directed `MultiDiGraph` using Dijkstra's algorithm with configurable risk sensitivity (`Low`, `Balanced`, or `High`), returning physical distance, estimated travel time (based on OSM `maxspeed` or road-class defaults, without live traffic), overall estimated risk, elevated-segment exposure, warnings, and weather freshness.
- **Current Location Support:** Optional **Use My Location** button using the browser Geolocation API (`navigator.geolocation`) to detect GPS coordinates, display a distinct user-location marker on the Leaflet map, snap to the nearest road node, and handle denied permissions, timeouts, GPS errors, or out-of-network coordinates with manual map-click selection retained as a fallback.
- **Google Maps Navigation Integration:** After a valid route is generated, a **Navigate in Google Maps** button opens a properly encoded Google Maps Directions URL (`driving` mode) in a new tab using the active origin (detected GPS or manual pin) and destination. Google Maps calculates its own navigation route, which may differ from FloodSafe's risk-aware recommendation.
- **Academic Algorithm Comparison (Bengaluru Demo Mode):** Visualizes simulated flooded/risky corridors across three scenarios (`sample_1`, `sample_2`, `sample_3`) and compares BFS, Greedy Best-First Search, and A\* on cost, distance, hop count, and risk penalty.

---

## Screenshots

> *Add screenshots from your local or deployed instance to `docs/screenshots/` and update the links below.*

- **Real-World Route Planning & Risk Overlay:** `![Real-World Route View](docs/screenshots/real-world-routing.png)` *(Placeholder)*
- **Current Location & Google Maps Handoff:** `![Current Location and Google Maps Handoff](docs/screenshots/gps-and-gmaps.png)` *(Placeholder)*
- **Bengaluru Demo Mode Comparison:** `![Bengaluru Demo Mode](docs/screenshots/bengaluru-demo.png)` *(Placeholder)*

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite 5, Leaflet, React-Leaflet, OpenStreetMap tiles |
| **Backend** | Python 3.12, FastAPI, Pydantic, Uvicorn |
| **Geospatial & Graph** | NetworkX, OSMnx (with GeoPandas / Shapely / Pyogrio) |
| **External APIs** | Open-Meteo (rainfall), OpenStreetMap Nominatim & Overpass (via OSMnx), Google Maps Directions URLs |
| **Containerization & Hosting** | Docker (multi-stage), Docker Compose, Nginx, Render (planned Backend), Vercel (planned Frontend) |
| **Testing** | Pytest, HTTPX |

---

## System Architecture

```mermaid
flowchart LR
    User["User Browser (React + Leaflet)"]
    GMaps["Google Maps Directions URL (New Tab)"]

    subgraph Frontend["Frontend (Vite / Nginx / Vercel target)"]
        UI["UI & Geolocation (navigator.geolocation)"]
        APIClient["REST Client (VITE_API_URL or /api)"]
    end

    subgraph Backend["FastAPI Backend (Uvicorn / Render Docker target)"]
        Routers["API Routers (/api/locations, /api/networks, /api/routes, /api/scenarios)"]
        OSM["osm_service.py (Nominatim + OSMnx)"]
        Weather["weather_service.py (Open-Meteo + 10m TTL Cache)"]
        Risk["risk_service.py (Weather + Road Attribute Scoring)"]
        Routing["routing_service.py (Dijkstra + Node Snapping)"]
        Demo["route_service.py (Demo Mode: BFS / Greedy / A*)"]
    end

    Cache[("Local / Docker Volume Cache\nGraphML + Weather JSON")]
    Sample[("backend/app/data/sample_graph.json")]

    User --> UI
    UI -->|"Navigate in Google Maps"| GMaps
    UI --> APIClient
    APIClient -->|"REST JSON"| Routers
    Routers --> OSM
    Routers --> Weather
    Routers --> Risk
    Routers --> Routing
    Routers --> Demo
    OSM --> Cache
    Weather --> Cache
    Demo --> Sample
```

---

## How It Works

### 1. Weather-Based Risk Estimation (`risk_service.py`)
1. **Weather Exposure (`weather_score`, `0.0`–`1.0`):** Combines Open-Meteo precipitation metrics:
   $$\text{weather\_score} = 0.50 \times S_{\text{current}} + 0.25 \times S_{\text{recent 6h}} + 0.25 \times S_{\text{forecast 6h}}$$
   Current precipitation saturates at `25.0 mm/h`, past 6h at `30.0 mm`, and next 6h at `25.0 mm`. Missing precipitation fields receive a conservative `0.35` uncertainty baseline rather than `0.0`.
2. **Road Attribute Adjustment (`road_adjustment`):** Adds exposure based on OpenStreetMap tags (`+0.12` for tunnels/underpasses, `+0.05` for major corridors, `+0.02` for local/service roads, `+0.04` for unknown highway classes, `0.0` for bridges).
3. **Combined Segment Risk:** Scores are clamped to `[0.0, 1.0]` (capped at `0.15` when all weather fields are confirmed `0.0`) and mapped to `Low` (`< 0.25`), `Moderate` (`0.25–0.49`), `High` (`0.50–0.74`), or `Very High` (`>= 0.75`).

### 2. Risk-Aware Route Recommendation (`routing_service.py`)
1. **Geographic Snapping:** Origin and destination coordinates are snapped to the nearest drivable road junction within `500 m` using Haversine distance.
2. **Risk-Adjusted Edge Cost:** Dijkstra's algorithm minimizes:
   $$C(e) = L(e) \times (1 + \alpha R(e))$$
   where $L(e)$ is segment length in metres, $R(e)$ is estimated segment risk (`0.35` fallback if unassessed or weather is unavailable), and $\alpha$ is the risk-sensitivity parameter (`0.5` Low, `2.0` Balanced default, `5.0` High).

---

## Local Setup and Installation

### Prerequisites
- Python 3.12+
- Node.js 20+ and npm

### 1. Clone the repository
```bash
git clone https://github.com/mrudulganvir/FloodSafe-AI.git
cd FloodSafe-AI
```

### 2. Backend Setup
Create and activate a virtual environment inside `backend/` (or at the repo root):
```powershell
python -m venv backend\venv
.\backend\venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
```
Start the FastAPI server from the repository root:
```powershell
uvicorn app.main:app --reload --port 8000 --app-dir backend
```
Interactive API docs are available at `http://127.0.0.1:8000/docs`.

### 3. Frontend Setup
In a separate terminal:
```bash
cd frontend
npm install
npm run dev
```
Open the URL printed by Vite (default `http://localhost:5173`). Vite proxies `/api` requests to `http://localhost:8000` in development.

### Environment Variables

| Variable | Component | Purpose | Default |
| :--- | :--- | :--- | :--- |
| `VITE_API_URL` | Frontend | Base URL of the hosted backend when deployed (e.g. `https://your-backend.onrender.com`). | Unset (`'/api'` via Vite proxy or Nginx) |
| `CORS_ORIGINS` | Backend | Comma-separated allowed frontend origins for hosted deployments (e.g. `https://your-app.vercel.app`). | `http://localhost:5173,http://127.0.0.1:5173` |
| `CORS_ORIGIN_REGEX` | Backend | Optional regex for dynamic origins (e.g. Vercel preview URLs). | Unset |
| `PORT` | Backend (Docker) | Port Uvicorn binds to on `0.0.0.0` (injected automatically by Render). | `8000` |

---

## Running with Docker Compose

### Prerequisites
- Docker Engine / Docker Desktop
- Docker Compose v2 (`docker compose`)

### Start & Inspect
Build and start both services (`frontend` waits for `backend` health check `/api/health`):
```bash
docker compose up --build
```
Run in the background:
```bash
docker compose up -d --build
```
Inspect container status and logs:
```bash
docker compose ps
docker compose logs -f
```
Stop containers (persisted GraphML and weather caches in the `backend_cache` volume are retained):
```bash
docker compose down
```

### Application URLs (Docker)
- **Frontend UI:** `http://localhost`
- **Backend API Docs:** `http://localhost:8000/docs`
- **Backend Health Check:** `http://localhost:8000/api/health`

---

## API Documentation

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Root status message and docs pointer |
| `GET` | `/api/health` | Service health check (`{"status": "ok", "version": "1.0.0"}`) |
| `GET` | `/api/locations/search?q=...&limit=5` | Search locations via OpenStreetMap Nominatim |
| `POST` | `/api/networks/load` | Load or return cached drivable OSMnx road network (`MultiDiGraph`) |
| `POST` | `/api/networks/{network_id}/risk?refresh=false` | Fetch Open-Meteo rainfall data and score road segments |
| `POST` | `/api/routes/recommend` | Snap origin/destination and compute risk-aware route |
| `GET` | `/api/scenarios` | List Bengaluru demo scenarios |
| `GET` | `/api/scenarios/{scenario_id}` | Retrieve Bengaluru demo graph and simulated hazards |
| `POST` | `/api/routes/compare` | Compare BFS, Greedy Best-First, and A\* on a demo scenario |

---

## Testing

Run the full backend test suite (external Nominatim, Overpass/OSMnx, and Open-Meteo calls are mocked; **113 tests passing**):
```powershell
.\backend\venv\Scripts\python.exe -m pytest backend\tests -v
```

Build the frontend production bundle:
```bash
cd frontend
npm run build
```

---

## Project Structure

```text
FloodSafe-AI/
├── backend/
│   ├── app/
│   │   ├── algorithms/       # BFS, Greedy Best-First, A* (Bengaluru Demo Mode)
│   │   ├── api/              # FastAPI routers (locations, networks, routes, scenarios)
│   │   ├── data/             # Offline Bengaluru sample graph and hazard scenarios
│   │   ├── models/           # Pydantic request/response schemas
│   │   ├── services/         # osm_service, weather_service, risk_service, routing_service, route_service
│   │   └── main.py           # FastAPI entry point, CORS, and health endpoint
│   ├── tests/                # 113 Pytest unit and API integration tests
│   ├── Dockerfile            # Multi-stage Python 3.12 + OSMnx/GeoPandas runtime
│   ├── pytest.ini
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/       # MapView, LocationSearchPanel, ControlPanel, Legend, ResultsCards
│   │   ├── services/api.js   # Backend REST client (VITE_API_URL configurable)
│   │   ├── App.jsx           # Application shell, Geolocation, and mode state
│   │   └── index.css         # Responsive 60/40 layout and design tokens
│   ├── Dockerfile            # Multi-stage Node 20 build + Nginx runtime
│   ├── nginx.conf            # SPA routing and /api/ reverse proxy
│   ├── package.json
│   └── vite.config.js
├── docker-compose.yml        # Multi-container orchestration with health check & cache volume
└── README.md
```

---

## Limitations and Future Improvements

### Current Limitations
- **Estimated risk only:** Risk scores are heuristic estimates derived from area-level Open-Meteo rainfall and OpenStreetMap road attributes; FloodSafe AI does not have verified live road-level floodwater depth or official road-closure feeds.
- **No live traffic:** Travel-time estimates rely on static OSM `maxspeed` tags or road-class defaults.
- **External API & OSM coverage limits:** Uncached location searches and first-time network downloads depend on public Nominatim and Overpass API availability and OSM tag completeness.
- **Google Maps handoff divergence:** Clicking **Navigate in Google Maps** opens Google Maps Directions, which computes its own route and may differ from FloodSafe's risk-aware recommendation.
- **No emergency infrastructure features:** The application does not provide verified shelter discovery, SMS alerts, or emergency-service dispatch.

### Future Improvements
- Integration of verified flood-sensor networks and official municipal road-closure feeds.
- Elevation and drainage-basin terrain modeling alongside rainfall exposure.
- Automated CI/CD test and container build pipelines.
