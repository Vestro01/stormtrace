// ===== STATE =====
let allAlerts = [];
let filteredAlerts = [];
let activeFilter = "all";
let currentPage = 1;
const PAGE_SIZE = 15;
let mapInitialized = false;
let map, alertMarkers, hailLayer;

// ===== UTILS =====
function getAlertClass(event = "") {
  const e = event.toLowerCase();
  if (e.includes("tornado"))                        return { cls: "type-tornado",  label: "Tornado" };
  if (e.includes("hail"))                           return { cls: "type-hail",     label: "Hail" };
  if (e.includes("thunderstorm"))                   return { cls: "type-thunder",  label: "Thunderstorm" };
  if (e.includes("flood"))                          return { cls: "type-flood",    label: "Flood" };
  if (e.includes("winter") || e.includes("snow") || e.includes("ice")) return { cls: "type-winter", label: "Winter Storm" };
  if (e.includes("wind"))                           return { cls: "type-wind",     label: "Wind" };
  return { cls: "type-other", label: event || "Alert" };
}

function getMarkerColor(cls) {
  const map = { "type-tornado":"#7c3aed","type-hail":"#0284c7","type-thunder":"#d97706","type-flood":"#0891b2","type-winter":"#6366f1","type-wind":"#16a34a","type-other":"#64748b" };
  return map[cls] || "#64748b";
}

function getLeadPossibility(alert) {
  const p = alert.properties;
  const sev = (p.severity || "").toLowerCase();
  const urg = (p.urgency || "").toLowerCase();
  const event = (p.event || "").toLowerCase();
  if (event.includes("tornado") || sev === "extreme" || urg === "immediate") return "HIGH";
  if (sev === "severe" || urg === "expected") return "MEDIUM";
  if (sev === "moderate" || urg === "future") return "LOW";
  return null;
}

function formatTimeAgo(iso) {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function formatDate(iso) {
  if (!iso) return "N/A";
  return new Date(iso).toLocaleString("en-US", { month:"short", day:"numeric", hour:"2-digit", minute:"2-digit" });
}

function getStatusBadge(alert) {
  const expires = alert.properties.expires;
  if (!expires) return { cls: "status-active", label: "ACTIVE" };
  return new Date(expires) < new Date()
    ? { cls: "status-closed", label: "CLOSED" }
    : { cls: "status-active", label: "ACTIVE" };
}

function getAreaShort(areaDesc = "") {
  return areaDesc.split(";")[0].trim().slice(0, 40) + (areaDesc.split(";")[0].trim().length > 40 ? "…" : "");
}

function extractState(areaDesc = "") {
  const parts = areaDesc.split(",");
  return parts[parts.length - 1]?.trim().split(" ")[0] || "—";
}

// ===== FETCH =====
async function fetchAlerts() {
  const btn = document.getElementById("btn-refresh");
  btn.classList.add("spinning");
  try {
    const res = await fetch(CONFIG.NOAA_ALERTS_URL, {
      headers: { "User-Agent": "StormTraceApp/1.0" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    allAlerts = data.features || [];
    applyFilters();
  } catch (err) {
    console.error(err);
    document.getElementById("alerts-tbody").innerHTML = `
      <tr class="empty-row"><td colspan="9">⚠️ Could not load alerts: ${err.message}</td></tr>`;
    document.getElementById("total-count").textContent = "Error";
  } finally {
    btn.classList.remove("spinning");
  }
}

// ===== FILTER + RENDER =====
function applyFilters() {
  const search = document.getElementById("search-input").value.toLowerCase();
  filteredAlerts = allAlerts.filter((f) => {
    const p = f.properties;
    const event = (p.event || "").toLowerCase();
    const area = (p.areaDesc || "").toLowerCase();
    const matchFilter = activeFilter === "all" || event.includes(activeFilter.toLowerCase());
    const matchSearch = !search || event.includes(search) || area.includes(search) || (p.senderName || "").toLowerCase().includes(search);
    return matchFilter && matchSearch;
  });
  currentPage = 1;
  document.getElementById("total-count").textContent = `${filteredAlerts.length} total`;
  renderTable();
  updatePagination();
}

function renderTable() {
  const tbody = document.getElementById("alerts-tbody");
  const start = (currentPage - 1) * PAGE_SIZE;
  const page = filteredAlerts.slice(start, start + PAGE_SIZE);

  if (page.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="9">No alerts match your filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = page.map((f, i) => {
    const p = f.properties;
    const { cls, label } = getAlertClass(p.event);
    const status = getStatusBadge(f);
    const lead = getLeadPossibility(f);
    const area = getAreaShort(p.areaDesc || "");
    const state = extractState(p.areaDesc || "");
    const agency = (p.senderName || "—").replace(" Weather Forecast Office", " WFO");
    const timeAgo = formatTimeAgo(p.effective);
    const date = formatDate(p.effective);
    const sev = (p.severity || "—");

    const leadHtml = lead
      ? `<span class="lead-badge lead-${lead.toLowerCase()}">${lead}</span>`
      : `<span style="color:#94a3b8">—</span>`;

    return `
    <tr onclick="openModal(${allAlerts.indexOf(f)})">
      <td><span class="type-badge ${cls}">${label}</span></td>
      <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${area}</td>
      <td>${state}</td>
      <td style="color:var(--text-muted);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${agency}</td>
      <td>
        <div style="font-weight:500">${timeAgo}</div>
        <div style="font-size:11px;color:var(--text-muted)">${date}</div>
      </td>
      <td><span class="status-badge ${status.cls}">${status.label}</span></td>
      <td style="color:var(--text-muted)">${sev}</td>
      <td>${leadHtml}</td>
      <td><span class="not-recorded">Not recorded</span></td>
    </tr>`;
  }).join("");
}

function updatePagination() {
  const total = Math.ceil(filteredAlerts.length / PAGE_SIZE) || 1;
  document.getElementById("page-info").textContent = `Page ${currentPage} of ${total}`;
  document.getElementById("btn-prev").disabled = currentPage === 1;
  document.getElementById("btn-next").disabled = currentPage >= total;
}

// ===== PAGINATION =====
document.getElementById("btn-prev").addEventListener("click", () => { currentPage--; renderTable(); updatePagination(); window.scrollTo(0,0); });
document.getElementById("btn-next").addEventListener("click", () => { currentPage++; renderTable(); updatePagination(); window.scrollTo(0,0); });

// ===== FILTER PILLS =====
document.querySelectorAll(".pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFilter = btn.dataset.filter;
    applyFilters();
  });
});

// ===== SEARCH =====
document.getElementById("search-input").addEventListener("input", applyFilters);

// ===== REFRESH =====
document.getElementById("btn-refresh").addEventListener("click", fetchAlerts);

// ===== CLEAR DATA =====
document.getElementById("btn-clear").addEventListener("click", () => {
  if (confirm("Clear all displayed data?")) {
    allAlerts = [];
    filteredAlerts = [];
    document.getElementById("alerts-tbody").innerHTML = `<tr class="empty-row"><td colspan="9">Data cleared. Click Refresh to reload.</td></tr>`;
    document.getElementById("total-count").textContent = "0 total";
    updatePagination();
  }
});

// ===== VIEW TOGGLE =====
document.getElementById("btn-list-view").addEventListener("click", () => {
  document.getElementById("btn-list-view").classList.add("active");
  document.getElementById("btn-map-view").classList.remove("active");
  document.getElementById("list-view").classList.remove("hidden");
  document.getElementById("map-view").classList.add("hidden");
});

document.getElementById("btn-map-view").addEventListener("click", () => {
  document.getElementById("btn-map-view").classList.add("active");
  document.getElementById("btn-list-view").classList.remove("active");
  document.getElementById("map-view").classList.remove("hidden");
  document.getElementById("list-view").classList.add("hidden");
  if (!mapInitialized) initMap();
});

// ===== MAP =====
function initMap() {
  mapInitialized = true;
  map = L.map("map", { center: CONFIG.MAP_CENTER, zoom: CONFIG.MAP_ZOOM, zoomControl: false });
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap contributors", maxZoom: 19,
  }).addTo(map);
  L.control.zoom({ position: "bottomleft" }).addTo(map);
  alertMarkers = L.layerGroup().addTo(map);
  hailLayer = L.layerGroup();
  plotMarkers(allAlerts);

  document.getElementById("btn-alerts-layer").addEventListener("click", function () {
    this.classList.toggle("active");
    this.classList.contains("active") ? alertMarkers.addTo(map) : map.removeLayer(alertMarkers);
  });
  document.getElementById("btn-hail-layer").addEventListener("click", function () {
    this.classList.toggle("active");
    if (this.classList.contains("active")) { addDemoHailLayer(); hailLayer.addTo(map); }
    else map.removeLayer(hailLayer);
  });
  document.getElementById("btn-radar-layer").addEventListener("click", function () {
    this.classList.toggle("active");
    if (this.classList.contains("active")) {
      L.tileLayer("https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png", { opacity: 0.6 }).addTo(map);
    }
  });
  document.getElementById("location-btn").addEventListener("click", geocode);
  document.getElementById("location-input").addEventListener("keydown", (e) => { if (e.key === "Enter") geocode(); });
}

function plotMarkers(alerts) {
  if (!alertMarkers) return;
  alertMarkers.clearLayers();
  alerts.forEach((f, idx) => {
    const geo = f.geometry;
    if (!geo) return;
    let latlng = null;
    if (geo.type === "Point") latlng = [geo.coordinates[1], geo.coordinates[0]];
    else if (geo.type === "Polygon") {
      const c = geo.coordinates[0];
      latlng = [c.reduce((s,x)=>s+x[1],0)/c.length, c.reduce((s,x)=>s+x[0],0)/c.length];
    } else if (geo.type === "MultiPolygon") {
      const c = geo.coordinates[0][0];
      latlng = [c.reduce((s,x)=>s+x[1],0)/c.length, c.reduce((s,x)=>s+x[0],0)/c.length];
    }
    if (!latlng) return;
    const { cls } = getAlertClass(f.properties.event);
    const color = getMarkerColor(cls);
    const icon = L.divIcon({
      className: "",
      html: `<div style="width:13px;height:13px;background:${color};border:2px solid #fff;border-radius:50%;box-shadow:0 0 6px ${color}88"></div>`,
      iconSize: [13,13], iconAnchor: [6,6],
    });
    const marker = L.marker(latlng, { icon });
    marker.bindPopup(`<strong>${f.properties.event || "Alert"}</strong><br>${getAreaShort(f.properties.areaDesc)}<br><small>${formatDate(f.properties.effective)}</small>`);
    marker.on("click", () => openModal(idx));
    alertMarkers.addLayer(marker);
  });
}

function addDemoHailLayer() {
  hailLayer.clearLayers();
  [{ lat:35.5,lng:-97.5,size:2.5 },{ lat:37.2,lng:-95.8,size:1.2 },{ lat:33.8,lng:-101.2,size:3.2 },{ lat:40.1,lng:-96.3,size:0.8 },{ lat:38.9,lng:-94.6,size:1.8 }].forEach(({lat,lng,size}) => {
    const color = size>3?"#991b1b":size>2?"#dc2626":size>1?"#f97316":"#fef08a";
    L.circle([lat,lng],{ radius:size*15000, color, fillColor:color, fillOpacity:0.3, weight:1 }).bindPopup(`<strong>Hail: ${size}"</strong>`).addTo(hailLayer);
  });
}

async function geocode() {
  const q = document.getElementById("location-input").value.trim();
  if (!q) return;
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1`);
    const data = await res.json();
    if (data.length) map.setView([parseFloat(data[0].lat), parseFloat(data[0].lon)], 9);
    else alert("Location not found.");
  } catch { alert("Geocoding error."); }
}

// ===== MODAL =====
function openModal(idx) {
  const f = allAlerts[idx];
  if (!f) return;
  const p = f.properties;
  const { cls, label } = getAlertClass(p.event);
  const lead = getLeadPossibility(f);
  const status = getStatusBadge(f);

  document.getElementById("modal-title").innerHTML = `<span class="type-badge ${cls}" style="margin-right:8px">${label}</span>${p.event || "Alert"}`;
  document.getElementById("modal-body").innerHTML = `
    <div class="modal-meta-grid">
      <div class="modal-meta-item"><div class="modal-meta-label">Area</div><div class="modal-meta-value">${getAreaShort(p.areaDesc)}</div></div>
      <div class="modal-meta-item"><div class="modal-meta-label">Agency</div><div class="modal-meta-value">${p.senderName || "—"}</div></div>
      <div class="modal-meta-item"><div class="modal-meta-label">Effective</div><div class="modal-meta-value">${formatDate(p.effective)}</div></div>
      <div class="modal-meta-item"><div class="modal-meta-label">Expires</div><div class="modal-meta-value">${formatDate(p.expires)}</div></div>
      <div class="modal-meta-item"><div class="modal-meta-label">Status</div><div class="modal-meta-value"><span class="status-badge ${status.cls}">${status.label}</span></div></div>
      <div class="modal-meta-item"><div class="modal-meta-label">Lead Possibility</div><div class="modal-meta-value">${lead ? `<span class="lead-badge lead-${lead.toLowerCase()}">${lead}</span>` : "—"}</div></div>
    </div>
    <div class="modal-description">${p.description || "No description available."}</div>
  `;
  document.getElementById("modal-overlay").classList.add("open");
}

document.getElementById("modal-close").addEventListener("click", () => document.getElementById("modal-overlay").classList.remove("open"));
document.getElementById("modal-overlay").addEventListener("click", (e) => { if (e.target.id === "modal-overlay") document.getElementById("modal-overlay").classList.remove("open"); });

// ===== INIT =====
fetchAlerts();
setInterval(fetchAlerts, 5 * 60 * 1000);
