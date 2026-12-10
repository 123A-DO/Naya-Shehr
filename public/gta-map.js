// GTA-style 2D Top-Down Walkable City Map (Neon Navy/Cyan/Purple Gaming Theme)
export const STATUS_COLORS = {
  Reported: "#f43f5e",
  Verified: "#f59e0b",
  Sent: "#22d3ee",
  Acknowledged: "#a855f7",
  Resolved: "#2dd4bf",
  Confirmed: "#10b981",
};

export const CATEGORY_ICONS = {
  litter: "🗑️",
  garbage_pile: "♻️",
  graffiti: "🎨",
  damaged_road: "🕳️",
  exposed_wires: "⚡",
  sewage: "🚱",
  medical_waste: "☣️",
  broken_glass: "🔺",
  streetlight: "💡",
  water_leak: "💧",
  other: "📌",
};

const GEO_BOUNDS = {
  minLat: 33.58,
  maxLat: 33.79,
  minLon: 72.71,
  maxLon: 73.11,
};

const WORLD_W = 2000;
const WORLD_H = 1400;

export function geoToWorld(lat, lon) {
  const nx = (lon - GEO_BOUNDS.minLon) / (GEO_BOUNDS.maxLon - GEO_BOUNDS.minLon);
  const ny = 1 - (lat - GEO_BOUNDS.minLat) / (GEO_BOUNDS.maxLat - GEO_BOUNDS.minLat);
  const pad = 130;
  const x = Math.max(pad, Math.min(WORLD_W - pad, pad + nx * (WORLD_W - pad * 2)));
  const y = Math.max(pad, Math.min(WORLD_H - pad, pad + ny * (WORLD_H - pad * 2)));
  return { x, y };
}

// Neon cyber-urban blocks around Wah Cantt (West) and Rawalpindi (East)
const BUILDINGS = [
  { x: 140, y: 140, w: 180, h: 120, color: "#151a36", roof: "#1e264d", trim: "#22d3ee", label: "POF HOSPITAL" },
  { x: 390, y: 140, w: 190, h: 120, color: "#1a1438", roof: "#261d52", trim: "#a855f7", label: "THE MALL WAH" },
  { x: 140, y: 340, w: 170, h: 130, color: "#181d3a", roof: "#232a54", trim: "#2dd4bf", label: "ASLAM MARKET" },
  { x: 390, y: 340, w: 180, h: 130, color: "#131c3d", roof: "#1c2b59", trim: "#22d3ee", label: "TMA / CB WAH" },
  { x: 640, y: 140, w: 170, h: 120, color: "#21153d", roof: "#311e59", trim: "#c084fc", label: "OFFICER COLONY" },
  { x: 640, y: 340, w: 170, h: 130, color: "#0d292a", roof: "#133d3e", trim: "#2dd4bf", label: "LALARUKH PARK", isPark: true },
  { x: 140, y: 560, w: 190, h: 130, color: "#29142b", roof: "#3c1c40", trim: "#f43f5e", label: "IESCO GRID" },
  { x: 400, y: 560, w: 200, h: 130, color: "#151a36", roof: "#202750", trim: "#22d3ee", label: "GUDWAL PLAZA" },
  { x: 660, y: 560, w: 160, h: 130, color: "#122146", roof: "#193066", trim: "#38bdf8", label: "WASA DEPOT" },
  { x: 140, y: 780, w: 210, h: 140, color: "#0d292a", roof: "#133d3e", trim: "#10b981", label: "WAH GARDEN", isPark: true },
  { x: 420, y: 780, w: 180, h: 140, color: "#1f183b", roof: "#2d2254", trim: "#f59e0b", label: "CHAI DHABA" },

  // GT Road Bridge / Corridor
  { x: 910, y: 200, w: 160, h: 120, color: "#171d3b", roof: "#222b54", trim: "#22d3ee", label: "BARRIER NO. 2" },
  { x: 910, y: 560, w: 160, h: 130, color: "#122238", roof: "#193252", trim: "#2dd4bf", label: "TAXILA TECH" },

  // Rawalpindi (East)
  { x: 1180, y: 160, w: 200, h: 130, color: "#161c38", roof: "#212952", trim: "#22d3ee", label: "SATELLITE TOWN" },
  { x: 1460, y: 160, w: 200, h: 130, color: "#241345", roof: "#351c66", trim: "#a855f7", label: "CHANDNI CHOWK" },
  { x: 1180, y: 380, w: 190, h: 140, color: "#1a1738", roof: "#282354", trim: "#f59e0b", label: "RAJA BAZAAR" },
  { x: 1450, y: 380, w: 210, h: 140, color: "#121e42", roof: "#1a2d61", trim: "#22d3ee", label: "COMMITTEE CHOWK" },
  { x: 1180, y: 610, w: 190, h: 130, color: "#21163b", roof: "#302057", trim: "#c084fc", label: "SADDAR BAZAAR" },
  { x: 1450, y: 610, w: 210, h: 130, color: "#0d292a", roof: "#133d3e", trim: "#10b981", label: "LIAQUAT BAGH", isPark: true },
  { x: 1180, y: 840, w: 210, h: 140, color: "#151a36", roof: "#202750", trim: "#2dd4bf", label: "CHAKLALA III" },
  { x: 1460, y: 840, w: 210, h: 140, color: "#1c1545", roof: "#291f66", trim: "#a855f7", label: "RDA HQ" },
];

const ROAD_Y = [90, 300, 515, 735, 980, 1180];
const ROAD_X = [90, 355, 610, 865, 1130, 1415, 1720];

export class GtaCityMap {
  constructor(canvas, { onSelectCase, onSectorChange }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onSelectCase = onSelectCase;
    this.onSectorChange = onSectorChange;

    this.cases = [];
    this.pins = [];
    this.selectedCaseId = null;

    this.player = {
      x: 355,
      y: 300,
      vx: 0,
      vy: 0,
      angle: 0,
      walkPhase: 0,
      speed: 230,
      username: "Citizen",
      level: 1,
    };

    this.walkTarget = null;
    this.keys = new Set();
    this.dpadDir = null;

    this.cars = [
      { x: 200, y: 300, dir: 1, axis: "x", speed: 105, color: "#f43f5e", glow: "rgba(244,63,94,0.6)" },
      { x: 1500, y: 515, dir: -1, axis: "x", speed: 120, color: "#22d3ee", glow: "rgba(34,211,238,0.6)" },
      { x: 865, y: 400, dir: 1, axis: "y", speed: 108, color: "#a855f7", glow: "rgba(168,85,247,0.6)" },
      { x: 1415, y: 900, dir: -1, axis: "y", speed: 95, color: "#2dd4bf", glow: "rgba(45,212,191,0.6)" },
    ];

    this.lastTime = performance.now();
    this.bindInputs();
    this.resize();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  setPlayerInfo({ username, level }) {
    this.player.username = username || "Citizen";
    this.player.level = level || 1;
  }

  setCases(cases) {
    this.cases = cases || [];
    this.pins = this.cases.map((c) => {
      const pos = geoToWorld(c.latitude, c.longitude);
      return { ...pos, caseItem: c };
    });
  }

  centerOnPlayer() {
    this.walkTarget = null;
  }

  walkToCase(caseId) {
    const pin = this.pins.find((p) => p.caseItem.id === caseId);
    if (pin) {
      this.walkTarget = { x: pin.x, y: pin.y };
      this.selectedCaseId = caseId;
    }
  }

  getNearestPin(maxDist = 85) {
    let best = null;
    let bestDist = Infinity;
    for (const p of this.pins) {
      const d = Math.hypot(p.x - this.player.x, p.y - this.player.y);
      if (d <= maxDist && d < bestDist) {
        bestDist = d;
        best = { pin: p, distMeters: Math.round(d * 2.5) };
      }
    }
    return best;
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = rect.width;
    this.viewH = rect.height;
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  bindInputs() {
    window.addEventListener("resize", () => this.resize());

    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
        this.keys.add(k);
        this.walkTarget = null;
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    this.canvas.addEventListener("pointerdown", (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cam = this.getCamera();
      const wx = sx + cam.x;
      const wy = sy + cam.y;

      for (let i = this.pins.length - 1; i >= 0; i--) {
        const p = this.pins[i];
        if (Math.hypot(wx - p.x, wy - p.y) <= 30) {
          this.selectedCaseId = p.caseItem.id;
          const distMeters = Math.round(Math.hypot(p.x - this.player.x, p.y - this.player.y) * 2.5);
          this.onSelectCase?.(p.caseItem, distMeters);
          return;
        }
      }

      this.walkTarget = {
        x: Math.max(30, Math.min(WORLD_W - 30, wx)),
        y: Math.max(30, Math.min(WORLD_H - 30, wy)),
      };
    });
  }

  setDpadDirection(dir) {
    this.dpadDir = dir;
    if (dir) this.walkTarget = null;
  }

  getCamera() {
    const vw = this.viewW || 360;
    const vh = this.viewH || 520;
    const cx = Math.max(0, Math.min(WORLD_W - vw, this.player.x - vw / 2));
    const cy = Math.max(0, Math.min(WORLD_H - vh, this.player.y - vh / 2));
    return { x: cx, y: cy, vw, vh };
  }

  hitsBuilding(x, y, radius = 14) {
    for (const b of BUILDINGS) {
      if (b.isPark) continue;
      if (
        x + radius > b.x &&
        x - radius < b.x + b.w &&
        y + radius > b.y &&
        y - radius < b.y + b.h
      ) {
        return true;
      }
    }
    return false;
  }

  update(dt) {
    let dx = 0;
    let dy = 0;

    if (this.keys.has("w") || this.keys.has("arrowup") || this.dpadDir === "up") dy -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown") || this.dpadDir === "down") dy += 1;
    if (this.keys.has("a") || this.keys.has("arrowleft") || this.dpadDir === "left") dx -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright") || this.dpadDir === "right") dx += 1;

    if (dx === 0 && dy === 0 && this.walkTarget) {
      const tx = this.walkTarget.x - this.player.x;
      const ty = this.walkTarget.y - this.player.y;
      const dist = Math.hypot(tx, ty);
      if (dist < 8) {
        this.walkTarget = null;
      } else {
        dx = tx / dist;
        dy = ty / dist;
      }
    }

    const mag = Math.hypot(dx, dy);
    if (mag > 0) {
      dx /= mag;
      dy /= mag;
      const nx = Math.max(25, Math.min(WORLD_W - 25, this.player.x + dx * this.player.speed * dt));
      const ny = Math.max(25, Math.min(WORLD_H - 25, this.player.y + dy * this.player.speed * dt));

      if (!this.hitsBuilding(nx, this.player.y)) this.player.x = nx;
      if (!this.hitsBuilding(this.player.x, ny)) this.player.y = ny;

      this.player.angle = Math.atan2(dy, dx);
      this.player.walkPhase += dt * 11;
    }

    for (const car of this.cars) {
      if (car.axis === "x") {
        car.x += car.dir * car.speed * dt;
        if (car.x > WORLD_W + 40) car.x = -40;
        if (car.x < -40) car.x = WORLD_W + 40;
      } else {
        car.y += car.dir * car.speed * dt;
        if (car.y > WORLD_H + 40) car.y = -40;
        if (car.y < -40) car.y = WORLD_H + 40;
      }
    }

    let sector = "GT Road Corridor";
    if (this.player.x < 850) {
      sector = this.player.y < 520 ? "Wah Cantt · The Mall / Aslam Market" : "Wah Cantt · Gudwal / Lalarukh";
    } else if (this.player.x > 1100) {
      sector = this.player.y < 520 ? "Rawalpindi · Committee Chowk / Satellite Town" : "Rawalpindi · Saddar / Chaklala";
    }
    this.onSectorChange?.(sector);
  }

  draw(now) {
    const ctx = this.ctx;
    const { x: camX, y: camY, vw, vh } = this.getCamera();

    ctx.fillStyle = "#070b18";
    ctx.fillRect(0, 0, vw, vh);

    ctx.save();
    ctx.translate(-camX, -camY);

    ctx.fillStyle = "#0c1224";
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    ctx.strokeStyle = "rgba(34, 211, 238, 0.04)";
    ctx.lineWidth = 1;
    for (let gx = 0; gx < WORLD_W; gx += 60) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, WORLD_H);
      ctx.stroke();
    }
    for (let gy = 0; gy < WORLD_H; gy += 60) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(WORLD_W, gy);
      ctx.stroke();
    }

    ctx.fillStyle = "#151d36";
    for (const ry of ROAD_Y) {
      ctx.fillRect(0, ry - 27, WORLD_W, 54);
    }
    for (const rx of ROAD_X) {
      ctx.fillRect(rx - 27, 0, 54, WORLD_H);
    }

    ctx.strokeStyle = "rgba(34, 211, 238, 0.16)";
    ctx.lineWidth = 1.5;
    for (const ry of ROAD_Y) {
      ctx.beginPath();
      ctx.moveTo(0, ry - 27);
      ctx.lineTo(WORLD_W, ry - 27);
      ctx.moveTo(0, ry + 27);
      ctx.lineTo(WORLD_W, ry + 27);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(168, 85, 247, 0.45)";
    ctx.lineWidth = 2;
    ctx.setLineDash([16, 18]);
    for (const ry of ROAD_Y) {
      ctx.beginPath();
      ctx.moveTo(0, ry);
      ctx.lineTo(WORLD_W, ry);
      ctx.stroke();
    }
    for (const rx of ROAD_X) {
      ctx.beginPath();
      ctx.moveTo(rx, 0);
      ctx.lineTo(rx, WORLD_H);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const b of BUILDINGS) {
      ctx.fillStyle = "rgba(3, 5, 14, 0.6)";
      ctx.fillRect(b.x + 10, b.y + 12, b.w, b.h);

      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, b.y, b.w, b.h);

      ctx.fillStyle = b.roof;
      ctx.fillRect(b.x + 6, b.y + 6, b.w - 14, b.h - 14);

      ctx.strokeStyle = `${b.trim}66`;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);

      if (b.isPark) {
        ctx.fillStyle = "rgba(45, 212, 191, 0.72)";
        for (let tx = b.x + 28; tx < b.x + b.w - 20; tx += 46) {
          for (let ty = b.y + 28; ty < b.y + b.h - 20; ty += 44) {
            ctx.beginPath();
            ctx.arc(tx, ty, 12, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.strokeStyle = `${b.trim}33`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(b.x + 12, b.y + 12, b.w - 26, b.h - 26);
      }

      ctx.fillStyle = "rgba(241, 245, 249, 0.9)";
      ctx.font = "700 11px 'Orbitron', 'Space Grotesk', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 4);
    }

    for (const car of this.cars) {
      ctx.save();
      ctx.translate(car.x, car.y);
      if (car.axis === "y") ctx.rotate(Math.PI / 2);
      ctx.shadowColor = car.glow;
      ctx.shadowBlur = 12;
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.roundRect(-16, -9, 32, 18, 5);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#081226";
      ctx.fillRect(-5, -6, 12, 12);
      ctx.restore();
    }

    if (this.walkTarget) {
      const pulse = 11 + Math.sin(now / 140) * 4;
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(this.walkTarget.x, this.walkTarget.y, pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const pin of this.pins) {
      const c = pin.caseItem;
      const color = STATUS_COLORS[c.status] || "#f59e0b";
      const isSelected = c.id === this.selectedCaseId;
      const pulseR = 19 + Math.sin(now / 260 + c.id) * 4.5;

      ctx.fillStyle = `${color}2b`;
      ctx.beginPath();
      ctx.arc(pin.x, pin.y, isSelected ? pulseR + 9 : pulseR, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = isSelected ? 20 : 12;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pin.x, pin.y, isSelected ? 17 : 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.lineWidth = isSelected ? 3 : 2;
      ctx.strokeStyle = "#f8fafc";
      ctx.stroke();

      ctx.font = "13px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(CATEGORY_ICONS[c.category] || "📌", pin.x, pin.y + 1);

      const countTxt = String(c.report_count || 1);
      ctx.fillStyle = "#070b18";
      ctx.beginPath();
      ctx.arc(pin.x + 13, pin.y - 13, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 10px 'Orbitron', sans-serif";
      ctx.fillText(countTxt, pin.x + 13, pin.y - 12);

      if (c.active_drive_status === "open") {
        ctx.fillStyle = "#2dd4bf";
        ctx.beginPath();
        ctx.arc(pin.x - 13, pin.y - 13, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#05191a";
        ctx.font = "9px sans-serif";
        ctx.fillText("🧹", pin.x - 13, pin.y - 12);
      }
    }

    this.drawPlayer(ctx, now);
    ctx.restore();

    this.drawMiniRadar(ctx, vw);
  }

  drawPlayer(ctx, now) {
    const p = this.player;
    const stride = Math.sin(p.walkPhase) * 5;

    ctx.strokeStyle = "rgba(34, 211, 238, 0.45)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 44 + Math.sin(now / 320) * 3.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle + Math.PI / 2);

    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath();
    ctx.ellipse(2, 4, 13, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#1e293b";
    ctx.fillRect(-7, -3 + stride, 5, 9);
    ctx.fillRect(2, -3 - stride, 5, 9);

    ctx.shadowColor = "rgba(34, 211, 238, 0.65)";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "#22d3ee";
    ctx.beginPath();
    ctx.roundRect(-11, -7, 22, 13, 5);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = "#a855f7";
    ctx.fillRect(-13, -5 - stride * 0.7, 4, 8);
    ctx.fillRect(9, -5 + stride * 0.7, 4, 8);

    ctx.fillStyle = "#fde68a";
    ctx.beginPath();
    ctx.arc(0, -1, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#0b1022";
    ctx.beginPath();
    ctx.arc(0, -3, 7, Math.PI, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    ctx.fillStyle = "rgba(11, 16, 34, 0.9)";
    ctx.strokeStyle = "rgba(34, 211, 238, 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(p.x - 46, p.y - 36, 92, 17, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#22d3ee";
    ctx.font = "700 9px 'Orbitron', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${p.username} · L${p.level}`, p.x, p.y - 27);
  }

  drawMiniRadar(ctx, vw) {
    const rw = 112;
    const rh = 78;
    const rx = vw - rw - 12;
    const ry = 12;

    ctx.fillStyle = "rgba(8, 12, 28, 0.85)";
    ctx.strokeStyle = "rgba(34, 211, 238, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 12);
    ctx.fill();
    ctx.stroke();

    const sx = rw / WORLD_W;
    const sy = rh / WORLD_H;

    for (const pin of this.pins) {
      ctx.fillStyle = STATUS_COLORS[pin.caseItem.status] || "#f59e0b";
      ctx.beginPath();
      ctx.arc(rx + pin.x * sx, ry + pin.y * sy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#22d3ee";
    ctx.beginPath();
    ctx.arc(rx + this.player.x * sx, ry + this.player.y * sy, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  loop(now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.update(dt);
    this.draw(now);
    requestAnimationFrame(this.loop);
  }
}
