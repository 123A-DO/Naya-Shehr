import { CATEGORY_ICONS, GtaCityMap, STATUS_COLORS } from "/gta-map.js";

const CASE_STATUSES = [
  "Reported",
  "Verified",
  "Sent",
  "Acknowledged",
  "Resolved",
  "Confirmed",
];

const state = {
  username: localStorage.getItem("naya_shehr_user") || "hamza_wah",
  profile: null,
  leaderboard: [],
  cases: [],
  drives: [],
  presets: [],
  selectedFile: null,
  gps: { lat: 33.7678, lon: 72.7438, source: "preset" },
  draftAnalysis: null,
  activeProfileSubtab: "leaderboard",
  listMode: false,
};

const $ = (sel) => document.querySelector(sel);

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toast(msg, isError = false) {
  const stack = $("#toastStack");
  const el = document.createElement("div");
  el.className = `toast ${isError ? "error" : ""}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

const gtaMap = new GtaCityMap($("#gtaCanvas"), {
  onSelectCase: (caseItem, distMeters) => showPinSummary(caseItem, distMeters),
  onSectorChange: (sector) => {
    const tag = $("#gtaSectorTag");
    if (tag && tag.textContent !== `📍 ${sector}`) {
      tag.textContent = `📍 ${sector}`;
    }
    const hudDist = $("#hudDistrictTag");
    if (hudDist) hudDist.textContent = sector;
  },
});

function showPinSummary(c, distMeters) {
  const card = $("#pinSummaryCard");
  const color = STATUS_COLORS[c.status] || "#f59e0b";
  card.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
      <div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:4px;">
          <span class="badge-pill" style="border-color:${color};color:${color};">${c.status}</span>
          <span class="badge-pill">${CATEGORY_ICONS[c.category] || "📌"} ${c.category.replace("_", " ")}</span>
          <span class="badge-pill">👥 ${c.report_count} report${c.report_count > 1 ? "s" : ""}</span>
          ${c.is_seeded ? `<span class="badge-pill badge-seeded">Demo Seed</span>` : ""}
        </div>
        <div class="strong-text">#${c.id} · ${escapeHtml(c.address)}</div>
        <p class="muted-text" style="margin-top:3px;">${escapeHtml(c.description.slice(0, 105))}${c.description.length > 105 ? "..." : ""}</p>
        <div class="muted-text" style="font-size:11px;margin-top:4px;color:var(--cyan);">🚶 ~${distMeters}m away on city grid</div>
      </div>
      <button class="btn-close sm" id="closePinSummaryBtn">✕</button>
    </div>
    <div class="action-row" style="margin-top:9px;">
      <button class="btn-primary" id="summaryOpenCaseBtn">Open Case</button>
      <button class="btn-secondary" id="summaryWalkHereBtn">🚶 Walk Here</button>
    </div>
  `;
  card.classList.remove("hidden");

  $("#closePinSummaryBtn").onclick = () => card.classList.add("hidden");
  $("#summaryOpenCaseBtn").onclick = () => openCaseModal(c.id);
  $("#summaryWalkHereBtn").onclick = () => {
    gtaMap.walkToCase(c.id);
    card.classList.add("hidden");
  };
}

document.querySelectorAll(".nav-btn, .rail-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

$("#hudUserBtn").addEventListener("click", () => switchTab("profile"));
$("#adminShortcutBtn").addEventListener("click", () => switchTab("admin"));
$("#dashOpenMapBtn").addEventListener("click", () => switchTab("map"));
$("#dashGoReportBtn").addEventListener("click", () => switchTab("report"));
$("#dashViewRanksBtn").addEventListener("click", () => switchTab("profile"));

function switchTab(tabName) {
  document.querySelectorAll(".nav-btn, .rail-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabName}`);
  });
  $("#notifDrawer").classList.add("hidden");

  if (tabName === "map") {
    setTimeout(() => gtaMap.resize(), 45);
  } else if (tabName === "drives") {
    loadDrives();
  } else if (tabName === "profile") {
    refreshProfileAndSubtab();
  } else if (tabName === "admin") {
    renderAdminCases();
  } else if (tabName === "dashboard") {
    renderDashboard();
  }
}

$("#notifToggleBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  $("#notifDrawer").classList.toggle("hidden");
});
$("#closeNotifBtn").addEventListener("click", () => {
  $("#notifDrawer").classList.add("hidden");
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".notif-anchor")) {
    $("#notifDrawer").classList.add("hidden");
  }
});

document.querySelectorAll(".dpad-btn[data-dir]").forEach((btn) => {
  const dir = btn.dataset.dir;
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    gtaMap.setDpadDirection(dir);
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => {
    btn.addEventListener(ev, () => gtaMap.setDpadDirection(null));
  });
});

$("#dpadInspectBtn").addEventListener("click", () => {
  const near = gtaMap.getNearestPin(115);
  if (near) {
    showPinSummary(near.pin.caseItem, near.distMeters);
  } else {
    toast("Walk closer to a glowing beacon (or tap any pin directly)!");
  }
});

$("#centerPlayerBtn").addEventListener("click", () => gtaMap.centerOnPlayer());

$("#toggleMapModeBtn").addEventListener("click", () => {
  state.listMode = !state.listMode;
  $("#gtaWorldWrap").classList.toggle("hidden", state.listMode);
  $("#mapSideInspector").classList.toggle("hidden", state.listMode);
  $("#caseListView").classList.toggle("hidden", !state.listMode);
  $("#toggleMapModeBtn").textContent = state.listMode ? "🎮 GTA Map" : "📋 List";
  if (!state.listMode) setTimeout(() => gtaMap.resize(), 45);
});

async function loginUser(username) {
  const [profileData, lbData] = await Promise.all([
    apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    }),
    apiFetch("/api/leaderboard"),
  ]);
  state.username = profileData.user.username;
  state.profile = profileData;
  state.leaderboard = lbData.leaderboard || [];
  localStorage.setItem("naya_shehr_user", state.username);
  updateHud();
  renderNotifications();
  renderDashboard();
  return profileData;
}

function getUserRank() {
  const match = state.leaderboard.find(
    (u) => u.username.toLowerCase() === state.username.toLowerCase()
  );
  return match ? match.rank : "-";
}

function updateHud() {
  if (!state.profile) return;
  const { user, totalPoints, level } = state.profile;
  const rank = getUserRank();
  $("#hudUsername").textContent = user.username;
  $("#hudRankTag").textContent = `#${rank}`;
  $("#hudLevel").textContent = `LV ${level.level} · ${level.name}`;
  $("#hudPoints").textContent = `${totalPoints} PTS`;
  $("#hudXpFill").style.width = `${level.progressPct}%`;
  $("#usernameInput").value = user.username;

  gtaMap.setPlayerInfo({ username: user.username, level: level.level });
}

function renderNotifications() {
  const events = state.profile?.pointEvents || [];
  const badges = state.profile?.badges || [];
  const items = [];

  for (const b of badges.slice(0, 3)) {
    items.push(`
      <div class="notif-item" style="border-color:rgba(34,211,238,0.4);">
        <strong>${b.badge_icon} Badge Unlocked: ${escapeHtml(b.badge_name)}</strong>
        <div class="muted-text" style="font-size:11px;">${escapeHtml(b.description)}</div>
      </div>
    `);
  }
  for (const ev of events.slice(0, 6)) {
    items.push(`
      <div class="notif-item">
        <div style="display:flex;justify-content:space-between;gap:6px;">
          <strong>${escapeHtml(ev.description)}</strong>
          <span style="color:var(--teal);font-weight:700;">+${ev.points}</span>
        </div>
        <div class="muted-text" style="font-size:10px;">${escapeHtml(ev.created_at)}</div>
      </div>
    `);
  }

  $("#notifCountBadge").textContent = String(Math.min(9, events.length + badges.length));
  $("#notifList").innerHTML = items.length
    ? items.join("")
    : `<div class="muted-text">No activity yet — file a verified report or join a mission!</div>`;
}

function renderDashboard() {
  if (!state.profile) return;
  const p = state.profile;
  const rank = getUserRank();
  const activeCases = state.cases.filter((c) => c.status !== "Confirmed");
  const openDrives = state.drives.filter((d) => d.status === "open");

  $("#hudActiveCasesCount").textContent = `${activeCases.length} ACTIVE CASES`;
  $("#hudOpenDrivesCount").textContent = `${openDrives.length} CLEANUP MISSIONS`;

  const nextRewardText = p.level.nextMin
    ? `${p.level.nextMin - p.totalPoints} PTS to ${p.level.nextName}`
    : "MAX RANK ACHIEVED";

  $("#dashHeroCard").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
      <div style="display:flex;align-items:center;gap:14px;">
        <div class="hud-avatar" style="width:56px;height:56px;font-size:28px;border-radius:15px;">🧑‍🚀</div>
        <div>
          <div class="eyebrow">OPERATIVE PROFILE · RANK #${rank}</div>
          <div style="font-family:'Orbitron',sans-serif;font-size:21px;font-weight:800;">${escapeHtml(p.user.username)}</div>
          <div class="muted-text">Level ${p.level.level} · <strong style="color:var(--cyan);">${escapeHtml(p.level.name)}</strong></div>
        </div>
      </div>
      <div style="display:flex;gap:18px;align-items:center;">
        <div style="text-align:right;">
          <div style="font-family:'Orbitron',sans-serif;font-size:26px;font-weight:800;color:var(--cyan);">${p.totalPoints}</div>
          <div class="small-label">VERIFIED PTS</div>
        </div>
        <div style="text-align:right;">
          <div style="font-family:'Orbitron',sans-serif;font-size:26px;font-weight:800;color:var(--purple);">${p.badges.length}</div>
          <div class="small-label">BADGES</div>
        </div>
      </div>
    </div>

    <div>
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
        <span class="small-label">Rewards Progression</span>
        <span style="color:var(--teal);font-weight:700;">${escapeHtml(nextRewardText)} (${p.level.progressPct}%)</span>
      </div>
      <div class="hud-xp-track" style="height:10px;">
        <div class="hud-xp-fill" style="width:${p.level.progressPct}%"></div>
      </div>
    </div>

    <div class="badges-grid">
      ${
        p.badges.length
          ? p.badges
              .map(
                (b) =>
                  `<div class="badge-tile"><div>${b.badge_icon} <strong>${escapeHtml(b.badge_name)}</strong></div><div class="muted-text" style="font-size:11px;">${escapeHtml(b.description)}</div></div>`
              )
              .join("")
          : `<div class="muted-text">Complete your first civic report or cleanup mission to unlock badges!</div>`
      }
    </div>
  `;

  const firstOpenDrive = openDrives[0];
  const firstUnconfirmed = activeCases[0];
  const firstCommunityNoDrive = activeCases.find((c) => c.fix_type === "community");

  const missions = [
    {
      icon: "📸",
      title: "AI Field Scan",
      reward: "+20 PTS",
      desc: "Photograph any civic issue. Gemini 4 Hydrogen auto-tags & drafts Urdu/English complaints.",
      cta: "Launch Scanner",
      action: () => switchTab("report"),
    },
    {
      icon: "🧹",
      title: firstOpenDrive ? firstOpenDrive.title.replace("[Seeded Demo] ", "") : "Community Cleanup",
      reward: "+25 / +35 PTS",
      desc: firstOpenDrive
        ? `Meet at ${firstOpenDrive.meet_point} (${firstOpenDrive.volunteers.length} volunteers joined).`
        : "Organize or join a low-risk safai drive and verify completion.",
      cta: firstOpenDrive ? "Join Mission" : "View Missions",
      action: () => (firstOpenDrive ? openCaseModal(firstOpenDrive.case_id) : switchTab("drives")),
    },
    {
      icon: "✅",
      title: "Verify Resolution",
      reward: "+40 PTS",
      desc: firstUnconfirmed
        ? `Check #${firstUnconfirmed.id} at ${firstUnconfirmed.address} and upload an after-photo.`
        : "Confirm a fixed issue with a Gemini before/after comparison.",
      cta: firstUnconfirmed ? "Inspect Case" : "Open Map",
      action: () => (firstUnconfirmed ? openCaseModal(firstUnconfirmed.id) : switchTab("map")),
    },
    {
      icon: "👍",
      title: "Patrol & Confirm",
      reward: "+5 PTS",
      desc: firstCommunityNoDrive
        ? `Verify active case #${firstCommunityNoDrive.id} on the ground or walk the GTA grid.`
        : "Walk Wah Cantt & Rawalpindi in City Map to confirm active issues.",
      cta: "Enter City Grid",
      action: () => switchTab("map"),
    },
  ];

  const missionsGrid = $("#dashMissionsGrid");
  missionsGrid.innerHTML = missions
    .map(
      (m, i) => `
    <div class="mission-card" data-mission-idx="${i}">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span style="font-size:22px;">${m.icon}</span>
          <span class="mission-reward-tag">${m.reward}</span>
        </div>
        <div class="strong-text">${escapeHtml(m.title)}</div>
        <p class="muted-text" style="margin-top:4px;">${escapeHtml(m.desc)}</p>
      </div>
      <button type="button" class="btn-chip" style="align-self:flex-start;">${m.cta} →</button>
    </div>
  `
    )
    .join("");

  missionsGrid.querySelectorAll("[data-mission-idx]").forEach((card) => {
    card.onclick = () => missions[Number(card.dataset.missionIdx)].action();
  });

  const prioWrap = $("#dashPriorityCases");
  prioWrap.innerHTML = state.cases.slice(0, 4).map((c) => {
    const color = STATUS_COLORS[c.status] || "#f59e0b";
    return `
      <div class="inspector-item" data-open-case="${c.id}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div class="strong-text">${CATEGORY_ICONS[c.category] || "📌"} #${c.id} · ${escapeHtml(c.address)}</div>
          <span class="badge-pill" style="border-color:${color};color:${color};">${c.status}</span>
        </div>
        <div class="muted-text" style="font-size:12px;margin-top:3px;">
          ${escapeHtml(c.description.slice(0, 78))} · 👥 ${c.report_count} report${c.report_count > 1 ? "s" : ""}
        </div>
      </div>
    `;
  }).join("");
  prioWrap.querySelectorAll("[data-open-case]").forEach((el) => {
    el.onclick = () => openCaseModal(Number(el.dataset.openCase));
  });

  const lbWrap = $("#dashLeaderboardPreview");
  lbWrap.innerHTML = state.leaderboard.slice(0, 5).map((u) => `
    <div class="inspector-item" style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <strong>#${u.rank} ${escapeHtml(u.username)}</strong>
        <div class="muted-text" style="font-size:12px;">LV ${u.level.level} ${escapeHtml(u.level.name)} · ${u.badge_count} badges</div>
      </div>
      <div style="font-family:'Orbitron',sans-serif;font-weight:800;color:var(--cyan);">${u.total_points} PTS</div>
    </div>
  `).join("");
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await loginUser($("#usernameInput").value.trim());
    toast(`Logged in as ${state.username}`);
    refreshProfileAndSubtab();
  } catch (err) {
    toast(err.message, true);
  }
});

document.querySelectorAll(".quick-user-btn").forEach((b) => {
  b.addEventListener("click", async () => {
    try {
      await loginUser(b.dataset.user);
      toast(`Switched to ${state.username}`);
      refreshProfileAndSubtab();
    } catch (err) {
      toast(err.message, true);
    }
  });
});

async function loadCases() {
  const cat = $("#filterCategory").value;
  const st = $("#filterStatus").value;
  const qs = new URLSearchParams({ category: cat, status: st }).toString();
  const data = await apiFetch(`/api/cases?${qs}`);
  state.cases = data.cases;
  gtaMap.setCases(state.cases);
  renderCaseList();
  renderMapSideInspector();
  renderAdminCases();
  renderDashboard();
}

$("#filterCategory").addEventListener("change", loadCases);
$("#filterStatus").addEventListener("change", loadCases);

function renderMapSideInspector() {
  $("#mapCaseCounter").textContent = String(state.cases.length);
  const list = $("#mapSideList");
  if (!state.cases.length) {
    list.innerHTML = `<div class="muted-text">No cases match these filters.</div>`;
    return;
  }
  list.innerHTML = state.cases
    .map((c) => {
      const color = STATUS_COLORS[c.status] || "#f59e0b";
      return `
        <div class="inspector-item" data-side-case="${c.id}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:3px;">
            <span class="badge-pill" style="border-color:${color};color:${color};">${c.status}</span>
            <span class="badge-pill">👥 ${c.report_count}</span>
          </div>
          <div class="strong-text" style="font-size:13px;">${CATEGORY_ICONS[c.category] || "📌"} ${escapeHtml(c.address)}</div>
          <div class="muted-text" style="font-size:11px;margin-top:2px;">${escapeHtml(c.description.slice(0, 62))}...</div>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll("[data-side-case]").forEach((el) => {
    el.onclick = () => {
      const id = Number(el.dataset.sideCase);
      gtaMap.walkToCase(id);
      openCaseModal(id);
    };
  });
}

function renderCaseList() {
  const wrap = $("#caseListView");
  if (!state.cases.length) {
    wrap.innerHTML = `<div class="glass-card"><p class="muted-text">No cases match these filters.</p></div>`;
    return;
  }
  wrap.innerHTML = state.cases
    .map((c) => {
      const color = STATUS_COLORS[c.status] || "#f59e0b";
      return `
      <div class="glass-card" style="cursor:pointer;" data-case-id="${c.id}">
        <div style="display:flex;gap:10px;align-items:center;">
          <img src="${c.photo_url}" alt="Case photo" style="width:68px;height:68px;object-fit:cover;border-radius:10px;border:1px solid var(--border);" />
          <div style="flex:1;min-width:0;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:4px;">
              <span class="badge-pill" style="border-color:${color};color:${color};">${c.status}</span>
              <span class="badge-pill">${CATEGORY_ICONS[c.category] || "📌"} ${c.category.replace("_", " ")}</span>
              <span class="badge-pill">👥 ${c.report_count}</span>
              ${c.is_seeded ? `<span class="badge-pill badge-seeded">Demo Seed</span>` : ""}
            </div>
            <div class="strong-text">${escapeHtml(c.address)}</div>
            <p class="muted-text">${escapeHtml(c.description.slice(0, 85))}</p>
          </div>
        </div>
      </div>`;
    })
    .join("");

  wrap.querySelectorAll("[data-case-id]").forEach((el) => {
    el.addEventListener("click", () => openCaseModal(Number(el.dataset.caseId)));
  });
}

async function loadGeoPresets() {
  const data = await apiFetch("/api/geo/presets");
  state.presets = data.presets || [];
  const sel = $("#landmarkPresetSelect");
  sel.innerHTML =
    `<option value="">-- Pick Wah Cantt / Rawalpindi Landmark --</option>` +
    state.presets
      .map((p, idx) => `<option value="${idx}">${escapeHtml(p.name)}</option>`)
      .join("");
}

$("#landmarkPresetSelect").addEventListener("change", (e) => {
  const idx = e.target.value;
  if (idx === "") return;
  const p = state.presets[Number(idx)];
  if (!p) return;
  state.gps = { lat: p.lat, lon: p.lon, source: "preset" };
  $("#gpsStatusText").textContent = `${p.name} (${p.lat.toFixed(4)}, ${p.lon.toFixed(4)})`;
});

async function detectGps() {
  const el = $("#gpsStatusText");
  if (!navigator.geolocation) {
    el.textContent = "GPS unavailable — pick a Wah/Rawalpindi landmark below.";
    return;
  }
  el.textContent = "Acquiring GPS fix...";
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      state.gps = { lat, lon, source: "gps" };
      try {
        const rev = await apiFetch(`/api/geo/reverse?lat=${lat}&lon=${lon}`);
        el.textContent = `${rev.address} (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
      } catch {
        el.textContent = `GPS ${lat.toFixed(4)}, ${lon.toFixed(4)}`;
      }
    },
    () => {
      el.textContent = `GPS blocked — using preset (${state.gps.lat.toFixed(4)}, ${state.gps.lon.toFixed(4)}). Pick any landmark below.`;
    },
    { enableHighAccuracy: true, timeout: 6000 }
  );
}

$("#detectGpsBtn").addEventListener("click", detectGps);

function handleReportFile(file) {
  if (!file) return;
  state.selectedFile = file;
  state.draftAnalysis = null;
  $("#analysisResultCard").classList.add("hidden");
  $("#reportErrorBox").classList.add("hidden");

  const reader = new FileReader();
  reader.onload = () => {
    $("#reportPhotoPreview").src = reader.result;
    $("#reportPhotoPreviewWrap").classList.remove("hidden");
    $("#analyzeBtn").disabled = false;
  };
  reader.readAsDataURL(file);
}

$("#cameraInput").addEventListener("change", (e) => handleReportFile(e.target.files?.[0]));
$("#uploadInput").addEventListener("change", (e) => handleReportFile(e.target.files?.[0]));

$("#analyzeBtn").addEventListener("click", async () => {
  if (!state.selectedFile) return;
  $("#analyzeLoading").classList.remove("hidden");
  $("#reportErrorBox").classList.add("hidden");
  $("#analysisResultCard").classList.add("hidden");
  $("#analyzeBtn").disabled = true;

  try {
    const fd = new FormData();
    fd.append("photo", state.selectedFile);
    fd.append("latitude", String(state.gps.lat));
    fd.append("longitude", String(state.gps.lon));

    const data = await apiFetch("/api/reports/analyze", { method: "POST", body: fd });
    state.draftAnalysis = data;
    renderAnalysisPreview(data);
  } catch (err) {
    const box = $("#reportErrorBox");
    box.textContent = err.message;
    box.classList.remove("hidden");
  } finally {
    $("#analyzeLoading").classList.add("hidden");
    $("#analyzeBtn").disabled = false;
  }
});

function renderAnalysisPreview(data) {
  const a = data.analysis;
  const confPct = Math.round((a.confidence || 0) * 100);
  $("#analysisBadges").innerHTML = `
    <span class="badge-pill">${CATEGORY_ICONS[a.category] || "📌"} ${a.category.replace("_", " ")}</span>
    <span class="badge-pill">Severity: ${a.severity}</span>
    <span class="badge-pill ${a.fix_type === "authority" ? "badge-hazard" : "badge-community"}">
      ${a.fix_type === "authority" ? "🚨 Authority Only" : "🧹 Community Eligible"}
    </span>
    <span class="badge-pill">AI Confidence: ${confPct}%</span>
  `;

  const dupBox = $("#duplicateWarningBox");
  if (data.duplicateCase) {
    dupBox.textContent = `Duplicate within 50m (${data.duplicateCase.distanceMeters}m): will merge into Case #${data.duplicateCase.id} at ${data.duplicateCase.address} (+5 corroboration pts).`;
    dupBox.classList.remove("hidden");
  } else {
    dupBox.classList.add("hidden");
  }

  const manBox = $("#manualReviewWarningBox");
  if (data.needsManualReview) {
    manBox.textContent = "Low AI confidence — report will be marked 'Reported' for manual confirmation.";
    manBox.classList.remove("hidden");
  } else {
    manBox.classList.add("hidden");
  }

  $("#aiDescriptionText").textContent = a.description;
  $("#aiAuthorityText").textContent = `${data.authority.name} (${data.address})`;
  $("#aiSafetyNoteText").textContent = a.safety_note;
  $("#aiSuppliesTags").innerHTML = (a.suggested_supplies || [])
    .map((s) => `<span class="badge-pill">${escapeHtml(s)}</span>`)
    .join("");

  $("#complaintEnInput").value = a.complaint_en;
  $("#complaintUrInput").value = a.complaint_ur;
  $("#analysisResultCard").classList.remove("hidden");
}

document.querySelectorAll(".seg-btn[data-lang]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn[data-lang]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const isUr = btn.dataset.lang === "ur";
    $("#complaintEnInput").classList.toggle("hidden", isUr);
    $("#complaintUrInput").classList.toggle("hidden", !isUr);
  });
});

$("#submitReportBtn").addEventListener("click", async () => {
  if (!state.draftAnalysis) return;
  const btn = $("#submitReportBtn");
  btn.disabled = true;

  try {
    const d = state.draftAnalysis;
    const a = d.analysis;
    const result = await apiFetch("/api/reports/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: state.username,
        photoUrl: d.photoUrl,
        latitude: d.latitude,
        longitude: d.longitude,
        category: a.category,
        severity: a.severity,
        fix_type: a.fix_type,
        description: a.description,
        complaint_en: $("#complaintEnInput").value,
        complaint_ur: $("#complaintUrInput").value,
        safety_note: a.safety_note,
        suggested_supplies: a.suggested_supplies,
        confidence: a.confidence,
      }),
    });

    const pts = result.reward?.pointsAwarded || 0;
    const badgeMsg = result.reward?.newBadges?.length
      ? ` · Unlocked ${result.reward.newBadges.map((b) => `${b.icon} ${b.name}`).join(", ")}!`
      : "";

    toast(
      result.merged
        ? `Merged into Case #${result.caseItem.id} (${result.distanceMeters}m)! +${pts} PTS${badgeMsg}`
        : `Case #${result.caseItem.id} created! +${pts} PTS${badgeMsg}`
    );

    state.draftAnalysis = null;
    state.selectedFile = null;
    $("#reportPhotoPreviewWrap").classList.add("hidden");
    $("#analysisResultCard").classList.add("hidden");
    $("#analyzeBtn").disabled = true;

    await Promise.all([loginUser(state.username), loadCases()]);
    switchTab("map");
    gtaMap.walkToCase(result.caseItem.id);
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

$("#closeCaseModalBtn").addEventListener("click", () => {
  $("#caseModalBackdrop").classList.add("hidden");
});
$("#caseModalBackdrop").addEventListener("click", (e) => {
  if (e.target === $("#caseModalBackdrop")) {
    $("#caseModalBackdrop").classList.add("hidden");
  }
});

async function openCaseModal(caseId) {
  const modal = $("#caseModalBackdrop");
  const body = $("#caseModalBody");
  modal.classList.remove("hidden");
  body.innerHTML = `<div class="loading-banner"><span class="spinner"></span><span>Loading case #${caseId}...</span></div>`;

  try {
    const data = await apiFetch(
      `/api/cases/${caseId}?username=${encodeURIComponent(state.username)}`
    );
    renderCaseModal(data);
  } catch (err) {
    body.innerHTML = `<div class="error-banner">${escapeHtml(err.message)}</div>`;
  }
}

function renderCaseModal(data) {
  const { caseItem: c, followerCount, isFollowing, drive } = data;
  $("#modalCaseTitle").textContent = `Case #${c.id} · ${c.category.replace("_", " ")}`;

  const statusIdx = CASE_STATUSES.indexOf(c.status);
  const timelineHtml = CASE_STATUSES.map((st, idx) => {
    const cls = idx < statusIdx ? "done" : idx === statusIdx ? "current" : "";
    return `<div class="tl-step ${cls}">${st}</div>`;
  }).join("");

  const mailtoSubject = encodeURIComponent(`Civic Complaint #${c.id}: ${c.category.replace("_", " ")} at ${c.address}`);
  const mailtoBody = encodeURIComponent(`${c.complaint_en}\n\nGPS: ${c.latitude}, ${c.longitude}\nReported via Naya Shehr`);

  let communityHtml = "";
  if (c.fix_type === "community") {
    if (drive) {
      communityHtml = `
        <div class="glass-card" style="background:rgba(6,9,22,0.75);">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>🧹 ${escapeHtml(drive.title)}</strong>
            <span class="badge-pill ${drive.status === "open" ? "badge-community" : ""}">${drive.status.toUpperCase()}</span>
          </div>
          <div class="muted-text">📅 ${escapeHtml(drive.drive_date)} · ⏰ ${escapeHtml(drive.drive_time)}</div>
          <div class="muted-text">📍 Meet: ${escapeHtml(drive.meet_point)}</div>
          <div class="warning-banner">⚠️ Safety: ${escapeHtml(drive.safety_note)}</div>
          <div>
            <div class="small-label">Supplies Checklist</div>
            <div class="tag-list" style="margin-top:4px;">
              ${drive.supplies.map((s) => `<span class="badge-pill">${escapeHtml(s)}</span>`).join("")}
            </div>
          </div>
          <div>
            <div class="small-label">Volunteers (${drive.volunteers.length})</div>
            <div class="tag-list" style="margin-top:4px;">
              ${drive.volunteers
                .map(
                  (v) =>
                    `<span class="badge-pill">${escapeHtml(v.username)}${v.attended ? " ✅" : ""}</span>`
                )
                .join("")}
            </div>
          </div>
          ${
            drive.status === "open"
              ? `<div class="action-row">
                  <button class="btn-primary" id="modalJoinDriveBtn">🙋 I'll help (Join Drive)</button>
                  <label class="btn-accent file-btn">
                    📸 Complete Drive (After Photo)
                    <input type="file" id="modalCompleteDriveInput" accept="image/*" hidden />
                  </label>
                </div>`
              : `<div class="success-banner">✅ Drive completed! ${escapeHtml(drive.verification_note || "")}</div>`
          }
        </div>
      `;
    } else if (c.status !== "Confirmed") {
      communityHtml = `
        <div class="glass-card" style="background:rgba(6,9,22,0.75);">
          <strong>🧹 Organize a Community Cleanup Drive</strong>
          <p class="muted-text">Low-risk ${c.category.replace("_", " ")} case — rally neighbors safely (+10 pts to organize, +25/+35 pts on verified completion)!</p>
          <form id="organizeDriveForm" class="cards-stack">
            <input type="text" name="title" placeholder="Drive title (e.g. Saturday Safai Squad)" value="Cleanup at ${escapeHtml(c.address)}" required />
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <input type="date" name="driveDate" value="2026-12-13" required />
              <input type="time" name="driveTime" value="09:30" required />
            </div>
            <input type="text" name="meetPoint" placeholder="Meet point landmark" value="${escapeHtml(c.address)}" required />
            <button type="submit" class="btn-primary">🧹 Create Cleanup Drive (+10 PTS)</button>
          </form>
        </div>
      `;
    }
  } else {
    communityHtml = `
      <div class="warning-banner">
        🚨 Safety Routing: Hazard / high-severity issue routed strictly to <strong>${escapeHtml(c.authority_name)}</strong>. Never assign volunteers.
      </div>
    `;
  }

  const body = $("#caseModalBody");
  body.innerHTML = `
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      <span class="badge-pill" style="border-color:${STATUS_COLORS[c.status]};color:${STATUS_COLORS[c.status]};">${c.status}</span>
      <span class="badge-pill">Severity: ${c.severity}</span>
      <span class="badge-pill">👥 ${c.report_count} report${c.report_count > 1 ? "s" : ""}</span>
      <span class="badge-pill">✓ ${c.confirm_count} confirm${c.confirm_count === 1 ? "" : "s"}</span>
      ${c.needs_manual_review ? `<span class="badge-pill badge-hazard">Needs Manual Review</span>` : ""}
      ${c.is_seeded ? `<span class="badge-pill badge-seeded">Demo Seed</span>` : ""}
    </div>

    <div class="case-photos-grid">
      <div>
        <div class="small-label" style="margin-bottom:4px;">Before Photo</div>
        <img src="${c.photo_url}" alt="Before photo" />
      </div>
      ${
        c.after_photo_url
          ? `<div><div class="small-label" style="margin-bottom:4px;">After Photo</div><img src="${c.after_photo_url}" alt="After photo" /></div>`
          : ""
      }
    </div>

    <div>
      <div class="small-label">Location &amp; Authority</div>
      <div class="strong-text">${escapeHtml(c.address)}</div>
      <div class="muted-text">${escapeHtml(c.authority_name)}</div>
    </div>

    <div>
      <div class="small-label">Status Timeline</div>
      <div class="timeline">${timelineHtml}</div>
    </div>

    <div>
      <div class="small-label">Description</div>
      <p class="muted-text">${escapeHtml(c.description)}</p>
    </div>

    <div>
      <div class="lang-toggle-row">
        <span class="small-label">Formal Complaint</span>
        <div class="segmented">
          <button type="button" class="seg-btn active" id="modalLangEn">English</button>
          <button type="button" class="seg-btn" id="modalLangUr">اردو</button>
        </div>
      </div>
      <div class="glass-card" style="background:rgba(6,9,22,0.75);padding:11px;">
        <div id="modalComplaintEn" style="font-size:13px;">${escapeHtml(c.complaint_en)}</div>
        <div id="modalComplaintUr" class="urdu-text hidden" dir="rtl">${escapeHtml(c.complaint_ur)}</div>
      </div>
      <div class="action-row" style="margin-top:8px;">
        <button class="btn-chip" id="copyComplaintBtn">📋 Copy Complaint</button>
        <a class="btn-chip" style="text-decoration:none;" href="mailto:${escapeHtml(c.authority_email)}?subject=${mailtoSubject}&body=${mailtoBody}">✉️ Email Authority</a>
      </div>
    </div>

    <div class="action-row">
      <button class="btn-secondary" id="modalFollowBtn">
        ${isFollowing ? "⭐ Following" : "☆ Follow"} (${followerCount})
      </button>
      ${
        c.status !== "Confirmed"
          ? `<button class="btn-secondary" id="modalStillThereBtn">👍 Still there (+5 PTS)</button>
             <label class="btn-primary file-btn">
               ✅ It's fixed (After Photo)
               <input type="file" id="modalResolveInput" accept="image/*" hidden />
             </label>`
          : `<span class="badge-pill badge-community">✅ Verified &amp; Confirmed</span>`
      }
    </div>

    <div id="modalVerifyLoading" class="loading-banner hidden">
      <span class="spinner"></span>
      <span>Gemini 4 Hydrogen is comparing before &amp; after photos...</span>
    </div>
    <div id="modalVerifyFeedback" class="hidden"></div>

    ${communityHtml}
  `;

  $("#modalLangEn").onclick = () => {
    $("#modalLangEn").classList.add("active");
    $("#modalLangUr").classList.remove("active");
    $("#modalComplaintEn").classList.remove("hidden");
    $("#modalComplaintUr").classList.add("hidden");
  };
  $("#modalLangUr").onclick = () => {
    $("#modalLangUr").classList.add("active");
    $("#modalLangEn").classList.remove("active");
    $("#modalComplaintUr").classList.remove("hidden");
    $("#modalComplaintEn").classList.add("hidden");
  };

  $("#copyComplaintBtn").onclick = async () => {
    const isUr = !$("#modalComplaintUr").classList.contains("hidden");
    await navigator.clipboard.writeText(isUr ? c.complaint_ur : c.complaint_en);
    toast("Complaint copied to clipboard!");
  };

  $("#modalFollowBtn").onclick = async () => {
    try {
      const r = await apiFetch(`/api/cases/${c.id}/follow`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: state.username }),
      });
      $("#modalFollowBtn").textContent = `${r.isFollowing ? "⭐ Following" : "☆ Follow"} (${r.followerCount})`;
      toast(r.isFollowing ? "Following case updates" : "Unfollowed case");
    } catch (err) {
      toast(err.message, true);
    }
  };

  const stillBtn = $("#modalStillThereBtn");
  if (stillBtn) {
    stillBtn.onclick = async () => {
      try {
        const r = await apiFetch(`/api/cases/${c.id}/confirm`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: state.username }),
        });
        toast(`Confirmed still there! +${r.reward?.pointsAwarded || 5} PTS`);
        await Promise.all([loginUser(state.username), loadCases()]);
        openCaseModal(c.id);
      } catch (err) {
        toast(err.message, true);
      }
    };
  }

  const resolveInput = $("#modalResolveInput");
  if (resolveInput) {
    resolveInput.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      $("#modalVerifyLoading").classList.remove("hidden");
      $("#modalVerifyFeedback").classList.add("hidden");
      try {
        const fd = new FormData();
        fd.append("username", state.username);
        fd.append("photo", file);
        const r = await apiFetch(`/api/cases/${c.id}/resolve`, { method: "POST", body: fd });
        if (r.pendingManualConfirmation) {
          toast(r.reward?.message || "Queued for manual confirmation!");
        } else {
          toast(`Fix verified by Gemini! +${r.reward?.pointsAwarded || 40} PTS`);
        }
        await Promise.all([loginUser(state.username), loadCases()]);
        openCaseModal(c.id);
      } catch (err) {
        const fb = $("#modalVerifyFeedback");
        fb.className = "error-banner";
        fb.textContent = err.message;
        fb.classList.remove("hidden");
      } finally {
        $("#modalVerifyLoading").classList.add("hidden");
      }
    };
  }

  const orgForm = $("#organizeDriveForm");
  if (orgForm) {
    orgForm.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(orgForm);
      try {
        const r = await apiFetch("/api/drives", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: state.username,
            caseId: c.id,
            title: fd.get("title"),
            driveDate: fd.get("driveDate"),
            driveTime: fd.get("driveTime"),
            meetPoint: fd.get("meetPoint"),
          }),
        });
        toast(`Cleanup drive created! +${r.reward?.pointsAwarded || 10} PTS`);
        await Promise.all([loginUser(state.username), loadCases(), loadDrives()]);
        openCaseModal(c.id);
      } catch (err) {
        toast(err.message, true);
      }
    };
  }

  const joinBtn = $("#modalJoinDriveBtn");
  if (joinBtn && drive) {
    joinBtn.onclick = async () => {
      try {
        const r = await apiFetch(`/api/drives/${drive.id}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: state.username }),
        });
        toast(r.message || "Joined cleanup drive!");
        await Promise.all([loginUser(state.username), loadDrives()]);
        openCaseModal(c.id);
      } catch (err) {
        toast(err.message, true);
      }
    };
  }

  const completeInput = $("#modalCompleteDriveInput");
  if (completeInput && drive) {
    completeInput.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      $("#modalVerifyLoading").classList.remove("hidden");
      try {
        const fd = new FormData();
        fd.append("username", state.username);
        fd.append("photo", file);
        await apiFetch(`/api/drives/${drive.id}/complete`, { method: "POST", body: fd });
        toast("Cleanup drive verified by Gemini! Volunteer points awarded!");
        await Promise.all([loginUser(state.username), loadCases(), loadDrives()]);
        openCaseModal(c.id);
      } catch (err) {
        toast(err.message, true);
      } finally {
        $("#modalVerifyLoading").classList.add("hidden");
      }
    };
  }
}

async function loadDrives() {
  const data = await apiFetch("/api/drives");
  state.drives = data.drives || [];
  renderDashboard();
  const wrap = $("#drivesList");
  if (!state.drives.length) {
    wrap.innerHTML = `<div class="glass-card"><p class="muted-text">No cleanup drives yet. Open any low-risk community case to organize one!</p></div>`;
    return;
  }

  wrap.innerHTML = state.drives
    .map(
      (d) => `
    <div class="glass-card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
            <span class="badge-pill ${d.status === "open" ? "badge-community" : ""}">${d.status.toUpperCase()}</span>
            <span class="badge-pill">${CATEGORY_ICONS[d.category] || "🧹"} ${d.category.replace("_", " ")}</span>
            ${d.is_seeded ? `<span class="badge-pill badge-seeded">Demo Seed</span>` : ""}
          </div>
          <div class="strong-text">${escapeHtml(d.title)}</div>
          <div class="muted-text">📍 ${escapeHtml(d.meet_point)} · 📅 ${escapeHtml(d.drive_date)} ${escapeHtml(d.drive_time)}</div>
          <div class="muted-text">Organizer: ${escapeHtml(d.organizer_username)} · Volunteers: ${d.volunteers.length}</div>
        </div>
        <button class="btn-chip" data-open-case="${d.case_id}">View Case</button>
      </div>
      <div class="warning-banner">⚠️ Safety: ${escapeHtml(d.safety_note)}</div>
      <div>
        <div class="small-label">Supplies Needed</div>
        <div class="tag-list" style="margin-top:4px;">
          ${d.supplies.map((s) => `<span class="badge-pill">${escapeHtml(s)}</span>`).join("")}
        </div>
      </div>
      <div class="tag-list">
        ${d.volunteers
          .map((v) => `<span class="badge-pill">🙋 ${escapeHtml(v.username)}${v.attended ? " ✅" : ""}</span>`)
          .join("")}
      </div>
      ${
        d.status === "open"
          ? `<div class="action-row">
              <button class="btn-primary" data-join-drive="${d.id}">🙋 I'll help (Join)</button>
              <label class="btn-accent file-btn">
                📸 Complete with After Photo
                <input type="file" data-complete-drive="${d.id}" accept="image/*" hidden />
              </label>
            </div>`
          : `<div class="success-banner">✅ Verified Complete: ${escapeHtml(d.verification_note || "Cleaned & verified")}</div>`
      }
    </div>
  `
    )
    .join("");

  wrap.querySelectorAll("[data-open-case]").forEach((b) => {
    b.onclick = () => openCaseModal(Number(b.dataset.openCase));
  });
  wrap.querySelectorAll("[data-join-drive]").forEach((b) => {
    b.onclick = async () => {
      try {
        const r = await apiFetch(`/api/drives/${b.dataset.joinDrive}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: state.username }),
        });
        toast(r.message);
        await Promise.all([loginUser(state.username), loadDrives()]);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
  wrap.querySelectorAll("[data-complete-drive]").forEach((inp) => {
    inp.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      toast("Verifying before/after cleanup photos with Gemini...");
      try {
        const fd = new FormData();
        fd.append("username", state.username);
        fd.append("photo", file);
        await apiFetch(`/api/drives/${inp.dataset.completeDrive}/complete`, {
          method: "POST",
          body: fd,
        });
        toast("Cleanup drive verified by Gemini! Volunteer points awarded!");
        await Promise.all([loginUser(state.username), loadCases(), loadDrives()]);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
}

document.querySelectorAll(".subtab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.activeProfileSubtab = btn.dataset.subtab;
    document.querySelectorAll(".subtab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.subtab === state.activeProfileSubtab);
    });
    refreshProfileAndSubtab();
  });
});

async function refreshProfileAndSubtab() {
  if (!state.profile) return;
  const p = state.profile;
  const rank = getUserRank();
  $("#profileHeroCard").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <div class="eyebrow">RANK #${rank}</div>
        <div class="strong-text" style="font-size:18px;">🧑‍🚀 ${escapeHtml(p.user.username)}</div>
        <div class="muted-text">Level ${p.level.level} · ${escapeHtml(p.level.name)}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-family:'Orbitron',sans-serif;font-size:24px;font-weight:800;color:var(--cyan);">${p.totalPoints}</div>
        <div class="small-label">Verified PTS</div>
      </div>
    </div>
    <div class="hud-xp-track" style="height:8px;">
      <div class="hud-xp-fill" style="width:${p.level.progressPct}%"></div>
    </div>
    <div class="muted-text" style="font-size:12px;">
      ${p.level.nextMin ? `${p.level.nextMin - p.totalPoints} pts to ${p.level.nextName}` : "Max level achieved!"}
    </div>
    <div class="small-label" style="margin-top:4px;">Badges Earned (${p.badges.length})</div>
    <div class="badges-grid">
      ${
        p.badges.length
          ? p.badges
              .map(
                (b) =>
                  `<div class="badge-tile"><div>${b.badge_icon} <strong>${escapeHtml(b.badge_name)}</strong></div><div class="muted-text" style="font-size:11px;">${escapeHtml(b.description)}</div></div>`
              )
              .join("")
          : `<div class="muted-text">No badges yet — submit a verified report or join a drive!</div>`
      }
    </div>
  `;

  const target = $("#profileSubtabContent");
  if (state.activeProfileSubtab === "leaderboard") {
    const lb = await apiFetch("/api/leaderboard");
    state.leaderboard = lb.leaderboard || [];
    target.innerHTML = state.leaderboard
      .map(
        (u) => `
      <div class="glass-card" style="flex-direction:row;justify-content:space-between;align-items:center;">
        <div>
          <strong>#${u.rank} ${escapeHtml(u.username)}</strong>
          <div class="muted-text" style="font-size:12px;">LV ${u.level.level} ${escapeHtml(u.level.name)} · ${u.badge_count} badges · ${u.report_count} reports</div>
        </div>
        <div style="font-family:'Orbitron',sans-serif;font-weight:800;color:var(--cyan);">${u.total_points} PTS</div>
      </div>`
      )
      .join("");
  } else if (state.activeProfileSubtab === "mycases") {
    renderMiniCaseCards(target, p.myCases, "You haven't reported any cases yet.");
  } else if (state.activeProfileSubtab === "followed") {
    renderMiniCaseCards(target, p.followedCases, "No followed cases yet.");
  } else if (state.activeProfileSubtab === "history") {
    const drivesHtml = p.volunteerHistory.length
      ? p.volunteerHistory
          .map(
            (v) =>
              `<div class="glass-card"><strong>🧹 ${escapeHtml(v.title)}</strong><div class="muted-text">${escapeHtml(v.address)} · ${v.attended ? "✅ Attended & Verified" : "⏳ Registered"}</div></div>`
          )
          .join("")
      : `<div class="glass-card"><p class="muted-text">No volunteer drives joined yet.</p></div>`;

    const eventsHtml = p.pointEvents.length
      ? p.pointEvents
          .map(
            (ev) =>
              `<div class="glass-card" style="flex-direction:row;justify-content:space-between;align-items:center;">
                <div>
                  <div class="strong-text">${escapeHtml(ev.description)}</div>
                  <div class="muted-text" style="font-size:11px;">${escapeHtml(ev.event_type)} · ${escapeHtml(ev.created_at)}</div>
                </div>
                <strong style="font-family:'Orbitron',sans-serif;color:var(--teal);">+${ev.points}</strong>
              </div>`
          )
          .join("")
      : "";

    target.innerHTML = `<div class="glass-card" style="grid-column:1/-1;"><div class="small-label">Volunteer History</div>${drivesHtml}</div><div class="glass-card" style="grid-column:1/-1;"><div class="small-label">Point Event Ledger (Total = ${p.totalPoints})</div>${eventsHtml}</div>`;
  }
}

function renderMiniCaseCards(container, list, emptyMsg) {
  if (!list.length) {
    container.innerHTML = `<div class="glass-card"><p class="muted-text">${emptyMsg}</p></div>`;
    return;
  }
  container.innerHTML = list
    .map(
      (c) => `
    <div class="glass-card" style="cursor:pointer;" data-open-case="${c.id}">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>#${c.id} · ${escapeHtml(c.category.replace("_", " "))}</strong>
        <span class="badge-pill" style="border-color:${STATUS_COLORS[c.status]};color:${STATUS_COLORS[c.status]};">${c.status}</span>
      </div>
      <div class="muted-text">${escapeHtml(c.address)} · 👥 ${c.report_count}</div>
    </div>`
    )
    .join("");
  container.querySelectorAll("[data-open-case]").forEach((el) => {
    el.onclick = () => openCaseModal(Number(el.dataset.openCase));
  });
}

function renderAdminCases() {
  const wrap = $("#adminCasesList");
  if (!state.cases.length) {
    wrap.innerHTML = `<div class="glass-card"><p class="muted-text">No cases available.</p></div>`;
    return;
  }

  wrap.innerHTML = state.cases
    .map(
      (c) => `
    <div class="glass-card">
      <div style="display:flex;gap:10px;align-items:center;">
        <img src="${c.photo_url}" alt="Thumb" style="width:54px;height:54px;object-fit:cover;border-radius:8px;border:1px solid var(--border);" />
        <div style="flex:1;min-width:0;">
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:3px;">
            <span class="badge-pill">#${c.id} ${c.category.replace("_", " ")}</span>
            <span class="badge-pill">${c.fix_type}</span>
            ${c.needs_manual_review ? `<span class="badge-pill badge-hazard">Manual Review</span>` : ""}
            ${c.is_seeded ? `<span class="badge-pill badge-seeded">Seeded</span>` : ""}
          </div>
          <div class="strong-text">${escapeHtml(c.address)}</div>
          <div class="muted-text" style="font-size:11px;">Reports: ${c.report_count} · AI Conf: ${Math.round(c.ai_confidence * 100)}%</div>
        </div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <select class="admin-select" data-admin-status="${c.id}">
          ${CASE_STATUSES.map(
            (st) => `<option value="${st}" ${c.status === st ? "selected" : ""}>${st}</option>`
          ).join("")}
        </select>
        <button class="btn-chip" data-open-case="${c.id}">Open</button>
      </div>
    </div>`
    )
    .join("");

  wrap.querySelectorAll("[data-admin-status]").forEach((sel) => {
    sel.onchange = async () => {
      const id = Number(sel.dataset.adminStatus);
      try {
        const r = await apiFetch(`/api/admin/cases/${id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: sel.value }),
        });
        const released = r.resolutionRewards?.length
          ? ` (${r.resolutionRewards.length} resolution reward(s) released!)`
          : "";
        toast(`Case #${id} updated to ${sel.value}${released}`);
        await Promise.all([loginUser(state.username), loadCases()]);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });

  wrap.querySelectorAll("[data-open-case]").forEach((b) => {
    b.onclick = () => openCaseModal(Number(b.dataset.openCase));
  });
}

async function boot() {
  try {
    await Promise.all([loginUser(state.username), loadGeoPresets(), loadCases(), loadDrives()]);
    detectGps();
  } catch (err) {
    toast(err.message, true);
  }
}

boot();
