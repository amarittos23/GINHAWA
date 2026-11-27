/* GINHAWA Environmental Dashboard - Object-Oriented Architecture
   Unified Map, Location Details & API Workspace with Green / Orange / Red pollution indicators. */

"use strict";

/**
 * Encapsulates pollution severity classification and Green/Orange/Red visual indicators.
 */
class PollutionIndicator {
  static LEVELS = {
    1: {
      aqi: 1,
      name: "Good",
      tier: "GREEN",
      css: "good",
      color: "#28a765",
      bg: "#e6f5eb",
      text: "#1e6b3b",
      advice: "Clean air (Green). Ideal for outdoor activities; check local advisories as needed."
    },
    2: {
      aqi: 2,
      name: "Fair",
      tier: "GREEN",
      css: "good",
      color: "#28a765",
      bg: "#e6f5eb",
      text: "#1e6b3b",
      advice: "Low pollution (Green). Generally safe for outdoor activities."
    },
    3: {
      aqi: 3,
      name: "Moderate",
      tier: "ORANGE",
      css: "moderate",
      color: "#e68a1e",
      bg: "#fff3e0",
      text: "#9c5708",
      advice: "Moderate pollution (Orange). Sensitive groups should limit prolonged strenuous outdoor activity."
    },
    4: {
      aqi: 4,
      name: "Poor",
      tier: "RED",
      css: "poor",
      color: "#dc3545",
      bg: "#ffebee",
      text: "#9e1c28",
      advice: "High pollution (Red). Reduce prolonged outdoor exposure and follow local health advisories."
    },
    5: {
      aqi: 5,
      name: "Very poor",
      tier: "RED",
      css: "poor",
      color: "#dc3545",
      bg: "#ffebee",
      text: "#9e1c28",
      advice: "Severe pollution (Red). Avoid unnecessary outdoor exertion and keep indoor air clean."
    }
  };

  static FALLBACK = {
    aqi: null,
    name: "No data",
    tier: "GRAY",
    css: "neutral",
    color: "#9aa69e",
    bg: "#f0f3f1",
    text: "#66766c",
    advice: "No air-quality category is available for this location."
  };

  static fromAQI(aqi) {
    return this.LEVELS[aqi] || this.FALLBACK;
  }

  static escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[char]));
  }

  static createSampleIcon(aqi) {
    const status = this.fromAQI(aqi);
    return L.divIcon({
      className: "",
      html: `<span class="sample-marker ${status.css}" title="${status.name}"></span>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    });
  }

  static createPinIcon(aqi, isLoading = false) {
    if (isLoading) {
      return L.divIcon({
        className: "",
        html: `<div class="pollution-pin neutral"><span class="pin-pulse"></span><span class="pin-core"></span></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
    }
    const status = this.fromAQI(aqi);
    return L.divIcon({
      className: "",
      html: `
        <div class="pollution-pin ${status.css}">
          <span class="pin-pulse"></span>
          <span class="pin-core"></span>
        </div>
      `,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
  }

  static buildPopupHTML(name, airData, weatherData = null) {
    const aqi = airData?.main?.aqi ?? null;
    const status = this.fromAQI(aqi);
    const pm25 = airData?.components?.pm2_5;
    const pm10 = airData?.components?.pm10;
    const temp = weatherData?.main?.temp;

    return `
      <div class="pollution-popup">
        <div class="popup-header">
          <strong>${this.escapeHTML(name)}</strong>
          <span class="pollution-badge ${status.css}">
            <i class="badge-dot"></i> ${status.tier} · ${status.name}
          </span>
        </div>
        <div class="popup-metrics">
          <div><span>AQI Scale:</span> <strong>${aqi ? `${aqi}/5` : "--"}</strong></div>
          <div><span>PM2.5:</span> <strong>${Number.isFinite(pm25) ? `${pm25.toFixed(1)} µg/m³` : "--"}</strong></div>
          <div><span>PM10:</span> <strong>${Number.isFinite(pm10) ? `${pm10.toFixed(1)} µg/m³` : "--"}</strong></div>
          ${Number.isFinite(temp) ? `<div><span>Temp:</span> <strong>${temp.toFixed(1)} °C</strong></div>` : ""}
        </div>
      </div>
    `;
  }
}

/**
 * Handles OpenWeather API communication and sessionStorage persistence.
 */
class OpenWeatherService {
  constructor(baseUrl = "https://api.openweathermap.org", sessionKeyName = "ginhawa_owm_api_key") {
    this.baseUrl = baseUrl;
    this.sessionKeyName = sessionKeyName;
    this.apiKey = sessionStorage.getItem(this.sessionKeyName) || "";
  }

  hasKey() {
    return Boolean(this.apiKey);
  }

  setKey(key) {
    this.apiKey = key.trim();
    if (this.apiKey) {
      sessionStorage.setItem(this.sessionKeyName, this.apiKey);
    }
  }

  clearKey() {
    this.apiKey = "";
    sessionStorage.removeItem(this.sessionKeyName);
  }

  buildUrl(path, params = {}) {
    const query = new URLSearchParams({ ...params, appid: this.apiKey });
    return `${this.baseUrl}${path}?${query.toString()}`;
  }

  async request(url) {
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

  async getAirQuality(lat, lon) {
    const data = await this.request(this.buildUrl("/data/2.5/air_pollution", { lat, lon }));
    if (!data.list || !data.list[0]) throw new Error("No air-quality reading returned.");
    return data.list[0];
  }

  async getWeather(lat, lon) {
    return this.request(this.buildUrl("/data/2.5/weather", { lat, lon, units: "metric" }));
  }

  async getLocationEnvironment(lat, lon) {
    const [air, weather] = await Promise.all([
      this.getAirQuality(lat, lon),
      this.getWeather(lat, lon)
    ]);
    return { air, weather };
  }

  async geocode(query, limit = 5) {
    return this.request(this.buildUrl("/geo/1.0/direct", { q: query, limit }));
  }
}

/**
 * Manages the Leaflet map, sample markers, and color-coded selection pin + zone circle.
 */
class MapController {
  constructor(elementId, center, zoom, onLocationSelect) {
    this.elementId = elementId;
    this.center = center;
    this.zoom = zoom;
    this.onLocationSelect = onLocationSelect;
    this.map = null;
    this.sampleMarkers = new Map();
    this.selectedMarker = null;
    this.selectedZoneCircle = null;
  }

  init(onTileError) {
    const container = document.getElementById(this.elementId);
    if (!container || !window.L) return false;

    this.map = L.map(this.elementId, {
      center: this.center,
      zoom: this.zoom,
      minZoom: 6,
      maxZoom: 18
    });

    const osmLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(this.map);

    if (onTileError) {
      osmLayer.on("tileerror", onTileError);
    }

    L.circle(this.center, {
      radius: 125000,
      color: "#54896a",
      weight: 2,
      dashArray: "7 7",
      fillColor: "#8eb99a",
      fillOpacity: 0.06,
      interactive: false
    }).addTo(this.map);

    setTimeout(() => this.map.invalidateSize(), 150);

    this.map.on("click", (event) => {
      if (this.onLocationSelect) {
        this.onLocationSelect("Selected map location", event.latlng.lat, event.latlng.lng, false);
      }
    });

    return true;
  }

  renderSampleMarkers(samples) {
    if (!this.map) return;

    samples.forEach((sample) => {
      const aqi = sample.air?.main?.aqi ?? null;
      const icon = PollutionIndicator.createSampleIcon(aqi);
      const popupHTML = PollutionIndicator.buildPopupHTML(sample.name, sample.air, sample.weather);
      const existing = this.sampleMarkers.get(sample.id);

      if (existing) {
        existing.setIcon(icon);
        existing.setPopupContent(popupHTML);
      } else {
        const marker = L.marker([sample.lat, sample.lon], { icon }).addTo(this.map);
        marker.bindPopup(popupHTML);
        marker.on("click", () => {
          if (this.onLocationSelect) {
            this.onLocationSelect(sample.name, sample.lat, sample.lon, false);
          }
        });
        this.sampleMarkers.set(sample.id, marker);
      }
    });
  }

  showLoadingPin(name, lat, lon, flyTo = true) {
    if (!this.map) return;
    if (flyTo) this.map.flyTo([lat, lon], 11, { duration: 1 });

    this.clearSelectionOverlay();
    this.selectedMarker = L.marker([lat, lon], {
      icon: PollutionIndicator.createPinIcon(null, true),
      zIndexOffset: 1000
    }).addTo(this.map);

    this.selectedMarker
      .bindPopup(`<strong>${PollutionIndicator.escapeHTML(name)}</strong><br><small>Checking pollution level...</small>`)
      .openPopup();
  }

  showPollutionPin(name, lat, lon, air, weather) {
    if (!this.map) return;
    const aqi = air?.main?.aqi ?? null;
    const status = PollutionIndicator.fromAQI(aqi);

    this.clearSelectionOverlay();

    this.selectedZoneCircle = L.circle([lat, lon], {
      radius: 3500,
      color: status.color,
      weight: 2,
      fillColor: status.color,
      fillOpacity: 0.16,
      interactive: false
    }).addTo(this.map);

    this.selectedMarker = L.marker([lat, lon], {
      icon: PollutionIndicator.createPinIcon(aqi, false),
      zIndexOffset: 1000
    }).addTo(this.map);

    this.selectedMarker
      .bindPopup(PollutionIndicator.buildPopupHTML(name, air, weather))
      .openPopup();
  }

  clearSelectionOverlay() {
    if (!this.map) return;
    if (this.selectedMarker) {
      this.map.removeLayer(this.selectedMarker);
      this.selectedMarker = null;
    }
    if (this.selectedZoneCircle) {
      this.map.removeLayer(this.selectedZoneCircle);
      this.selectedZoneCircle = null;
    }
  }

  clearSampleMarkers() {
    if (!this.map) return;
    this.sampleMarkers.forEach((marker) => this.map.removeLayer(marker));
    this.sampleMarkers.clear();
  }

  resetView() {
    if (!this.map) return;
    this.map.flyTo(this.center, this.zoom, { duration: 1 });
    this.clearSelectionOverlay();
  }
}

/**
 * Main Application Controller coordinating UI, State, API Service, and Map.
 */
class GinhawaApp {
  constructor() {
    this.REGION_CENTER = [8.35, 124.45];
    this.REGION_ZOOM = 8;
    this.REFRESH_INTERVAL = 10 * 60 * 1000;

    this.samplePoints = [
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

    this.environmentalFacts = [
      { title: "Small actions can make a difference", text: "Trees help cool their surroundings by providing shade and releasing water vapor through a process called transpiration." },
      { title: "Tiny particles can travel deep into the airways", text: "PM2.5 refers to fine particles with a diameter of 2.5 micrometers or smaller. It is one of the pollutants monitored in air-quality reports." },
      { title: "Weather and air quality are different", text: "A sunny day does not automatically mean clean air. Air quality depends on pollutants in the atmosphere, not just the appearance of the sky." },
      { title: "Humidity tells us about moisture in the air", text: "Relative humidity describes how much water vapor is in the air compared with the maximum amount the air can hold at that temperature." },
      { title: "Local observations help tell a bigger story", text: "Comparing readings from different places can help people notice how environmental conditions vary across a region." }
    ];

    this.currentFact = 0;
    this.refreshTimer = null;
    this.isRefreshing = false;
    this.selectedLocation = null;

    this.api = new OpenWeatherService();
    this.mapController = new MapController(
      "map",
      this.REGION_CENTER,
      this.REGION_ZOOM,
      (name, lat, lon, moveMap) => this.selectLocation(name, lat, lon, moveMap)
    );
  }

  $(id) {
    return document.getElementById(id);
  }

  init() {
    this.mapController.init(() => {
      this.setMessage("Some map tiles could not load. Check your internet connection.", "error");
    });

    this.bindEvents();
    if (window.lucide) lucide.createIcons();

    if (this.api.hasKey()) {
      const input = this.$("apiKey");
      if (input) input.value = this.api.apiKey;
      this.activateApi(this.api.apiKey);
    }
  }

  bindEvents() {
    const nextFactBtn = this.$("nextFact");
    if (nextFactBtn) {
      nextFactBtn.addEventListener("click", () => {
        this.currentFact = (this.currentFact + 1) % this.environmentalFacts.length;
        const fact = this.environmentalFacts[this.currentFact];
        this.$("factTitle").textContent = fact.title;
        this.$("factText").textContent = fact.text;
        this.$("factCounter").textContent = `DISCOVERY ${this.currentFact + 1} OF ${this.environmentalFacts.length}`;
      });
    }

    const activateBtn = this.$("activateButton");
    if (activateBtn) activateBtn.addEventListener("click", () => this.activateApi());

    const clearBtn = this.$("clearKeyButton");
    if (clearBtn) clearBtn.addEventListener("click", () => this.clearApiKey());

    const toggleBtn = this.$("toggleKey");
    const apiKeyInput = this.$("apiKey");
    if (toggleBtn && apiKeyInput) {
      toggleBtn.addEventListener("click", () => {
        const isHidden = apiKeyInput.type === "password";
        apiKeyInput.type = isHidden ? "text" : "password";
        toggleBtn.textContent = isHidden ? "Hide" : "Show";
      });
    }

    const searchBtn = this.$("searchButton");
    const searchInput = this.$("searchInput");
    if (searchBtn) searchBtn.addEventListener("click", () => this.searchLocation());
    if (searchInput) {
      searchInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") this.searchLocation();
      });
    }

    const locationBtn = this.$("locationButton");
    if (locationBtn) {
      locationBtn.addEventListener("click", () => this.locateUser());
    }

    const resetBtn = this.$("resetMap");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        this.mapController.resetView();
        this.selectedLocation = null;
        this.resetDetailsPanel();
      });
    }

    const topRefreshBtn = this.$("topRefresh");
    if (topRefreshBtn) {
      topRefreshBtn.addEventListener("click", () => this.loadRegionalData());
    }

    if (this.$("menuToggle") && this.$("sidebar")) {
      this.$("menuToggle").addEventListener("click", () => this.$("sidebar").classList.toggle("open"));
    }

    document.querySelectorAll(".nav-link").forEach((link) => {
      link.addEventListener("click", () => {
        document.querySelectorAll(".nav-link").forEach((item) => item.classList.remove("active"));
        link.classList.add("active");
        if (this.$("sidebar")) this.$("sidebar").classList.remove("open");
      });
    });

    window.addEventListener("pagehide", () => {
      if (this.refreshTimer) clearInterval(this.refreshTimer);
    });
  }

  setMessage(message, type = "") {
    const el = this.$("apiMessage");
    if (!el) return;
    el.textContent = message;
    el.className = `api-message ${type}`.trim();
  }

  setConnection(connected, label) {
    if (this.$("connectionStatus")) this.$("connectionStatus").textContent = label;
    if (this.$("connectionDot")) this.$("connectionDot").classList.toggle("connected", connected);
  }

  setRefreshButtonState(loading) {
    const btn = this.$("topRefresh");
    if (!btn) return;
    btn.disabled = loading;
    btn.innerHTML = loading
      ? '<i data-lucide="loader-circle"></i><span>Refreshing</span>'
      : '<i data-lucide="refresh-cw"></i><span>Refresh</span>';
    if (window.lucide) lucide.createIcons();
  }

  async activateApi(keyOverride = null) {
    const input = this.$("apiKey");
    const key = (typeof keyOverride === "string" ? keyOverride : input?.value || "").trim();
    if (!key) {
      this.setMessage("Please enter your OpenWeather API key.", "error");
      return;
    }

    this.api.setKey(key);
    if (input) input.value = key;

    const activateBtn = this.$("activateButton");
    if (activateBtn) {
      activateBtn.disabled = true;
      activateBtn.textContent = "Testing...";
    }

    try {
      await this.api.getWeather(this.samplePoints[0].lat, this.samplePoints[0].lon);
      this.setConnection(true, "Connected");
      this.setMessage("API connection successful. Loading regional data...", "success");
      await this.loadRegionalData();

      if (this.refreshTimer) clearInterval(this.refreshTimer);
      this.refreshTimer = setInterval(() => this.loadRegionalData(), this.REFRESH_INTERVAL);
    } catch (error) {
      this.api.clearKey();
      this.setConnection(false, "Not connected");
      this.setMessage(`Connection failed: ${error.message}`, "error");
      if (this.refreshTimer) clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    } finally {
      if (activateBtn) {
        activateBtn.disabled = false;
        activateBtn.textContent = "Connect";
      }
    }
  }

  clearApiKey() {
    this.api.clearKey();
    if (this.$("apiKey")) this.$("apiKey").value = "";
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = null;

    this.setConnection(false, "Not connected");
    this.setMessage("API key cleared from session.", "success");

    if (this.$("regionalAQI")) this.$("regionalAQI").textContent = "--";
    if (this.$("regionalStatus")) this.$("regionalStatus").textContent = "No readings yet";
    if (this.$("averageTemp")) this.$("averageTemp").textContent = "--";
    if (this.$("averageHumidity")) this.$("averageHumidity").textContent = "--";
    if (this.$("successfulSamples")) this.$("successfulSamples").textContent = `0/${this.samplePoints.length}`;
    if (this.$("coverageFoot")) this.$("coverageFoot").textContent = `${this.samplePoints.length} configured sample points`;
    if (this.$("updatedLabel")) this.$("updatedLabel").textContent = "Waiting for first update";

    this.mapController.clearSampleMarkers();
    this.mapController.clearSelectionOverlay();
    this.selectedLocation = null;
    this.resetDetailsPanel();
  }

  async loadRegionalData() {
    if (!this.api.hasKey()) {
      this.setMessage("Enter and connect your OpenWeather API key first.", "error");
      return;
    }
    if (this.isRefreshing) return;
    this.isRefreshing = true;
    this.setRefreshButtonState(true);

    try {
      this.setMessage("Retrieving regional observations...", "");
      const results = await Promise.all(
        this.samplePoints.map(async (point) => {
          const result = { ...point, air: null, weather: null };
          const [airRes, weatherRes] = await Promise.allSettled([
            this.api.getAirQuality(point.lat, point.lon),
            this.api.getWeather(point.lat, point.lon)
          ]);
          if (airRes.status === "fulfilled") result.air = airRes.value;
          if (weatherRes.status === "fulfilled") result.weather = weatherRes.value;
          return result;
        })
      );

      this.updateRegionalCards(results);
      this.mapController.renderSampleMarkers(results);

      const goodAir = results.filter((s) => s.air).length;
      const goodWeather = results.filter((s) => s.weather).length;

      if (goodAir || goodWeather) {
        this.setConnection(true, "Connected");
        this.setMessage(`Update complete: ${goodAir} air-quality and ${goodWeather} weather responses received.`, "success");
      } else {
        this.setConnection(false, "No data");
        this.setMessage("The API connected, but no sample readings were returned.", "error");
      }

      if (this.selectedLocation) {
        await this.selectLocation(
          this.selectedLocation.name,
          this.selectedLocation.lat,
          this.selectedLocation.lon,
          false
        );
      }
    } catch (error) {
      this.setConnection(false, "Connection issue");
      this.setMessage(error.message, "error");
    } finally {
      this.isRefreshing = false;
      this.setRefreshButtonState(false);
    }
  }

  updateRegionalCards(samples) {
    const aqiValues = samples.map((s) => s.air?.main?.aqi).filter((v) => Number.isInteger(v) && v >= 1 && v <= 5);
    const temperatures = samples.map((s) => s.weather?.main?.temp).filter(Number.isFinite);
    const humidities = samples.map((s) => s.weather?.main?.humidity).filter(Number.isFinite);

    const sortedAqi = [...aqiValues].sort((a, b) => a - b);
    const medianAqi = sortedAqi.length ? sortedAqi[Math.floor(sortedAqi.length / 2)] : null;
    const status = PollutionIndicator.fromAQI(medianAqi);

    const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

    if (this.$("regionalAQI")) this.$("regionalAQI").textContent = medianAqi ? `${medianAqi}/5` : "--";
    if (this.$("regionalStatus")) this.$("regionalStatus").textContent = medianAqi ? `${status.name} (${status.tier}) · median` : "No readings yet";
    if (this.$("averageTemp")) this.$("averageTemp").textContent = avg(temperatures) == null ? "--" : `${avg(temperatures).toFixed(1)}°C`;
    if (this.$("averageHumidity")) this.$("averageHumidity").textContent = avg(humidities) == null ? "--" : `${Math.round(avg(humidities))}%`;
    if (this.$("successfulSamples")) this.$("successfulSamples").textContent = `${aqiValues.length}/${this.samplePoints.length}`;
    if (this.$("coverageFoot")) this.$("coverageFoot").textContent = `${temperatures.length} weather responses received`;
    if (this.$("updatedLabel")) this.$("updatedLabel").textContent = `Updated ${new Date().toLocaleTimeString()}`;
  }

  async selectLocation(name, lat, lon, moveMap = true) {
    if (!this.api.hasKey()) {
      this.setMessage("Connect your API key in the API connection section below before selecting a location.", "error");
      const settingsEl = this.$("settings");
      if (settingsEl) settingsEl.scrollIntoView({ behavior: "smooth" });
      return;
    }

    this.selectedLocation = { name, lat, lon };

    if (this.$("selectedName")) this.$("selectedName").textContent = name;
    if (this.$("selectedCoordinates")) this.$("selectedCoordinates").textContent = `Latitude ${lat.toFixed(4)} · Longitude ${lon.toFixed(4)}`;
    if (this.$("recommendation")) this.$("recommendation").querySelector("p").textContent = "Loading the latest pollution reading...";
    this.setSelectedStatus(PollutionIndicator.FALLBACK, "Checking...");

    this.mapController.showLoadingPin(name, lat, lon, moveMap);

    try {
      const { air, weather } = await this.api.getLocationEnvironment(lat, lon);
      const aqi = air.main?.aqi;
      const status = PollutionIndicator.fromAQI(aqi);

      this.mapController.showPollutionPin(name, lat, lon, air, weather);

      this.setSelectedStatus(status, `${status.tier} · ${status.name}`);
      if (this.$("detailAQI")) this.$("detailAQI").textContent = Number.isInteger(aqi) ? `${aqi}/5` : "--";
      if (this.$("detailTemp")) this.$("detailTemp").textContent = Number.isFinite(weather.main?.temp) ? `${weather.main.temp.toFixed(1)}°C` : "--";
      if (this.$("detailHumidity")) this.$("detailHumidity").textContent = Number.isFinite(weather.main?.humidity) ? `${weather.main.humidity}%` : "--";
      if (this.$("detailWind")) this.$("detailWind").textContent = Number.isFinite(weather.wind?.speed) ? `${weather.wind.speed} m/s` : "--";
      if (this.$("detailPM25")) this.$("detailPM25").textContent = Number.isFinite(air.components?.pm2_5) ? air.components.pm2_5.toFixed(2) : "--";
      if (this.$("detailPM10")) this.$("detailPM10").textContent = Number.isFinite(air.components?.pm10) ? air.components.pm10.toFixed(2) : "--";

      const description = weather.weather?.[0]?.description || "Weather unavailable";
      if (this.$("weatherDescription")) this.$("weatherDescription").textContent = description.charAt(0).toUpperCase() + description.slice(1);
      if (this.$("recommendation")) this.$("recommendation").querySelector("p").textContent = status.advice;
      if (this.$("observationTime")) {
        this.$("observationTime").textContent = `Air-quality observation: ${this.formatTime(air.dt)} · Weather observation: ${this.formatTime(weather.dt)}`;
      }
    } catch (error) {
      this.setSelectedStatus(PollutionIndicator.FALLBACK, "Unavailable");
      if (this.$("recommendation")) this.$("recommendation").querySelector("p").textContent = `Could not retrieve location details: ${error.message}`;
      if (this.$("observationTime")) this.$("observationTime").textContent = "Observation time: unavailable";
    }
  }

  async searchLocation() {
    const query = this.$("searchInput")?.value.trim() || "";
    const resultsBox = this.$("searchResults");
    if (!resultsBox) return;

    if (!query) {
      resultsBox.classList.remove("show");
      resultsBox.replaceChildren();
      return;
    }
    if (!this.api.hasKey()) {
      this.setMessage("Connect your API key before searching.", "error");
      return;
    }

    const button = this.$("searchButton");
    button.disabled = true;
    button.textContent = "Searching...";
    resultsBox.replaceChildren();
    resultsBox.classList.add("show");

    try {
      const results = await this.api.geocode(query, 5);
      if (!results.length) {
        resultsBox.textContent = "No matching location found.";
        return;
      }
      results.forEach((place) => {
        const item = document.createElement("button");
        item.type = "button";
        const title = document.createElement("strong");
        title.textContent = place.name;
        const detail = document.createElement("small");
        detail.textContent = [place.state, place.country].filter(Boolean).join(", ");
        item.append(title, detail);
        item.addEventListener("click", () => {
          resultsBox.classList.remove("show");
          this.selectLocation(place.name, place.lat, place.lon, true);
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

  locateUser() {
    if (!this.api.hasKey()) return this.setMessage("Connect your API key first.", "error");
    if (!navigator.geolocation) return this.setMessage("Geolocation is not supported by this browser.", "error");

    const button = this.$("locationButton");
    button.disabled = true;
    button.textContent = "Locating...";

    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.selectLocation("My current location", position.coords.latitude, position.coords.longitude, true);
        button.disabled = false;
        button.innerHTML = '<i data-lucide="locate-fixed"></i> My location';
        if (window.lucide) lucide.createIcons();
      },
      (error) => {
        this.setMessage(error.code === 1 ? "Location permission was denied." : "Could not retrieve your location.", "error");
        button.disabled = false;
        button.innerHTML = '<i data-lucide="locate-fixed"></i> My location';
        if (window.lucide) lucide.createIcons();
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  }

  setSelectedStatus(status, customLabel = null) {
    const chip = this.$("selectedStatus");
    if (!chip) return;
    chip.textContent = customLabel || status.name;
    chip.className = `status-chip ${status.css}`;
  }

  resetDetailsPanel() {
    if (this.$("selectedName")) this.$("selectedName").textContent = "Click any place on the map";
    if (this.$("selectedCoordinates")) this.$("selectedCoordinates").textContent = "Location coordinates will appear here.";
    if (this.$("detailAQI")) this.$("detailAQI").textContent = "--";
    if (this.$("detailTemp")) this.$("detailTemp").textContent = "--";
    if (this.$("detailHumidity")) this.$("detailHumidity").textContent = "--";
    if (this.$("detailWind")) this.$("detailWind").textContent = "--";
    if (this.$("detailPM25")) this.$("detailPM25").textContent = "--";
    if (this.$("detailPM10")) this.$("detailPM10").textContent = "--";
    if (this.$("weatherDescription")) this.$("weatherDescription").textContent = "Weather unavailable";
    if (this.$("observationTime")) this.$("observationTime").textContent = "Observation time: --";
    this.setSelectedStatus(PollutionIndicator.FALLBACK, "No location selected");
    if (this.$("recommendation")) {
      this.$("recommendation").querySelector("p").textContent = "Connect your OpenWeather API key below and click anywhere on the map to inspect air pollution levels.";
    }
  }

  formatTime(timestamp) {
    return timestamp ? new Date(timestamp * 1000).toLocaleString() : "Unavailable";
  }
}

// Bootstrap application
document.addEventListener("DOMContentLoaded", () => {
  const app = new GinhawaApp();
  app.init();
});