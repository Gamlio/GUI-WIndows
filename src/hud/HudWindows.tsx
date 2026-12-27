import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity,
  AppWindow,
  Calculator,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Globe,
  HardDrive,
  Lock,
  Moon,
  Power,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import type {
  AudioOverview,
  InstalledApp,
  IslandConfig,
  MiniTelemetry,
  OpenWindowItem,
  PinnedAppItem,
  SearchHit,
} from "../lib/types";

const DEFAULT_ISLAND_CONFIG: IslandConfig = {
  showPinnedApps: true,
  hiddenPinnedNames: [],
  showPerfButton: true,
  showTrayButton: true,
  showHideButton: true,
  showTelemetryPill: true,
  showClockSeconds: true,
};

function shortAppLabel(win: OpenWindowItem): string {
  const clean = win.processName.replace(/\.exe$/i, "");
  const low = clean.toLowerCase();
  if (low === "applicationframehost") {
    const t = win.title.trim();
    return t.length > 11 ? t.slice(0, 10) + "…" : t || "App";
  }
  if (low === "msedge") return "Edge";
  if (low === "chrome") return "Chrome";
  if (low === "code") return "VS Code";
  if (low === "windowsterminal") return "Terminal";
  if (low === "explorer") return "Explorer";
  if (low === "winword") return "Word";
  if (low === "excel") return "Excel";
  return clean.length > 11 ? clean.slice(0, 10) + "…" : clean;
}

function findMatchingWindow(
  pin: PinnedAppItem,
  openWins: OpenWindowItem[]
): OpenWindowItem | undefined {
  const pk = pin.processKey.toLowerCase();
  const pinName = pin.name.toLowerCase();

  // Prefer focused window if multiple instances match
  const matches = openWins.filter((w) => {
    const wp = w.processName.replace(/\.exe$/i, "").toLowerCase();
    if (pk && wp === pk) return true;
    if (pk === "git-bash" && (wp === "mintty" || wp === "bash")) return true;
    if (pk === "powershell" && (wp === "powershell" || wp === "pwsh")) return true;
    if (pk === "docker desktop" && wp.includes("docker")) return true;
    if (pinName.length >= 4 && w.title.toLowerCase().includes(pinName)) return true;
    return false;
  });

  return matches.find((m) => m.isFocused) || matches[0];
}

/**
 * 1. Floating Island Taskbar v2.1 (Ultra-Minimal)
 */
export function IslandTaskbarWindow() {
  const [now, setNow] = useState(() => new Date());
  const [openWins, setOpenWins] = useState<OpenWindowItem[]>([]);
  const [pinnedApps, setPinnedApps] = useState<PinnedAppItem[]>([]);
  const [bgCount, setBgCount] = useState(0);
  const [tel, setTel] = useState<MiniTelemetry | null>(null);
  const [audioQuick, setAudioQuick] = useState<AudioOverview | null>(null);
  const [cfg, setCfg] = useState<IslandConfig>(DEFAULT_ISLAND_CONFIG);

  // 1-second clock tick for smooth HH:MM:SS + DD/MM/YYYY
  useEffect(() => {
    const clk = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(clk);
  }, []);

  // Load config + real Windows Taskbar pinned apps + listen for live Settings changes
  useEffect(() => {
    api.getIslandConfig().then(setCfg).catch(() => {});
    api.listPinnedApps(false).then(setPinnedApps).catch(() => {});

    let unlisten: (() => void) | undefined;
    listen<IslandConfig>("island-config-changed", (e) => {
      if (e.payload) setCfg(e.payload);
      api.listPinnedApps(false).then(setPinnedApps).catch(() => {});
    }).then((fn) => {
      unlisten = fn;
    });

    return () => unlisten?.();
  }, []);

  // Live windows, telemetry, audio, and background tray count
  useEffect(() => {
    let ticks = 0;
    const pull = () => {
      ticks += 1;
      api.listOpenWindows().then(setOpenWins).catch(() => {});
      api.getMiniTelemetry().then(setTel).catch(() => {});
      api.getAudioOverview(false).then(setAudioQuick).catch(() => {});
      if (ticks === 1 || ticks % 4 === 0) {
        api
          .listBackgroundApps()
          .then((list) => setBgCount(list.length))
          .catch(() => {});
      }
    };
    pull();
    const id = setInterval(pull, 1600);
    return () => clearInterval(id);
  }, []);

  const handleVolumeWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const cur = audioQuick?.volumePercent ?? 50;
    const next = Math.max(0, Math.min(100, cur + (e.deltaY < 0 ? 4 : -4)));
    setAudioQuick((prev) => (prev ? { ...prev, volumePercent: next, muted: next === 0 } : prev));
    api.setMasterVolume(next).catch(() => {});
  };

  const TrayVolIcon =
    audioQuick?.muted || audioQuick?.volumePercent === 0
      ? VolumeX
      : (audioQuick?.volumePercent ?? 50) < 45
      ? Volume1
      : Volume2;

  const pad = (n: number) => String(n).padStart(2, "0");
  const timeStr = cfg.showClockSeconds
    ? `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
    : `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;

  const hiddenSet = useMemo(
    () => new Set(cfg.hiddenPinnedNames.map((n) => n.toLowerCase())),
    [cfg.hiddenPinnedNames]
  );

  const visiblePinned = useMemo(() => {
    if (!cfg.showPinnedApps) return [];
    return pinnedApps.filter((p) => !hiddenSet.has(p.name.toLowerCase()));
  }, [cfg.showPinnedApps, pinnedApps, hiddenSet]);

  const { pinnedWithState, extraOpenWins } = useMemo(() => {
    const matchedHwnds = new Set<number>();
    const mapped = visiblePinned.map((pin) => {
      const win = findMatchingWindow(pin, openWins);
      if (win) matchedHwnds.add(win.hwnd);
      return { pin, win };
    });
    const extra = openWins.filter((w) => !matchedHwnds.has(w.hwnd));
    return { pinnedWithState: mapped, extraOpenWins: extra };
  }, [visiblePinned, openWins]);

  const maxExtraChips = Math.max(1, 7 - Math.min(visiblePinned.length, 5));

  return (
    <div className="w-full h-full flex items-center justify-center select-none bg-transparent">
      <div className="h-[54px] w-full px-2.5 rounded-[16px] bg-[#101218]/[0.92] backdrop-blur-2xl border border-white/[0.13] border-t-white/[0.24] flex items-center justify-between gap-2">
        {/* Left: Start + Optional Performance Bento */}
        <div className="flex items-center gap-1.5 no-drag shrink-0">
          <button
            type="button"
            title="Start (Win)"
            onClick={() => api.toggleHud("spotlight").catch(() => {})}
            className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#8AB4F8]/26 to-[#E2C285]/20 border border-[#8AB4F8]/40 hover:scale-105 transition-transform flex items-center justify-center"
          >
            <span className="w-3 h-3 rotate-45 rounded-[2px] bg-gradient-to-br from-[#8AB4F8] to-[#E2C285]" />
          </button>

          {cfg.showPerfButton && (
            <button
              type="button"
              title="Hiệu năng (Ctrl+Shift+P)"
              onClick={() => api.togglePerfBento().catch(() => {})}
              className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#8AB4F8]/20 to-[#E2C285]/22 hover:from-[#8AB4F8]/32 hover:to-[#E2C285]/35 border border-[#E2C285]/45 flex items-center justify-center text-[#FDE68A] transition-all hover:-translate-y-0.5"
            >
              <Zap className="w-[16px] h-[16px]" />
            </button>
          )}
        </div>

        <div className="w-[1px] h-6 bg-white/10 shrink-0" />

        {/* Center: Windows Pinned Apps (Real Icons) + Non-Pinned Open Windows */}
        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-hidden no-drag py-1">
          {pinnedWithState.map(({ pin, win }) => {
            const focused = Boolean(win?.isFocused);
            const running = Boolean(win);
            return (
              <button
                key={pin.lnkPath}
                type="button"
                title={win ? `${pin.name} · ${win.title}` : pin.name}
                onClick={() => {
                  if (win) {
                    api.activateWindow(win.hwnd).catch(() => {});
                  } else {
                    api.launchTarget(pin.lnkPath).catch(() => {});
                  }
                }}
                className={`relative w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-all hover:-translate-y-0.5 ${
                  focused
                    ? "bg-[#8AB4F8]/[0.18] border-[#8AB4F8]/45"
                    : running
                    ? "bg-white/[0.07] border-white/[0.12] hover:bg-white/[0.12]"
                    : "bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.09]"
                }`}
              >
                {pin.iconDataUri ? (
                  <img
                    src={pin.iconDataUri}
                    alt={pin.name}
                    className="w-[21px] h-[21px] object-contain"
                    draggable={false}
                  />
                ) : (
                  <AppWindow className="w-4 h-4 text-[#8AB4F8]" />
                )}
                {focused ? (
                  <span className="absolute -bottom-[2px] left-1/2 -translate-x-1/2 w-4 h-[2.5px] rounded-full bg-[#8AB4F8] shadow-[0_0_8px_#8AB4F8]" />
                ) : running ? (
                  <span className="absolute -bottom-[2px] left-1/2 -translate-x-1/2 w-1.5 h-[2.5px] rounded-full bg-[#CBD5E1]/75" />
                ) : null}
              </button>
            );
          })}

          {pinnedWithState.length > 0 && extraOpenWins.length > 0 && (
            <div className="w-[1px] h-5 bg-white/10 mx-0.5 shrink-0" />
          )}

          {extraOpenWins.slice(0, maxExtraChips).map((w) => (
            <button
              key={w.hwnd}
              type="button"
              title={`${w.title} (${w.processName})`}
              onClick={() => api.activateWindow(w.hwnd).catch(() => {})}
              className={`relative h-9 px-2.5 rounded-xl border flex items-center gap-1.5 text-[11.5px] shrink-0 max-w-[126px] transition-all ${
                w.isFocused
                  ? "bg-[#8AB4F8]/[0.16] border-[#8AB4F8]/35 text-white font-medium"
                  : w.isMinimized
                  ? "bg-white/[0.025] border-white/[0.05] text-[#8B93A3] hover:bg-white/[0.07]"
                  : "bg-white/[0.045] border-white/[0.07] text-[#E5E7EB] hover:bg-white/[0.09]"
              }`}
            >
              <AppWindow
                className={`w-3.5 h-3.5 shrink-0 ${
                  w.isFocused ? "text-[#8AB4F8]" : "text-[#9CA3AF]"
                }`}
              />
              <span className="truncate">{shortAppLabel(w)}</span>
              {w.isFocused && (
                <span className="absolute -bottom-[2px] left-1/2 -translate-x-1/2 w-4 h-[2.5px] rounded-full bg-[#8AB4F8] shadow-[0_0_8px_#8AB4F8]" />
              )}
            </button>
          ))}
        </div>

        <div className="w-[1px] h-6 bg-white/10 shrink-0" />

        {/* Right: Telemetry, Tray Overflow ⌃, Wi-Fi, Audio, 2-Line Clock, Quick Hide ⌄ */}
        <div className="flex items-center gap-1 no-drag shrink-0">
          {cfg.showTelemetryPill && tel && (
            <button
              type="button"
              onClick={() => api.focusMainModule("taskmgr").catch(() => {})}
              title="Task Manager"
              className="hidden sm:flex items-center gap-1.5 px-2 py-1 mr-0.5 rounded-lg bg-white/[0.045] hover:bg-white/[0.09] font-mono text-[10.5px] tabular"
            >
              <span className="text-[#8AB4F8]">{Math.round(tel.cpuPercent)}%</span>
              <span className="text-white/20">·</span>
              <span className="text-[#E2C285]">{tel.memUsedGb.toFixed(1)}G</span>
            </button>
          )}

          {cfg.showTrayButton && (
            <button
              type="button"
              title={`Chạy ngầm (${bgCount})`}
              onClick={() => api.toggleTrayOverflow().catch(() => {})}
              className="relative w-7 h-7 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              {bgCount > 0 && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#34D399]" />
              )}
            </button>
          )}

          <button
            type="button"
            title="Wi-Fi"
            onClick={() => api.openQuickFlyout("wifi").catch(() => {})}
            className="w-7 h-7 rounded-lg text-[#9CA3AF] hover:text-[#8AB4F8] hover:bg-white/[0.08] flex items-center justify-center transition-colors"
          >
            <Wifi className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={
              audioQuick
                ? audioQuick.muted
                  ? "Âm thanh · Tắt tiếng"
                  : `Âm thanh · ${audioQuick.volumePercent}%`
                : "Âm thanh"
            }
            onClick={() => api.openQuickFlyout("audio").catch(() => {})}
            onWheel={handleVolumeWheel}
            className={`w-7 h-7 rounded-lg hover:bg-white/[0.08] flex items-center justify-center transition-colors ${
              audioQuick?.muted
                ? "text-[#F28B82] hover:text-[#F28B82]"
                : "text-[#9CA3AF] hover:text-[#E2C285]"
            }`}
          >
            <TrayVolIcon className="w-3.5 h-3.5" />
          </button>

          {/* 2-Line Clock: HH:MM:SS + DD/MM/YYYY — click opens interactive Calendar */}
          <button
            type="button"
            data-testid="island-clock-btn"
            onClick={() => api.toggleCalendarFlyout().catch(() => {})}
            title="Lịch & Thời gian"
            className="px-2 py-0.5 rounded-lg hover:bg-white/[0.08] flex flex-col items-end justify-center leading-none transition-colors"
          >
            <span className="font-mono text-[11.5px] font-semibold text-[#F4F4F6] tabular">
              {timeStr}
            </span>
            <span className="font-mono text-[9.5px] text-[#9CA3AF] tabular mt-[2px]">
              {dateStr}
            </span>
          </button>

          {cfg.showHideButton && (
            <button
              type="button"
              title="Ẩn thanh"
              onClick={() => api.collapseIsland().catch(() => {})}
              className="w-6 h-7 rounded-lg text-[#6B7280] hover:text-[#E2C285] hover:bg-white/[0.08] flex items-center justify-center transition-colors"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 2. Obsidian Silk — Top-Right Dynamic Live Pill
 */
export function DynamicPillWindow() {
  const [tel, setTel] = useState<MiniTelemetry | null>(null);

  useEffect(() => {
    const pull = () => {
      api.getMiniTelemetry().then(setTel).catch(() => {});
    };
    pull();
    const id = setInterval(pull, 1400);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="w-full h-full flex items-center justify-center select-none bg-transparent">
      <div
        className="w-full h-[36px] px-3.5 rounded-full bg-[#101218]/[0.88] backdrop-blur-2xl border border-white/[0.14] border-t-white/[0.24] flex items-center justify-between gap-2.5 text-[11.5px]"
      >
        <button
          type="button"
          onClick={() => api.focusMainModule("taskmgr").catch(() => {})}
          className="no-drag flex items-center gap-2 min-w-0 font-mono tabular"
          title="Mở Aether Task Manager"
        >
          <span className="w-2 h-2 rounded-full bg-[#8AB4F8] shadow-[0_0_8px_#8AB4F8] shrink-0" />
          <span className="text-[#CBD5E1] shrink-0">
            CPU <strong className="text-white">{tel ? `${Math.round(tel.cpuPercent)}%` : "—"}</strong>
          </span>
          <span className="text-white/15">|</span>
          <span className="text-[#CBD5E1] shrink-0">
            RAM <strong className="text-[#E2C285]">{tel ? `${tel.memUsedGb.toFixed(1)}G` : "—"}</strong>
          </span>
          <span className="text-white/15">|</span>
          <span className="text-[#9CA3AF] truncate font-sans text-[11px] max-w-[96px]">
            {tel?.activeWindow || "Desktop"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => getCurrentWindow().close().catch(() => {})}
          title="Ẩn Live Pill"
          className="no-drag text-[#6B7280] hover:text-white shrink-0"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

/**
 * 3. Obsidian Silk — Centered Editorial Startup Clock + Frosted Search Capsule
 * Runs with always_on_bottom so it sits gracefully ON the Windows desktop behind apps.
 */
export function DesktopClockWindow() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(id);
  }, []);

  const hours = String(now.getHours()).padStart(2, "0");
  const mins = String(now.getMinutes()).padStart(2, "0");
  const dateText = now.toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const greeting =
    now.getHours() < 12
      ? "Chào buổi sáng"
      : now.getHours() < 18
      ? "Chào buổi chiều"
      : "Chào buổi tối";

  return (
    <div
      className="w-full h-full flex flex-col items-center justify-center text-center select-none px-4"
    >
      <div
        className="font-light tracking-[-4px] leading-none text-[112px] tabular pointer-events-none"
        style={{
          fontFamily: '"Segoe UI Variable Display", "Segoe UI", sans-serif',
          fontWeight: 200,
          background:
            "linear-gradient(180deg, #FFFFFF 22%, rgba(226, 232, 240, 0.72) 100%)",
          WebkitBackgroundClip: "text",
          WebkitTextFillColor: "transparent",
          filter: "drop-shadow(0 18px 40px rgba(0,0,0,0.58))",
        }}
      >
        {hours}:{mins}
      </div>

      <div className="mt-3 flex items-center gap-3 text-[14px] text-[#E5E7EB]/85 pointer-events-none">
        <span className="capitalize">{dateText}</span>
        <span className="opacity-35">•</span>
        <span className="text-[#E2C285] font-medium">{greeting}, Chủ nhân</span>
      </div>

      <button
        type="button"
        onClick={() => api.toggleHud("spotlight").catch(() => {})}
        className="no-drag mt-6 w-[430px] max-w-full h-11 px-4 rounded-full bg-[#12141B]/68 hover:bg-[#171A25]/84 border border-white/[0.12] border-t-white/[0.22] shadow-[0_18px_45px_rgba(0,0,0,0.5)] flex items-center justify-between text-[12.5px] text-[#CBD5E1]/80 transition-all"
      >
        <span className="flex items-center gap-2.5">
          <Search className="w-3.5 h-3.5 text-[#8AB4F8]" />
          <span>Tìm kiếm...</span>
        </span>
        <span className="font-mono text-[10.5px] px-2.5 py-0.5 rounded-full bg-white/[0.08] text-[#F4F4F6]">
          Win
        </span>
      </button>
    </div>
  );
}

const WIN_SETTINGS_ENTRIES: { title: string; keywords: string; target: string }[] = [
  { title: "Cài đặt hiển thị & Độ phân giải (Display)", keywords: "display screen resolution monitor man hinh do phan giai", target: "ms-settings:display" },
  { title: "Cài đặt Âm thanh (Sound)", keywords: "sound audio volume mic loa am thanh", target: "ms-settings:sound" },
  { title: "Wi-Fi & Mạng không dây", keywords: "wifi network internet mang", target: "ms-settings:network-wifi" },
  { title: "Bluetooth & Thiết bị", keywords: "bluetooth device mouse keyboard tai nghe", target: "ms-settings:bluetooth" },
  { title: "Ứng dụng đã cài đặt (Installed Apps)", keywords: "apps uninstall programs go cai dat phan mem", target: "ms-settings:appsfeatures" },
  { title: "Ứng dụng khởi động cùng máy (Startup)", keywords: "startup boot khoi dong", target: "ms-settings:startupapps" },
  { title: "Windows Update", keywords: "update cap nhat windows", target: "ms-settings:windowsupdate" },
  { title: "Lưu trữ & Dung lượng ổ đĩa (Storage)", keywords: "storage disk o dia dung luong", target: "ms-settings:storagesense" },
  { title: "Cá nhân hóa & Hình nền (Personalization)", keywords: "wallpaper theme colors hinh nen giao dien", target: "ms-settings:personalization" },
  { title: "Pin & Nguồn điện (Power & Battery)", keywords: "power battery sleep pin nguon", target: "ms-settings:powersleep" },
  { title: "Control Panel", keywords: "control panel bang dieu khien", target: "control.exe" },
  { title: "Device Manager (Trình quản lý thiết bị)", keywords: "device manager driver thiet bi", target: "devmgmt.msc" },
  { title: "Registry Editor (regedit)", keywords: "regedit registry", target: "regedit.exe" },
  { title: "Services (Dịch vụ Windows)", keywords: "services dich vu", target: "services.msc" },
  { title: "Snipping Tool (Chụp ảnh màn hình)", keywords: "screenshot snip chup man hinh", target: "ms-screenclip:" },
  { title: "Calculator (Máy tính Windows)", keywords: "calc calculator may tinh", target: "calc.exe" },
];

/**
 * 4. Obsidian Silk — Full Windows Start Menu Replacement (triggered by Win key / Alt+Space / Ctrl+Shift+Space)
 * Unified search: Installed Apps + Windows Settings + Local Files (Desktop/Downloads/Documents) + Math + Web Search!
 */
export function SpotlightWindow() {
  const [query, setQuery] = useState("");
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [fileHits, setFileHits] = useState<SearchHit[]>([]);
  const [idx, setIdx] = useState(0);
  const [confirmPower, setConfirmPower] = useState<"restart" | "shutdown" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    api.listInstalledApps().then(setApps).catch(() => {});
    let unlisten: (() => void) | undefined;
    listen("spotlight-opened", () => {
      setQuery("");
      setFileHits([]);
      setConfirmPower(null);
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  // Debounced live Rust local file search across Desktop/Downloads/Documents
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || q.startsWith("=")) {
      setFileHits([]);
      return;
    }
    const timer = setTimeout(() => {
      api.quickFileSearch(q).then(setFileHits).catch(() => {});
    }, 160);
    return () => clearTimeout(timer);
  }, [query]);

  // Hide spotlight & restore Desktop Clock cleanly
  const closeSelf = () => api.hideSpotlight().catch(() => {});

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: {
      id: string;
      title: string;
      sub: string;
      badge: string;
      kind: "calc" | "app" | "setting" | "file" | "web";
      run: () => void;
    }[] = [];

    const expr = query.startsWith("=") ? query.slice(1).trim() : query.trim();
    if (expr && /^[0-9+\-*/().%\s^]+$/.test(expr) && /[+\-*/%]/.test(expr)) {
      try {
        const val = Function(`"use strict"; return (${expr.replace(/\^/g, "**")});`)();
        if (typeof val === "number" && Number.isFinite(val)) {
          out.push({
            id: "calc",
            title: `= ${val}`,
            sub: `Enter để sao chép kết quả (${expr})`,
            badge: "Tính nhanh",
            kind: "calc",
            run: () => {
              navigator.clipboard?.writeText(String(val)).catch(() => {});
              closeSelf();
            },
          });
        }
      } catch {
        // ignore invalid math expression
      }
    }

    // 1. Installed Windows Apps
    let appCount = 0;
    for (const a of apps) {
      const nameStr = String(a.name);
      if (!q || nameStr.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)) {
        out.push({
          id: `app-${a.path}`,
          title: nameStr,
          sub: a.category,
          badge: "Ứng dụng",
          kind: "app",
          run: () => {
            api.launchTarget(a.path).catch(() => {});
            closeSelf();
          },
        });
        appCount += 1;
      }
      if (appCount >= (q ? 10 : 18)) break;
    }

    // 2. Windows Settings & Tools
    if (q) {
      for (const s of WIN_SETTINGS_ENTRIES) {
        if (s.title.toLowerCase().includes(q) || s.keywords.includes(q)) {
          out.push({
            id: `set-${s.target}`,
            title: s.title,
            sub: s.target,
            badge: "Cài đặt",
            kind: "setting",
            run: () => {
              api.launchTarget(s.target).catch(() => {});
              closeSelf();
            },
          });
        }
      }
    }

    // 3. Local Files & Folders (live Rust jwalk + nucleo)
    for (const f of fileHits) {
      out.push({
        id: `file-${f.path}`,
        title: f.name,
        sub: f.path,
        badge: f.isDir ? "Thư mục" : "Tệp",
        kind: "file",
        run: () => {
          api.openItem(f.path).catch(() => {});
          closeSelf();
        },
      });
    }

    // 4. Web Search / Direct URL fallback
    if (q.length >= 2) {
      const raw = query.trim();
      const isUrl = /^https?:\/\//i.test(raw) || /^[a-z0-9-]+\.[a-z]{2,}/i.test(raw);
      const url = isUrl
        ? /^https?:\/\//i.test(raw)
          ? raw
          : `https://${raw}`
        : `https://www.google.com/search?q=${encodeURIComponent(raw)}`;
      out.push({
        id: "web-search",
        title: isUrl ? `Mở trang web: ${raw}` : `Tìm trên Google: "${raw}"`,
        sub: url,
        badge: "Web",
        kind: "web",
        run: () => {
          api.launchTarget(url).catch(() => {});
          closeSelf();
        },
      });
    }

    return out;
  }, [query, apps, fileHits]);

  useEffect(() => setIdx(0), [query]);

  const pinnedShortcuts = [
    {
      label: "Explorer",
      icon: FolderOpen,
      color: "text-[#8AB4F8]",
      run: () => {
        api.focusMainModule("explorer").catch(() => {});
        closeSelf();
      },
    },
    {
      label: "TaskMgr",
      icon: Activity,
      color: "text-[#E2C285]",
      run: () => {
        api.focusMainModule("taskmgr").catch(() => {});
        closeSelf();
      },
    },
    {
      label: "Disk",
      icon: HardDrive,
      color: "text-[#8AB4F8]",
      run: () => {
        api.focusMainModule("disk").catch(() => {});
        closeSelf();
      },
    },
    {
      label: "Hiệu năng",
      icon: Zap,
      color: "text-[#E2C285]",
      run: () => {
        api.focusMainModule("perf").catch(() => {});
        closeSelf();
      },
    },
  ];

  const handlePowerClick = (action: "lock" | "sleep" | "restart" | "shutdown") => {
    if (action === "restart" || action === "shutdown") {
      if (confirmPower !== action) {
        setConfirmPower(action);
        return;
      }
    }
    api.systemPower(action).catch(() => {});
    closeSelf();
  };

  return (
    <div className="w-full h-full rounded-2xl bg-[#0E1017] border border-white/[0.15] border-t-white/[0.26] flex flex-col overflow-hidden">
      {/* Search Header */}
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
        <Search className="w-4 h-4 text-[#8AB4F8]" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") closeSelf();
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setIdx((v) => Math.min(v + 1, Math.max(0, results.length - 1)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIdx((v) => Math.max(v - 1, 0));
            } else if (e.key === "Enter" && results[idx]) {
              e.preventDefault();
              results[idx].run();
            }
          }}
          placeholder="Tìm kiếm..."
          className="flex-1 bg-transparent text-[14px] text-[#F4F4F6] placeholder-[#6B7280] outline-none"
        />
        <button
          type="button"
          onClick={closeSelf}
          className="font-mono text-[10.5px] px-2.5 py-0.5 rounded-full bg-white/[0.07] text-[#9CA3AF] hover:text-white"
        >
          ESC
        </button>
      </div>

      {/* 4 Core Tools Grid when search is empty */}
      {!query.trim() && (
        <div className="px-4 py-2.5 border-b border-white/[0.06]">
          <div className="grid grid-cols-4 gap-2">
            {pinnedShortcuts.map((p) => {
              const Icon = p.icon;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={p.run}
                  className="py-2.5 px-2 rounded-xl bg-white/[0.035] hover:bg-white/[0.085] border border-white/[0.06] flex flex-col items-center gap-1.5 transition-colors"
                >
                  <Icon className={`w-4.5 h-4.5 ${p.color}`} />
                  <span className="text-[11px] font-medium text-[#E5E7EB] truncate w-full text-center">
                    {p.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Installed Apps & Results */}
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {results.map((r, i) => (
          <button
            key={r.id}
            type="button"
            onMouseEnter={() => setIdx(i)}
            onClick={r.run}
            className={`w-full px-3.5 py-2 rounded-xl flex items-center justify-between text-left transition-colors ${
              i === idx
                ? "bg-[#8AB4F8]/16 border border-[#8AB4F8]/35 text-white"
                : "border border-transparent text-[#D1D5DB] hover:bg-white/[0.04]"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {r.kind === "calc" ? (
                <Calculator className="w-4 h-4 text-[#E2C285]" />
              ) : r.kind === "setting" ? (
                <Settings className="w-4 h-4 text-[#E2C285]" />
              ) : r.kind === "file" ? (
                <FolderOpen className="w-4 h-4 text-[#8AB4F8]" />
              ) : r.kind === "web" ? (
                <Globe className="w-4 h-4 text-[#8AB4F8]" />
              ) : (
                <AppWindow className="w-4 h-4 text-[#8AB4F8]" />
              )}
              <div className="min-w-0">
                <div className="text-[13px] font-medium truncate">{r.title}</div>
                <div className="text-[11px] text-[#8B93A3] truncate">{r.sub}</div>
              </div>
            </div>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] text-[#9CA3AF] shrink-0 ml-2">
              {r.badge}
            </span>
          </button>
        ))}
      </div>

      {/* Bottom Power & System Controls Bar */}
      <div className="px-4 py-2.5 border-t border-white/[0.08] bg-black/30 flex items-center justify-between gap-2 text-[11.5px]">
        <button
          type="button"
          onClick={() => {
            api.focusMainModule("shell").catch(() => {});
            closeSelf();
          }}
          className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] flex items-center gap-1.5"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#E2C285]" /> Cài đặt
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title="Khóa màn hình (Alt+L)"
            onClick={() => {
              closeSelf();
              api.openLockCurtain().catch(() => {});
            }}
            className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#8AB4F8] flex items-center justify-center"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Ngủ"
            onClick={() => handlePowerClick("sleep")}
            className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#E2C285] flex items-center justify-center"
          >
            <Moon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Khởi động lại"
            onClick={() => handlePowerClick("restart")}
            className={`h-8 rounded-lg flex items-center justify-center gap-1 transition-colors ${
              confirmPower === "restart"
                ? "px-2.5 bg-[#E2C285]/25 text-[#FDE68A] border border-[#E2C285]/45"
                : "w-8 bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB]"
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {confirmPower === "restart" && <span className="text-[11px]">Xác nhận</span>}
          </button>
          <button
            type="button"
            title="Tắt máy"
            onClick={() => handlePowerClick("shutdown")}
            className={`h-8 rounded-lg flex items-center justify-center gap-1 transition-colors ${
              confirmPower === "shutdown"
                ? "px-2.5 bg-[#F28B82]/30 text-[#FECACA] border border-[#F28B82]/50"
                : "w-8 bg-[#F28B82]/14 hover:bg-[#F28B82]/25 text-[#F28B82]"
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {confirmPower === "shutdown" && <span className="text-[11px]">Xác nhận</span>}
          </button>
        </div>
      </div>
    </div>
  );
}
