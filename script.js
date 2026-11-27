/* GINHAWA Environmental Dashboard
   Plain JavaScript + Leaflet + OpenWeather.
   API keys are held in memory only; this is not a secure secret-storage method. */

"use strict";

const OPENWEATHER = "https://api.openweathermap.org";
const REGION_CENTER = [8.35, 124.45];
const REGION_ZOOM = 8;
const REFRESH_INTERVAL = 10 * 60 * 1000;

// These are approximate sample coordinates, not official monitoring stations.
const samplePoints = [
  { id: 1, name: "Central sample point", lat: 8.4542, lon: 124.6319 },
  { id: 2, name: "Western sample point", lat: 8.2280, lon: 124.2452 },
  { id: 3, name: "Eastern sample point", lat: 8.1575, lon: 125.1278 },
  { id: 4, name: "Southern sample point", lat: 7.9064, lon: 125.0942 },
  { id: 5, name: "Northern sample point", lat: 8.8227, lon: 125.0977 },
  { id: 6, name: "West-coast sample point", lat: 8.1481, lon: 123.8405 },
  { id: 7, name: "Northwest sample point", lat: 8.4859, lon: 123.8048 },
  { id: 8, name: "Island sample point", lat: 9.2500, lon: 124.7156 },
  { id: 9, name: "Bukidnon sample point", lat: 8.3697, lon: 124.8640 }
];

let apiKey = "";
let refreshTimer = null;
let isRefreshing = false;
let selectedLocation = null;
let selectedMarker = null;
let sampleMarkers = new Map();
let latestSamples = [];

const $ = (id) => document.getElementById(id);
const apiKeyInput = $("apiKey");
const apiMessage = $("apiMessage");
const activateButton = $("activateButton");
const refreshButtons = [$("topRefresh"), $("tableRefresh")].filter(Boolean);

// Small interactive discovery area; it works even before API setup.
const environmentalFacts = [
  { title: "Small actions can make a difference", text: "Trees help cool their surroundings by providing shade and releasing water vapor through a process called transpiration." },
  { title: "Tiny particles can travel deep into the airways", text: "PM2.5 refers to fine particles with a diameter of 2.5 micrometers or smaller. It is one of the pollutants monitored in air-quality reports." },
  { title: "Weather and air quality are different", text: "A sunny day does not automatically mean clean air. Air quality depends on pollutants in the atmosphere, not just the appearance of the sky." },
  { title: "Humidity tells us about moisture in the air", text: "Relative humidity describes how much water vapor is in the air compared with the maximum amount the air can hold at that temperature." },
  { title: "Local observations help tell a bigger story", text: "Comparing readings from different places can help people notice how environmental conditions vary across a region." }
];
let currentFact = 0;
const nextFactButton = document.getElementById("nextFact");
if (nextFactButton) nextFactButton.addEventListener("click", () => {
  currentFact = (currentFact + 1) % environmentalFacts.length;
  const fact = environmentalFacts[currentFact];
  document.getElementById("factTitle").textContent = fact.title;
  document.getElementById("factText").textContent = fact.text;
  document.getElementById("factCounter").textContent = `DISCOVERY ${currentFact + 1} OF ${environmentalFacts.length}`;
});
const quizOptions = document.getElementById("quizOptions");
if (quizOptions) quizOptions.addEventListener("click", event => {
  const option = event.target.closest(".quiz-option");
  if (!option || option.disabled) return;
  quizOptions.querySelectorAll(".quiz-option").forEach(item => {
    item.classList.remove("correct-answer", "wrong-answer");
    item.disabled = true;
  });
  const correct = option.dataset.answer === "correct";
  option.classList.add(correct ? "correct-answer" : "wrong-answer");
  if (!correct) quizOptions.querySelector('[data-answer="correct"]').classList.add("correct-answer");
  document.getElementById("quizFeedback").textContent = correct
    ? "Correct! PM2.5 means fine inhalable particles that are 2.5 micrometers wide or smaller."
    : "Not quite. The correct answer is B: PM2.5 describes fine particles in the air that are 2.5 micrometers wide or smaller.";
});


function setMessage(message, type = "") {
  apiMessage.textContent = message;
  apiMessage.className = `api-message ${type}`.trim();
}

function setConnection(connected, label) {
  $("connectionStatus").textContent = label;
  $("connectionDot").classList.toggle("connected", connected);
}

function getAQIStatus(aqi) {
  const statuses = {
    1: { name: "Good", css: "good", color: "#28a765", advice: "The provider classifies this reading as Good. Check local advisories and conditions before outdoor activities." },
    2: { name: "Fair", css: "good", color: "#28a765", advice: "The provider classifies this reading as Fair. Continue to consider local conditions and personal comfort." },
    3: { name: "Moderate", css: "moderate", color: "#e5b33c", advice: "The provider classifies this reading as Moderate. People sensitive to air pollution may wish to limit prolonged strenuous activity outdoors." },
    4: { name: "Poor", css: "poor", color: "#dc6256", advice: "The provider classifies this reading as Poor. Consider reducing prolonged outdoor exposure and follow local health guidance." },
    5: { name: "Very poor", css: "poor", color: "#dc6256", advice: "The provider classifies this reading as Very poor. Avoid unnecessary prolonged outdoor exposure and follow local health guidance." }
  };
  return statuses[aqi] || { name: "No data", css: "neutral", color: "#9aa69e", advice: "No air-quality category is available for this location." };
}

async function apiRequest(url) {
  const response = await fetch(url);
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The service returned an unreadable response.");
  }
  if (!response.ok) {
    if (response.status === 401) throw new Error("API key is invalid or not yet activated.");
    if (response.status === 429) throw new Error("API request limit reached. Wait before trying again.");
    throw new Error(data.message || `API request failed (${response.status}).`);
  }
  return data;
}

function makeApiUrl(path, params = {}) {
  const query = new URLSearchParams({ ...params, appid: apiKey });
  return `${OPENWEATHER}${path}?${query.toString()}`;
}

async function getAirQuality(lat, lon) {
  const data = await apiRequest(makeApiUrl("/data/2.5/air_pollution", { lat, lon }));
  if (!data.list || !data.list[0]) throw new Error("No air-quality reading returned.");
  return data.list[0];
}

async function getWeather(lat, lon) {
  return apiRequest(makeApiUrl("/data/2.5/weather", { lat, lon, units: "metric" }));
}

function average(values) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return null;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

function medianCategory(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function formatTime(timestamp) {
  return timestamp ? new Date(timestamp * 1000).toLocaleString() : "Unavailable";
}

function markerIcon(statusClass) {
  return L.divIcon({
    className: "",
    html: `<span class="sample-marker ${statusClass}"></span>`,
    iconSize: [17, 17],
    iconAnchor: [8, 8]
  });
}

const map = L.map("map", { center: REGION_CENTER, zoom: REGION_ZOOM, minZoom: 6, maxZoom: 18 });
const osmLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(map);

osmLayer.on("tileerror", () => setMessage("Some map tiles could not load. Check your internet connection.", "error"));

// Approximate visual coverage only. It is deliberately neutral and is not an AQI plume.
L.circle(REGION_CENTER, {
  radius: 125000,
  color: "#54896a",
  weight: 2,
  dashArray: "7 7",
  fillColor: "#8eb99a",
  fillOpacity: 0.07,
  interactive: false
}).addTo(map);

function renderSampleMarkers(samples) {
  samples.forEach((sample) => {
    const status = sample.air ? getAQIStatus(sample.air.main?.aqi) : getAQIStatus(null);
    const marker = sampleMarkers.get(sample.id);
    const popup = `<strong>${escapeHTML(sample.name)}</strong><br>${sample.air ? `Air category: ${status.name}` : "Air reading unavailable"}<br>${sample.weather?.main?.temp != null ? `Temperature: ${sample.weather.main.temp.toFixed(1)} °C` : "Temperature unavailable"}`;
    if (marker) {
      marker.setIcon(markerIcon(status.css));
      marker.setPopupContent(popup);
    } else {
      const newMarker = L.marker([sample.lat, sample.lon], { icon: markerIcon(status.css) }).addTo(map);
      newMarker.bindPopup(popup);
      newMarker.on("click", () => { loadSelectedLocation(sample.name, sample.lat, sample.lon, false); updateDetailsLink(sample.name, sample.lat, sample.lon); });
      sampleMarkers.set(sample.id, newMarker);
    }
  });
}

function updateRegionalCards(samples) {
  const aqiValues = samples.map(s => s.air?.main?.aqi).filter(v => Number.isInteger(v) && v >= 1 && v <= 5);
  const temperatures = samples.map(s => s.weather?.main?.temp).filter(Number.isFinite);
  const humidities = samples.map(s => s.weather?.main?.humidity).filter(Number.isFinite);
  const regionalCategory = medianCategory(aqiValues);
  const status = getAQIStatus(regionalCategory);

  $("regionalAQI").textContent = regionalCategory ? `${regionalCategory}/5` : "--";
  $("regionalStatus").textContent = regionalCategory ? `${status.name} · median category` : "No readings yet";
  $("averageTemp").textContent = average(temperatures) == null ? "--" : `${average(temperatures).toFixed(1)}°C`;
  $("averageHumidity").textContent = average(humidities) == null ? "--" : `${Math.round(average(humidities))}%`;
  $("successfulSamples").textContent = `${aqiValues.length}/${samplePoints.length}`;
  $("coverageFoot").textContent = `${temperatures.length} weather responses received`;
  $("updatedLabel").textContent = `Updated ${new Date().toLocaleTimeString()}`;
}

function renderSampleTable(samples) {
  const tbody = $("sampleTable");
  if (!tbody) return;
  tbody.replaceChildren();
  if (!samples.length) {
    const row = document.createElement("tr");
    row.innerHTML = '<td colspan="6" class="empty-table">No monitoring data available. Connect your API key and refresh.</td>';
    tbody.appendChild(row);
    return;
  }

  samples.forEach(sample => {
    const row = document.createElement("tr");
    const status = sample.air ? getAQIStatus(sample.air.main?.aqi) : getAQIStatus(null);
    const cells = [
      sample.name,
      sample.air ? `${status.name} (${sample.air.main.aqi}/5)` : "Unavailable",
      sample.weather?.main?.temp != null ? `${sample.weather.main.temp.toFixed(1)}°C` : "--",
      sample.weather?.main?.humidity != null ? `${sample.weather.main.humidity}%` : "--",
      sample.air?.dt ? formatTime(sample.air.dt) : "--"
    ];
    cells.forEach((value, index) => {
      const td = document.createElement("td");
      td.textContent = value;
      if (index === 1) {
        const chip = document.createElement("span");
        chip.className = `table-status ${sample.air ? status.css : "neutral"}`;
        chip.textContent = value;
        td.textContent = "";
        td.appendChild(chip);
      }
      row.appendChild(td);
    });
    const actionCell = document.createElement("td");
    const action = document.createElement("button");
    action.className = "table-action";
    action.textContent = "View";
    action.addEventListener("click", () => {
      loadSelectedLocation(sample.name, sample.lat, sample.lon);
      $("location-details").scrollIntoView({ behavior: "smooth" });
    });
    actionCell.appendChild(action);
    row.appendChild(actionCell);
    tbody.appendChild(row);
  });
}


function renderRegionalComparison(samples) {
  const chart = $("comparisonChart");
  if (!chart) return;
  const metric = $("comparisonMetric")?.value || "aqi";
  const config = {
    aqi: {
      label: "Air quality category",
      description: "Provider category scale from 1 (Good) to 5 (Very poor). Lower category values indicate a better category.",
      value: s => Number.isInteger(s.air?.main?.aqi) ? s.air.main.aqi : null,
      display: v => `${v}/5`,
      max: 5,
      status: v => getAQIStatus(v).css
    },
    temp: {
      label: "Temperature",
      description: "Latest temperature returned by the weather API, in degrees Celsius.",
      value: s => Number.isFinite(s.weather?.main?.temp) ? s.weather.main.temp : null,
      display: v => `${v.toFixed(1)}°C`,
      status: () => "moderate"
    },
    humidity: {
      label: "Humidity",
      description: "Latest relative humidity returned by the weather API, in percent.",
      value: s => Number.isFinite(s.weather?.main?.humidity) ? s.weather.main.humidity : null,
      display: v => `${Math.round(v)}%`,
      status: () => "good"
    }
  }[metric];

  $("comparisonDescription").textContent = config.description;
  const ranked = samples
    .map(sample => ({ name: sample.name, value: config.value(sample) }))
    .filter(item => item.value !== null)
    .sort((a, b) => metric === "aqi" ? a.value - b.value : b.value - a.value);

  chart.replaceChildren();
  if (!ranked.length) {
    const empty = document.createElement("div");
    empty.className = "comparison-empty";
    empty.textContent = "No successful readings are available for this comparison yet.";
    chart.appendChild(empty);
    $("comparisonFoot").textContent = "No values are estimated or generated. Try refreshing the API data.";
    return;
  }

  const maximumObserved = Math.max(...ranked.map(item => item.value));
  const scaleMaximum = metric === "aqi" ? 5 : Math.max(maximumObserved, 1);
  ranked.forEach(item => {
    const row = document.createElement("div");
    row.className = "comparison-row";

    const name = document.createElement("div");
    name.className = "comparison-place";
    name.textContent = item.name;

    const track = document.createElement("div");
    track.className = "comparison-track";
    track.setAttribute("role", "img");
    track.setAttribute("aria-label", `${item.name}: ${config.display(item.value)}`);

    const fill = document.createElement("div");
    fill.className = `comparison-fill ${config.status(item.value)}`;
    fill.style.width = `${Math.max(2, Math.min(100, (item.value / scaleMaximum) * 100))}%`;
    track.appendChild(fill);

    const value = document.createElement("div");
    value.className = "comparison-value";
    value.textContent = config.display(item.value);

    row.append(name, track, value);
    chart.appendChild(row);
  });

  $("comparisonFoot").textContent = `${ranked.length} of ${samples.length} sample points included · Sorted ${metric === "aqi" ? "from lower (better category) to higher category" : "from highest to lowest"} · Latest available API responses only.`;
}


async function fetchSample(point) {
  const result = { ...point, air: null, weather: null };
  const [airResult, weatherResult] = await Promise.allSettled([
    getAirQuality(point.lat, point.lon),
    getWeather(point.lat, point.lon)
  ]);
  if (airResult.status === "fulfilled") result.air = airResult.value;
  if (weatherResult.status === "fulfilled") result.weather = weatherResult.value;
  return result;
}

async function loadRegionalData() {
  if (!apiKey) {
    setMessage("Enter and connect your OpenWeather API key first.", "error");
    return;
  }
  if (isRefreshing) return;
  isRefreshing = true;
  refreshButtons.forEach(button => { button.disabled = true; });
  $("topRefresh").innerHTML = '<i data-lucide="loader-circle"></i><span>Refreshing</span>';

  if (window.lucide) lucide.createIcons();

  try {
    setMessage("Retrieving regional observations...", "");
    // Requests are grouped by point; each point's two endpoints run together.
    const results = await Promise.all(samplePoints.map(fetchSample));
    latestSamples = results;
    updateRegionalCards(results);
    renderSampleMarkers(results);
    renderSampleTable(results);
    renderRegionalComparison(results);

    const goodAir = results.filter(s => s.air).length;
    const goodWeather = results.filter(s => s.weather).length;
    if (goodAir || goodWeather) {
      setConnection(true, "Connected");
      setMessage(`Update complete: ${goodAir} air-quality and ${goodWeather} weather responses received.`, "success");
    } else {
      setConnection(false, "No data");
      setMessage("The API connected, but no sample readings were returned. Check access and API availability.", "error");
    }
    if (selectedLocation) {
      await loadSelectedLocation(selectedLocation.name, selectedLocation.lat, selectedLocation.lon, false);
    }
  } catch (error) {
    setConnection(false, "Connection issue");
    setMessage(error.message, "error");
  } finally {
    isRefreshing = false;
    refreshButtons.forEach(button => { button.disabled = false; });
    $("topRefresh").innerHTML = '<i data-lucide="refresh-cw"></i><span>Refresh</span>';
    if (window.lucide) lucide.createIcons();
  }
}

function updateDetailsLink(name, lat, lon) {
  const link = $("openLocationDetails");
  if (!link) return;
  const params = new URLSearchParams({ name, lat: String(lat), lon: String(lon) });
  link.href = `location-details.html?${params.toString()}`;
}

function setSelectedStatus(status) {
  const chip = $("selectedStatus");
  chip.textContent = status.name;
  chip.className = `status-chip ${status.css}`;
}

async function loadSelectedLocation(name, lat, lon, moveMap = true) {
  if (!apiKey) {
    setMessage("Connect your API key before selecting a location.", "error");
    return;
  }
  selectedLocation = { name, lat, lon };
  updateDetailsLink(name, lat, lon);
  $("selectedName").textContent = name;
  $("selectedCoordinates").textContent = `Latitude ${lat.toFixed(4)} · Longitude ${lon.toFixed(4)}`;
  $("recommendation").querySelector("p").textContent = "Loading the latest available information...";
  setSelectedStatus({ name: "Loading", css: "neutral" });
  if (moveMap) map.flyTo([lat, lon], 11, { duration: 1 });

  try {
    const [air, weather] = await Promise.all([getAirQuality(lat, lon), getWeather(lat, lon)]);
    const aqi = air.main?.aqi;
    const status = getAQIStatus(aqi);
    setSelectedStatus(status);
    $("detailAQI").textContent = Number.isInteger(aqi) ? `${aqi}/5` : "--";
    $("detailTemp").textContent = Number.isFinite(weather.main?.temp) ? `${weather.main.temp.toFixed(1)}°C` : "--";
    $("detailHumidity").textContent = Number.isFinite(weather.main?.humidity) ? `${weather.main.humidity}%` : "--";
    $("detailWind").textContent = Number.isFinite(weather.wind?.speed) ? `${weather.wind.speed} m/s` : "--";
    $("detailPM25").textContent = Number.isFinite(air.components?.pm2_5) ? air.components.pm2_5.toFixed(2) : "--";
    $("detailPM10").textContent = Number.isFinite(air.components?.pm10) ? air.components.pm10.toFixed(2) : "--";
    const description = weather.weather?.[0]?.description || "Weather unavailable";
    $("weatherDescription").textContent = description.charAt(0).toUpperCase() + description.slice(1);
    $("recommendation").querySelector("p").textContent = status.advice;
    $("observationTime").textContent = `Air-quality observation: ${formatTime(air.dt)} · Weather observation: ${formatTime(weather.dt)}`;

    if (selectedMarker) map.removeLayer(selectedMarker);
    selectedMarker = L.marker([lat, lon]).addTo(map);
    selectedMarker.bindPopup(`<strong>${escapeHTML(name)}</strong><br>${escapeHTML(status.name)} · provider category`).openPopup();
  } catch (error) {
    setSelectedStatus({ name: "Unavailable", css: "neutral" });
    $("recommendation").querySelector("p").textContent = `Could not retrieve complete location details: ${error.message}`;
    $("observationTime").textContent = "Observation time: unavailable";
  }
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

async function searchLocation() {
  const query = $("searchInput").value.trim();
  const resultsBox = $("searchResults");
  if (!query) {
    resultsBox.classList.remove("show");
    resultsBox.replaceChildren();
    return;
  }
  if (!apiKey) {
    setMessage("Connect your API key before searching.", "error");
    return;
  }
  const button = $("searchButton");
  button.disabled = true;
  button.textContent = "Searching...";
  resultsBox.replaceChildren();
  resultsBox.classList.add("show");
  try {
    const results = await apiRequest(makeApiUrl("/geo/1.0/direct", { q: query, limit: 5 }));
    if (!results.length) {
      resultsBox.textContent = "No matching location found.";
      return;
    }
    results.forEach(place => {
      const item = document.createElement("button");
      const title = document.createElement("strong");
      title.textContent = place.name;
      const detail = document.createElement("small");
      detail.textContent = [place.state, place.country].filter(Boolean).join(", ");
      item.append(title, detail);
      item.addEventListener("click", () => {
        resultsBox.classList.remove("show");
        loadSelectedLocation(place.name, place.lat, place.lon);
        updateDetailsLink(place.name, place.lat, place.lon);
      });
      resultsBox.appendChild(item);
    });
  } catch (error) {
    resultsBox.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Search";
  }
}

function activateApi() {
  const key = apiKeyInput.value.trim();
  if (!key) {
    setMessage("Please enter your OpenWeather API key.", "error");
    return;
  }
  apiKey = key;
  activateButton.disabled = true;
  activateButton.textContent = "Testing...";
  getWeather(samplePoints[0].lat, samplePoints[0].lon)
    .then(async () => {
      setConnection(true, "Connected");
      setMessage("API connection successful. Loading regional data...", "success");
      await loadRegionalData();
      const params = new URLSearchParams(window.location.search);
      const selectedName = params.get("name");
      const selectedLat = Number(params.get("lat"));
      const selectedLon = Number(params.get("lon"));
      if (selectedName && Number.isFinite(selectedLat) && Number.isFinite(selectedLon)) {
        await loadSelectedLocation(selectedName, selectedLat, selectedLon, false);
      }
      if (refreshTimer) clearInterval(refreshTimer);
      refreshTimer = setInterval(loadRegionalData, REFRESH_INTERVAL);
    })
    .catch(error => {
      apiKey = "";
      setConnection(false, "Not connected");
      setMessage(`Connection failed: ${error.message}`, "error");
      if (refreshTimer) clearInterval(refreshTimer);
      refreshTimer = null;
    })
    .finally(() => {
      activateButton.disabled = false;
      activateButton.textContent = "Connect";
    });
}

function clearApiKey() {
  apiKey = "";
  apiKeyInput.value = "";
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
  latestSamples = [];
  setConnection(false, "Not connected");
  setMessage("API key cleared from page memory.", "success");
  $("regionalAQI").textContent = "--";
  $("regionalStatus").textContent = "No readings yet";
  $("averageTemp").textContent = "--";
  $("averageHumidity").textContent = "--";
  $("successfulSamples").textContent = `0/${samplePoints.length}`;
  $("coverageFoot").textContent = `${samplePoints.length} configured sample points`;
  $("updatedLabel").textContent = "Waiting for first update";
  sampleMarkers.forEach(marker => map.removeLayer(marker));
  sampleMarkers.clear();
  renderSampleTable([]);
  renderRegionalComparison([]);
  if (selectedMarker) map.removeLayer(selectedMarker);
  selectedMarker = null;
  selectedLocation = null;
  $("selectedName").textContent = "Choose a map point";
  $("selectedCoordinates").textContent = "Location coordinates will appear here.";
  $("detailAQI").textContent = $("detailTemp").textContent = $("detailHumidity").textContent = "--";
  $("detailWind").textContent = $("detailPM25").textContent = $("detailPM10").textContent = "--";
  $("weatherDescription").textContent = "Weather unavailable";
  $("observationTime").textContent = "Observation time: --";
  setSelectedStatus({ name: "No location selected", css: "neutral" });
  $("recommendation").querySelector("p").textContent = "Connect your OpenWeather API key and select a location to view the available information.";
}

if ($("comparisonMetric")) $("comparisonMetric").addEventListener("change", () => renderRegionalComparison(latestSamples));
$("activateButton").addEventListener("click", activateApi);
$("clearKeyButton").addEventListener("click", clearApiKey);
$("toggleKey").addEventListener("click", () => {
  const isHidden = apiKeyInput.type === "password";
  apiKeyInput.type = isHidden ? "text" : "password";
  $("toggleKey").textContent = isHidden ? "Hide" : "Show";
});
$("searchButton").addEventListener("click", searchLocation);
$("searchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") searchLocation();
});
$("locationButton").addEventListener("click", () => {
  if (!apiKey) return setMessage("Connect your API key first.", "error");
  if (!navigator.geolocation) return setMessage("Geolocation is not supported by this browser.", "error");
  const button = $("locationButton");
  button.disabled = true;
  button.textContent = "Locating...";
  navigator.geolocation.getCurrentPosition(position => {
    loadSelectedLocation("My current location", position.coords.latitude, position.coords.longitude);
    $("location-details").scrollIntoView({ behavior: "smooth" });
    button.disabled = false;
    button.innerHTML = '<i data-lucide="locate-fixed"></i> My location';
    if (window.lucide) lucide.createIcons();
  }, error => {
    setMessage(error.code === 1 ? "Location permission was denied." : "Could not retrieve your location.", "error");
    button.disabled = false;
    button.innerHTML = '<i data-lucide="locate-fixed"></i> My location';
    if (window.lucide) lucide.createIcons();
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
});
$("resetMap").addEventListener("click", () => {
  map.flyTo(REGION_CENTER, REGION_ZOOM, { duration: 1 });
  if (selectedMarker) {
    map.removeLayer(selectedMarker);
    selectedMarker = null;
  }
});
refreshButtons.forEach(button => button.addEventListener("click", loadRegionalData));
$("topRefresh").addEventListener("click", loadRegionalData);

// Selecting an unmarked point on the map retrieves readings for its coordinates.
map.on("click", event => {
  if (!apiKey) return setMessage("Connect your API key before selecting a map location.", "error");
  loadSelectedLocation("Selected map location", event.latlng.lat, event.latlng.lng, false);
  updateDetailsLink("Selected map location", event.latlng.lat, event.latlng.lng);
});

// Responsive sidebar and active navigation state.
$("menuToggle").addEventListener("click", () => $("sidebar").classList.toggle("open"));
document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach(item => item.classList.remove("active"));
    link.classList.add("active");
    $("sidebar").classList.remove("open");
  });
});

window.addEventListener("pagehide", () => {
  apiKey = "";
  if (refreshTimer) clearInterval(refreshTimer);
});

if (window.lucide) lucide.createIcons();
