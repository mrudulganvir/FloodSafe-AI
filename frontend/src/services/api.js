/**
 * API service for FloodSafe AI backend communication
 */

const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const API_BASE = rawApiUrl
  ? (rawApiUrl.endsWith('/api') ? rawApiUrl : `${rawApiUrl}/api`)
  : '/api';

async function parseErrorDetail(response) {
  let errorDetail = `Status ${response.status}`;
  try {
    const errJson = await response.json();
    if (errJson && errJson.detail) {
      errorDetail = errJson.detail;
    }
  } catch (_) {}
  return errorDetail;
}

export async function getScenarios() {
  const response = await fetch(`${API_BASE}/scenarios`);
  if (!response.ok) {
    throw new Error(`Failed to fetch scenarios (Status ${response.status})`);
  }
  return response.json();
}

export async function getScenarioDetails(scenarioId) {
  const response = await fetch(`${API_BASE}/scenarios/${encodeURIComponent(scenarioId)}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch scenario details for ${scenarioId} (Status ${response.status})`);
  }
  return response.json();
}

export async function compareRoutes(payload) {
  const response = await fetch(`${API_BASE}/routes/compare`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }

  return response.json();
}

export async function searchLocations(query, limit = 5) {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  const response = await fetch(`${API_BASE}/locations/search?${params.toString()}`);
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return response.json();
}

export async function loadRoadNetwork(payload) {
  const response = await fetch(`${API_BASE}/networks/load`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return response.json();
}

export async function assessNetworkRisk(networkId, refresh = false) {
  const params = refresh ? '?refresh=true' : '';
  const response = await fetch(
    `${API_BASE}/networks/${encodeURIComponent(networkId)}/risk${params}`,
    {
      method: 'POST',
    }
  );
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return response.json();
}

export async function recommendRoute(payload) {
  const response = await fetch(`${API_BASE}/routes/recommend`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return response.json();
}
