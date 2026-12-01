export type MockCameraVariant = "landscape" | "portrait" | "square";
export type MockScreenVariant =
  | "screen-code"
  | "screen-dashboard"
  | "screen-ultrawide"
  | "screen-tall";
export type MockMediaVariant = MockCameraVariant | MockScreenVariant | "whiteboard";

export interface MockMediaOptions {
  variant: MockMediaVariant;
  label?: string;
  accentColor?: string;
  fps?: number;
}

export interface MockStreamHandle {
  stream: MediaStream;
  variant: MockMediaVariant;
  kind: "camera" | "screen" | "whiteboard";
  orientation: "landscape" | "portrait" | "square";
  rotate: () => "landscape" | "portrait" | "square";
  stop: () => void;
}

const DIMENSIONS: Record<MockMediaVariant, { width: number; height: number }> = {
  landscape: { width: 640, height: 360 },
  portrait: { width: 360, height: 640 },
  square: { width: 480, height: 480 },
  "screen-code": { width: 1280, height: 720 },
  "screen-dashboard": { width: 1280, height: 720 },
  "screen-ultrawide": { width: 1600, height: 600 },
  "screen-tall": { width: 720, height: 1080 },
  whiteboard: { width: 1024, height: 768 },
};

const PALETTES = [
  ["#0f766e", "#134e4a"],
  ["#1d4ed8", "#1e3a8a"],
  ["#7c3aed", "#4c1d95"],
  ["#be123c", "#881337"],
  ["#b45309", "#78350f"],
  ["#0369a1", "#0c4a6e"],
  ["#4338ca", "#312e81"],
  ["#047857", "#064e3b"],
];

let paletteIndex = 0;

function pickColors(accentColor?: string): [string, string] {
  if (accentColor) return [accentColor, "#0f172a"];
  const pair = PALETTES[paletteIndex % PALETTES.length]!;
  paletteIndex++;
  return [pair[0]!, pair[1]!];
}

function orientationOf(w: number, h: number): "landscape" | "portrait" | "square" {
  if (w > h) return "landscape";
  if (h > w) return "portrait";
  return "square";
}

function kindOf(variant: MockMediaVariant): "camera" | "screen" | "whiteboard" {
  if (variant === "whiteboard") return "whiteboard";
  if (variant.startsWith("screen-")) return "screen";
  return "camera";
}

function drawCameraFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tick: number,
  label: string,
  colors: [string, string],
  variantLabel: string,
) {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(1, colors[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle animated ambient circle
  const cx = w / 2 + Math.sin(tick * 0.05) * (w * 0.06);
  const cy = h / 2 + Math.cos(tick * 0.04) * (h * 0.05);
  const baseRadius = Math.min(w, h) * 0.22;

  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, baseRadius * 1.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Avatar circle
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  ctx.beginPath();
  ctx.arc(w / 2, h / 2 - 12, baseRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
  ctx.stroke();

  // Initials
  const initials = label
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "M";
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${Math.round(baseRadius * 0.8)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(initials, w / 2, h / 2 - 12);

  // Name & aspect badge
  ctx.font = `600 ${Math.max(14, Math.round(Math.min(w, h) * 0.05))}px system-ui, sans-serif`;
  ctx.fillText(label, w / 2, h / 2 + baseRadius + 16);

  // Top-left resolution / orientation tag
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.fillRect(12, 12, 170, 28);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 12px ui-monospace, monospace";
  ctx.fillText(`${w}×${h} · ${variantLabel}`, 20, 20);

  // Bottom audio equalizer bars
  const bars = 9;
  const barWidth = 6;
  const gap = 5;
  const totalW = bars * barWidth + (bars - 1) * gap;
  const startX = w / 2 - totalW / 2;
  const baseY = h - 22;
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  for (let i = 0; i < bars; i++) {
    const amp = 6 + Math.abs(Math.sin(tick * 0.25 + i * 0.8)) * 18;
    ctx.fillRect(startX + i * (barWidth + gap), baseY - amp, barWidth, amp);
  }
}

function drawCodeScreenFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tick: number,
  label: string,
) {
  // Editor background
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, w, h);

  // Top title bar
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 0, w, 40);
  ctx.fillStyle = "#ef4444";
  ctx.beginPath();
  ctx.arc(20, 20, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.arc(40, 20, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#22c55e";
  ctx.beginPath();
  ctx.arc(60, 20, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 14px ui-monospace, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`${label} — CallStage.vue (${w}×${h})`, 84, 20);

  // Sidebar
  const sidebarW = Math.min(220, Math.round(w * 0.2));
  ctx.fillStyle = "#111827";
  ctx.fillRect(0, 40, sidebarW, h - 40);
  const files = ["CallStage.vue", "CallStageVideo.vue", "CallStageMini.vue", "useCallMain.ts", "session.ts", "peers.ts"];
  ctx.font = "13px ui-monospace, monospace";
  files.forEach((file, idx) => {
    const y = 66 + idx * 28;
    if (idx === 0) {
      ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
      ctx.fillRect(0, y - 14, sidebarW, 26);
      ctx.fillStyle = "#38bdf8";
    } else {
      ctx.fillStyle = "#94a3b8";
    }
    ctx.fillText(file, 16, y);
  });

  // Code lines
  const lines = [
    ["const", " mainTile = computed(() =>", " presentationOwner.value ?? main.person.value);"],
    ["const", " scale = ref(", "1); // Pinch or use + / - to test zoom & pan"],
    ["function", " clampOffset(", "x: number, y: number) {"],
    ["  const", " maxX = (rect?.width ?? 0) * (", "scale.value - 1) / 2;"],
    ["  return", " { x: Math.max(-maxX, Math.min(maxX, x)) };"],
    ["}", "", ""],
    ["watch", "(main.key, () => {", " resetZoom(); });"],
    ["//", " Frame tick:", ` #${tick} · ${new Date().toLocaleTimeString()}`],
  ];

  const codeX = sidebarW + 24;
  const lineH = 30;
  for (let r = 0; r < 14; r++) {
    const y = 74 + r * lineH;
    if (y > h - 30) break;
    ctx.fillStyle = "#475569";
    ctx.fillText(String(r + 1).padStart(2, " "), codeX, y);

    const tuple = lines[r % lines.length]!;
    let x = codeX + 36;
    const colors = ["#c084fc", "#e2e8f0", "#38bdf8"];
    tuple.forEach((seg, i) => {
      ctx.fillStyle = colors[i]!;
      ctx.fillText(seg, x, y);
      x += ctx.measureText(seg).width;
    });
  }

  // Blinking cursor & moving pointer
  const cursorLine = Math.floor(tick / 10) % 8;
  if (tick % 10 < 6) {
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(codeX + 42, 62 + cursorLine * lineH, 2, 22);
  }
  const px = codeX + 180 + Math.sin(tick * 0.08) * 120;
  const py = 140 + Math.cos(tick * 0.06) * 80;
  ctx.fillStyle = "#f43f5e";
  ctx.beginPath();
  ctx.arc(px, py, 7, 0, Math.PI * 2);
  ctx.fill();
}

function drawDashboardScreenFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tick: number,
  label: string,
) {
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, w, 52);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 18px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`${label} · Live Telemetry (${w}×${h})`, 24, 26);

  // Metric cards
  const cardCount = 3;
  const pad = 24;
  const cardW = (w - pad * (cardCount + 1)) / cardCount;
  const metrics = [
    { title: "Bitrate", val: `${1400 + Math.round(Math.sin(tick * 0.2) * 180)} kbps`, color: "#0284c7" },
    { title: "Frame Rate", val: `${24 + (tick % 6)} fps`, color: "#059669" },
    { title: "RTT Latency", val: `${28 + Math.round(Math.cos(tick * 0.15) * 8)} ms`, color: "#7c3aed" },
  ];

  metrics.forEach((m, i) => {
    const x = pad + i * (cardW + pad);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, 76, cardW, 100);
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 76, cardW, 100);
    ctx.fillStyle = "#64748b";
    ctx.font = "600 13px system-ui, sans-serif";
    ctx.fillText(m.title, x + 16, 102);
    ctx.fillStyle = m.color;
    ctx.font = "700 24px system-ui, sans-serif";
    ctx.fillText(m.val, x + 16, 140);
  });

  // Animated bar chart
  const chartY = 204;
  const chartH = h - chartY - 32;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(pad, chartY, w - pad * 2, chartH);
  ctx.strokeStyle = "#e2e8f0";
  ctx.strokeRect(pad, chartY, w - pad * 2, chartH);

  const bars = 12;
  const innerW = w - pad * 4;
  const step = innerW / bars;
  for (let i = 0; i < bars; i++) {
    const ratio = 0.25 + 0.6 * Math.abs(Math.sin(tick * 0.09 + i * 0.55));
    const bh = (chartH - 48) * ratio;
    const bx = pad * 2 + i * step + 6;
    const by = chartY + chartH - 24 - bh;
    ctx.fillStyle = i % 2 === 0 ? "#0ea5e9" : "#14b8a6";
    ctx.fillRect(bx, by, Math.max(10, step - 14), bh);
  }
}

function drawWhiteboardFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tick: number,
  label: string,
) {
  ctx.fillStyle = "#fffdf7";
  ctx.fillRect(0, 0, w, h);

  // Subtle dot grid
  ctx.fillStyle = "#cbd5e1";
  for (let x = 24; x < w; x += 32) {
    for (let y = 24; y < h; y += 32) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Header badge
  ctx.fillStyle = "#0f766e";
  ctx.font = "700 18px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(`Whiteboard · ${label}`, 24, 20);

  // Diagram boxes
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#1d4ed8";
  ctx.strokeRect(100, 120, 220, 110);
  ctx.fillStyle = "#1e3a8a";
  ctx.font = "600 16px system-ui, sans-serif";
  ctx.fillText("Patient Intake", 145, 168);

  ctx.strokeStyle = "#0f766e";
  ctx.strokeRect(460, 120, 220, 110);
  ctx.fillStyle = "#134e4a";
  ctx.fillText("Video Triage", 510, 168);

  // Connecting arrow
  ctx.strokeStyle = "#475569";
  ctx.beginPath();
  ctx.moveTo(320, 175);
  ctx.lineTo(460, 175);
  ctx.stroke();

  // Animated freehand stroke
  ctx.strokeStyle = "#e11d48";
  ctx.lineWidth = 4;
  ctx.beginPath();
  const maxPoints = 40;
  const count = (tick % maxPoints) + 2;
  for (let i = 0; i < count; i++) {
    const x = 140 + i * 16;
    const y = 380 + Math.sin(i * 0.35) * 65 + Math.cos(i * 0.15) * 20;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

export function createMockMediaStream(options: MockMediaOptions): MockStreamHandle {
  const { variant, label = "Mock User", accentColor, fps = 12 } = options;
  const dims = DIMENSIONS[variant];
  const canvas = document.createElement("canvas");
  canvas.width = dims.width;
  canvas.height = dims.height;

  const ctx = canvas.getContext("2d")!;
  const colors = pickColors(accentColor);
  const kind = kindOf(variant);
  let tick = 0;

  const render = () => {
    tick++;
    const w = canvas.width;
    const h = canvas.height;
    if (kind === "whiteboard") {
      drawWhiteboardFrame(ctx, w, h, tick, label);
    } else if (variant === "screen-code" || variant === "screen-tall" || variant === "screen-ultrawide") {
      drawCodeScreenFrame(ctx, w, h, tick, label);
    } else if (variant === "screen-dashboard") {
      drawDashboardScreenFrame(ctx, w, h, tick, label);
    } else {
      drawCameraFrame(ctx, w, h, tick, label, colors, orientationOf(w, h));
    }
  };

  render();
  const timer = setInterval(render, Math.max(40, Math.round(1000 / fps)));
  const stream = canvas.captureStream(fps);

  return {
    stream,
    variant,
    kind,
    get orientation() {
      return orientationOf(canvas.width, canvas.height);
    },
    rotate() {
      const nextW = canvas.height;
      const nextH = canvas.width;
      canvas.width = nextW;
      canvas.height = nextH;
      render();
      return orientationOf(canvas.width, canvas.height);
    },
    stop() {
      clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
    },
  };
}
