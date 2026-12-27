import {
  BatteryCharging,
  BookOpen,
  Code2,
  Coffee,
  Cpu,
  ExternalLink,
  Fan,
  Film,
  Gamepad2,
  Globe,
  Keyboard,
  Mic,
  MicOff,
  Monitor,
  Play,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import {
  ASUS_MODES,
  CPU_BOOST_MODES,
  DISPLAY_COLOR_PRESETS,
  EQ_FREQS,
  EQ_PRESETS,
  KB_EFFECTS,
  KB_SWATCHES,
} from "../lib/tufPresets";
import type {
  AudioStudioSnapshot,
  ColorGradeParams,
  TufPerfConfig,
  TufTelemetry,
} from "../lib/types";

type SubTab = "turbine" | "display" | "audio" | "keyboard" | "tabs";

function scenarioIcon(icon: string) {
  switch (icon) {
    case "gamepad":
      return Gamepad2;
    case "code":
      return Code2;
    case "book":
      return BookOpen;
    case "coffee":
      return Coffee;
    case "film":
      return Film;
    default:
      return Zap;
  }
}

function evalTone(x: number, c: ColorGradeParams): number {
  let y = Math.pow(Math.max(0, Math.min(1, x)), 1 / Math.max(0.7, Math.min(1.4, c.gamma)));
  if (c.filmicSCurve > 0.001) {
    const s = y * y * (3 - 2 * y);
    y = y * (1 - c.filmicSCurve * 0.55) + s * (c.filmicSCurve * 0.55);
  }
  y = Math.max(0, Math.min(1, (y - 0.5) * c.contrast + 0.5));
  if (c.blackLift > 0.001) {
    const toe = c.blackLift * Math.pow(1 - y, 2.2) * Math.min(1, x * 16);
    y = Math.max(0, Math.min(1, y + toe));
  }
  return Math.max(0, Math.min(1, y * c.whiteCeiling));
}

const KB_ROWS = [
  ["ESC", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "DEL"],
  ["TAB", "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "BKSP"],
  ["CAP", "A", "S", "D", "F", "G", "H", "J", "K", "L", "ENTER"],
  ["SHIFT", "Z", "X", "C", "V", "B", "N", "M", ",", ".", "SHIFT"],
  ["CTRL", "FN", "WIN", "ALT", "SPACE", "ALT", "◀", "▼", "▶"],
];

const QUICK_TAB_CHIPS = [
  { title: "YouTube", url: "https://www.youtube.com" },
  { title: "TruyenFull", url: "https://truyenfull.vision" },
  { title: "MangaDex", url: "https://mangadex.org" },
  { title: "Webtoon", url: "https://www.webtoons.com" },
  { title: "GitHub", url: "https://github.com" },
  { title: "Google Scholar", url: "https://scholar.google.com" },
];

/**
 * Mẫu A — Full Studio Cockpit for ASUS TUF Gaming F15 (FX506HF)
 * 5 Scenarios + Live Telemetry + 5 Deep Hardware Sub-Tabs (Turbin · LUT 16-bit · Audio Mixer/EQ · TUF RGB · Tabs/Auto-Switch)
 */
export function PerformanceView() {
  const [subTab, setSubTab] = useState<SubTab>("turbine");
  const [cfg, setCfg] = useState<TufPerfConfig | null>(null);
  const [tel, setTel] = useState<TufTelemetry | null>(null);
  const [audioSnap, setAudioSnap] = useState<AudioStudioSnapshot | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Automation tab editor state
  const [editTabScenarioId, setEditTabScenarioId] = useState("relax");
  const [newTabTitle, setNewTabTitle] = useState("");
  const [newTabUrl, setNewTabUrl] = useState("");
  const [gamesText, setGamesText] = useState("");

  // Custom scenario quick modal
  const [showNewScenario, setShowNewScenario] = useState(false);
  const [customName, setCustomName] = useState("");

  const colorDebounce = useRef<number | null>(null);
  const brightDebounce = useRef<number | null>(null);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const pullConfig = useCallback(() => {
    api
      .tufGetConfig()
      .then((c) => {
        setCfg(c);
        setGamesText(c.gameProcesses.join(", "));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    pullConfig();
    const pullTel = () => {
      api.tufGetTelemetry().then(setTel).catch(() => {});
    };
    pullTel();
    const id = setInterval(pullTel, 1600);
    return () => clearInterval(id);
  }, [pullConfig]);

  useEffect(() => {
    if (subTab !== "audio") return;
    const pullAudio = () => {
      api.audioStudioSnapshot().then(setAudioSnap).catch(() => {});
    };
    pullAudio();
    const id = setInterval(pullAudio, 450);
    return () => clearInterval(id);
  }, [subTab]);

  const applyColorImmediate = (next: ColorGradeParams) => {
    setCfg((c) => (c ? { ...c, color: next } : c));
    if (colorDebounce.current) window.clearTimeout(colorDebounce.current);
    colorDebounce.current = window.setTimeout(() => {
      api.tufApplyColorGrade(next).then(setCfg).catch(() => {});
    }, 35);
  };

  const activeScenario = useMemo(
    () => cfg?.scenarios.find((s) => s.id === cfg.activeScenarioId) ?? cfg?.scenarios[0] ?? null,
    [cfg]
  );

  const editTabScenario = useMemo(
    () => cfg?.scenarios.find((s) => s.id === editTabScenarioId) ?? cfg?.scenarios[0] ?? null,
    [cfg, editTabScenarioId]
  );

  const lutPath = useMemo(() => {
    if (!cfg) return "";
    const pts: string[] = [];
    for (let i = 0; i <= 32; i++) {
      const x = i / 32;
      const y = evalTone(x, cfg.color);
      const px = 22 + x * 390;
      const py = 132 - y * 114;
      pts.push(`${i === 0 ? "M" : "L"} ${px.toFixed(1)} ${py.toFixed(1)}`);
    }
    return pts.join(" ");
  }, [cfg]);

  const kbLiveHex = tel?.kbLiveHex || cfg?.keyboard.color1 || "#8AB4F8";

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-y-auto p-5 space-y-4">
      {/* Header + Actions */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[17px] font-bold text-[#F4F4F6] flex items-center gap-2.5">
            <span>Hiệu năng · TUF F15</span>
            {tel?.autoSwitchedGame && (
              <span className="font-mono text-[10.5px] px-2.5 py-0.5 rounded-full bg-[#F28B82]/16 border border-[#F28B82]/35 text-[#F28B82]">
                Auto-Game: {tel.autoSwitchedGame}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {toast && (
            <span className="px-3 py-1.5 rounded-xl bg-[#E2C285]/16 border border-[#E2C285]/35 text-[11.5px] text-[#FDE68A]">
              {toast}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowNewScenario((v) => !v)}
            className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-[12px] text-[#E2C285] font-medium flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Lưu kịch bản
          </button>
          {activeScenario && activeScenario.tabs.length > 0 && (
            <button
              type="button"
              onClick={() =>
                api
                  .tufOpenScenarioTabs(activeScenario.id)
                  .then((n) => flash(`Đã mở ${n} tab (${activeScenario.name})`))
                  .catch(() => {})
              }
              className="h-9 px-4 rounded-xl bg-[#F4F4F6] hover:bg-white text-[#090B10] text-[12px] font-bold flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" /> Mở bộ Tab ({activeScenario.name})
            </button>
          )}
        </div>
      </div>

      {/* Inline Custom Scenario Creator */}
      {showNewScenario && cfg && (
        <div className="p-3.5 rounded-2xl bg-[#8AB4F8]/[0.09] border border-[#8AB4F8]/30 flex items-center gap-2.5 flex-wrap">
          <span className="text-[12px] text-[#DCE4F5]">Tên kịch bản mới (lưu toàn bộ Quạt/Hz/Màu/LED hiện tại):</span>
          <input
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="VD: Đọc Manga Đêm, Render Video..."
            className="flex-1 min-w-[200px] h-8 px-3 rounded-lg bg-black/40 border border-white/[0.12] text-[12px] text-white outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const name = customName.trim();
              if (!name) return;
              const id = `custom_${Date.now().toString(36)}`;
              api
                .tufUpsertScenario({
                  id,
                  name,
                  subtitle: `${ASUS_MODES.find((m) => m.id === cfg.asusMode)?.name ?? "Cân bằng"} · ${
                    tel?.refreshHz ?? 144
                  }Hz · ${cfg.color.kelvin}K`,
                  icon: "zap",
                  hotkeySlot: 0,
                  asusMode: cfg.asusMode,
                  powerOverlay: cfg.powerOverlay,
                  cpuBoost: cfg.cpuBoost,
                  maxCpuPct: cfg.maxCpuPct,
                  smartTurbine: cfg.thermalPolicy.smartEnabled,
                  refreshHz: tel?.refreshHz ?? 144,
                  brightness: tel?.brightness ?? 75,
                  overdrive: cfg.overdrive,
                  color: cfg.color,
                  eqPreset: cfg.eqPreset,
                  kbEffect: cfg.keyboard.effect,
                  kbColor1: cfg.keyboard.color1,
                  kbColor2: cfg.keyboard.color2,
                  syncKbRgb: true,
                  autoOpenTabs: false,
                  tabs: [],
                })
                .then((next) => {
                  setCfg(next);
                  setCustomName("");
                  setShowNewScenario(false);
                  flash(`Đã tạo kịch bản "${name}"`);
                })
                .catch((e) => flash(String(e)));
            }}
            className="h-8 px-3.5 rounded-lg bg-[#8AB4F8] text-[#090B10] text-[12px] font-bold"
          >
            Lưu kịch bản
          </button>
        </div>
      )}

      {/* Top 4 Live Telemetry Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl silk-sheet flex items-center justify-between">
          <div>
            <div className="text-[11px] text-[#8B93A3]">CPU · i5-11400H</div>
            <div className="font-mono text-[22px] font-bold text-[#8AB4F8] tabular mt-0.5">
              {tel ? `${Math.round(tel.cpuTempC)}°C` : "—"}
            </div>
            <div className="font-mono text-[11px] text-[#9CA3AF] tabular">
              Quạt CPU: {tel && tel.cpuFanRpm >= 0 ? `${tel.cpuFanRpm} RPM` : "Tự động"}
            </div>
          </div>
          <Cpu className="w-6 h-6 text-[#8AB4F8]/50" />
        </div>

        <div className="p-3.5 rounded-2xl silk-sheet flex items-center justify-between">
          <div>
            <div className="text-[11px] text-[#8B93A3]">GPU · RTX 2050</div>
            <div className="font-mono text-[22px] font-bold text-[#E2C285] tabular mt-0.5">
              {tel ? `${Math.round(tel.gpuTempC)}°C` : "—"}
            </div>
            <div className="font-mono text-[11px] text-[#9CA3AF] tabular">
              Quạt: {tel && tel.gpuFanRpm >= 0 ? `${tel.gpuFanRpm} RPM` : "Auto"} ·{" "}
              {tel ? `${tel.gpuPowerW.toFixed(1)}W` : "—"}
            </div>
          </div>
          <Fan className="w-6 h-6 text-[#E2C285]/50" />
        </div>

        <div className="p-3.5 rounded-2xl silk-sheet flex items-center justify-between">
          <div>
            <div className="text-[11px] text-[#8B93A3]">Màn hình 144Hz</div>
            <div className="font-mono text-[22px] font-bold text-white tabular mt-0.5">
              {tel?.refreshHz ?? 144} Hz
            </div>
            <div className="font-mono text-[11px] text-[#9CA3AF] tabular">
              {cfg?.color.kelvin ?? 6500}K · Sáng {tel?.brightness ?? 80}%
            </div>
          </div>
          <Monitor className="w-6 h-6 text-white/35" />
        </div>

        <div className="p-3.5 rounded-2xl silk-sheet flex items-center justify-between">
          <div>
            <div className="text-[11px] text-[#8B93A3]">Pin & Bảo vệ sạc</div>
            <div className="font-mono text-[22px] font-bold text-[#86EFAC] tabular mt-0.5">
              {tel?.batteryPercent ?? 100}%
            </div>
            <div className="text-[11px] text-[#9CA3AF]">
              Giới hạn sạc AC: <strong className="font-mono text-white">{cfg?.batteryLimit ?? 80}%</strong>
            </div>
          </div>
          <BatteryCharging className="w-6 h-6 text-[#86EFAC]/55" />
        </div>
      </div>

      {/* Scenarios Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {(cfg?.scenarios ?? []).map((sc) => {
          const Icon = scenarioIcon(sc.icon);
          const active = cfg?.activeScenarioId === sc.id;
          const isCustom = !["gaming", "coding", "research", "relax", "cinema"].includes(sc.id);
          return (
            <div
              key={sc.id}
              className={`relative rounded-2xl border transition-all ${
                active
                  ? "bg-gradient-to-br from-[#8AB4F8]/[0.16] to-[#E2C285]/[0.11] border-[#8AB4F8]/48"
                  : "bg-white/[0.028] hover:bg-white/[0.06] border-white/[0.07]"
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  api
                    .tufApplyScenario(sc.id)
                    .then((next) => {
                      setCfg(next);
                      flash(`Đã kích hoạt: ${sc.name}`);
                      setTimeout(() => api.tufGetTelemetry().then(setTel).catch(() => {}), 350);
                    })
                    .catch((e) => flash(String(e)))
                }
                className="w-full p-3 text-left"
              >
                <div className="flex items-center justify-between">
                  <Icon className={`w-4 h-4 ${active ? "text-[#E2C285]" : "text-[#8AB4F8]"}`} />
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-white/[0.07] text-[#9CA3AF]">
                    {active ? "Đang bật" : sc.hotkeySlot ? `Ctrl+Alt+${sc.hotkeySlot}` : "Tùy chỉnh"}
                  </span>
                </div>
                <div className="text-[13px] font-semibold text-white mt-2 truncate">{sc.name}</div>
                <div className="text-[11px] text-[#9CA3AF] truncate mt-0.5">{sc.subtitle}</div>
              </button>
              {isCustom && (
                <button
                  type="button"
                  title="Xóa kịch bản"
                  onClick={() =>
                    api.tufDeleteScenario(sc.id).then(setCfg).catch((e) => flash(String(e)))
                  }
                  className="absolute bottom-2 right-2 p-1 rounded-md text-[#8B93A3] hover:text-[#F28B82] hover:bg-white/[0.08]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* 5 Deep Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-white/[0.07] pb-2.5 flex-wrap">
        {[
          { id: "turbine" as const, icon: Fan, label: "Quạt & Nguồn" },
          { id: "display" as const, icon: Monitor, label: "Màn hình & Màu" },
          { id: "audio" as const, icon: Volume2, label: "Âm thanh & Mixer" },
          { id: "keyboard" as const, icon: Keyboard, label: "Đèn bàn phím" },
          { id: "tabs" as const, icon: Globe, label: "Tab & Auto-Game" },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-[12.5px] flex items-center gap-2 border transition-colors ${
                active
                  ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/42 text-white font-semibold"
                  : "bg-white/[0.03] border-white/[0.06] text-[#9CA3AF] hover:text-white hover:bg-white/[0.07]"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? "text-[#E2C285]" : ""}`} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: TURBINE & POWER ==================== */}
      {subTab === "turbine" && cfg && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 p-4 rounded-2xl silk-sheet space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[14px] font-semibold text-white">
                Quạt tự động & Chế độ
              </div>
              <button
                type="button"
                onClick={() =>
                  api
                    .tufSetThermalPolicy({
                      ...cfg.thermalPolicy,
                      smartEnabled: !cfg.thermalPolicy.smartEnabled,
                    })
                    .then(setCfg)
                    .catch(() => {})
                }
                className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold border ${
                  cfg.thermalPolicy.smartEnabled
                    ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/42 text-[#BFDBFE]"
                    : "bg-white/[0.04] border-white/[0.08] text-[#9CA3AF]"
                }`}
              >
                ● Smart Auto-Turbine: {cfg.thermalPolicy.smartEnabled ? "BẬT" : "TẮT"}
              </button>
            </div>

            {/* Live Thermal Curve Visual */}
            <svg viewBox="0 0 600 155" className="w-full h-[155px] rounded-xl bg-black/30 border border-white/[0.06]">
              <line x1="30" y1="30" x2="575" y2="30" stroke="rgba(255,255,255,0.06)" />
              <line x1="30" y1="75" x2="575" y2="75" stroke="rgba(255,255,255,0.06)" />
              <line x1="30" y1="120" x2="575" y2="120" stroke="rgba(255,255,255,0.1)" />
              {(() => {
                const x1 = 30 + ((cfg.thermalPolicy.balancedTempC - 35) / 60) * 530;
                const x2 = 30 + ((cfg.thermalPolicy.turboTempC - 35) / 60) * 530;
                const x3 = 30 + ((cfg.thermalPolicy.maxTempC - 35) / 60) * 530;
                return (
                  <>
                    <path
                      d={`M 30 125 L ${x1} 118 L ${x2} 72 L ${x3} 30 L 575 30`}
                      stroke="#8AB4F8"
                      strokeWidth="2.8"
                      fill="none"
                    />
                    <circle cx={x1} cy="118" r="6" fill="#0B0D14" stroke="#8AB4F8" strokeWidth="2.4" />
                    <circle cx={x2} cy="72" r="6" fill="#0B0D14" stroke="#E2C285" strokeWidth="2.4" />
                    <circle cx={x3} cy="30" r="6" fill="#0B0D14" stroke="#F28B82" strokeWidth="2.4" />
                    <text x={x1 - 24} y="106" fill="#9CA3AF" fontSize="11" fontFamily="Cascadia Code">
                      {cfg.thermalPolicy.balancedTempC}°C Cân bằng
                    </text>
                    <text x={x2 - 22} y="60" fill="#E2C285" fontSize="11" fontFamily="Cascadia Code">
                      {cfg.thermalPolicy.turboTempC}°C Turbo
                    </text>
                    <text x={Math.min(x3 - 26, 495)} y="20" fill="#F28B82" fontSize="11" fontFamily="Cascadia Code">
                      {cfg.thermalPolicy.maxTempC}°C Max
                    </text>
                  </>
                );
              })()}
            </svg>

            {/* Threshold Sliders */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11.5px]">
              {[
                {
                  label: "Ngưỡng Cân bằng",
                  val: cfg.thermalPolicy.balancedTempC,
                  min: 45,
                  max: 70,
                  set: (v: number) => ({ ...cfg.thermalPolicy, balancedTempC: v }),
                },
                {
                  label: "Ngưỡng Turbo",
                  val: cfg.thermalPolicy.turboTempC,
                  min: 62,
                  max: 86,
                  set: (v: number) => ({ ...cfg.thermalPolicy, turboTempC: v }),
                },
                {
                  label: "Khẩn cấp Max",
                  val: cfg.thermalPolicy.maxTempC,
                  min: 78,
                  max: 95,
                  set: (v: number) => ({ ...cfg.thermalPolicy, maxTempC: v }),
                },
                {
                  label: "Độ trễ hạ quạt",
                  val: cfg.thermalPolicy.hysteresisC,
                  min: 2,
                  max: 12,
                  set: (v: number) => ({ ...cfg.thermalPolicy, hysteresisC: v }),
                },
              ].map((s) => (
                <div key={s.label} className="space-y-1">
                  <div className="flex justify-between text-[#9CA3AF]">
                    <span>{s.label}</span>
                    <span className="font-mono text-[#E2C285]">{s.val}°C</span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    value={s.val}
                    onChange={(e) =>
                      api.tufSetThermalPolicy(s.set(Number(e.target.value))).then(setCfg).catch(() => {})
                    }
                    className="w-full accent-[#8AB4F8]"
                  />
                </div>
              ))}
            </div>

            {/* Manual 4-Tier Hardware Buttons */}
            <div className="grid grid-cols-4 gap-2 pt-1">
              {ASUS_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    api
                      .tufSetAsusMode(m.id)
                      .then((next) => {
                        setCfg(next);
                        flash(`Quạt → ${m.name}`);
                      })
                      .catch(() => {})
                  }
                  className={`py-2.5 rounded-xl text-[12.5px] border transition-colors ${
                    cfg.asusMode === m.id
                      ? "bg-[#E2C285]/20 border-[#E2C285]/50 text-[#FDE68A] font-bold"
                      : "bg-white/[0.035] hover:bg-white/[0.08] border-white/[0.07] text-[#D1D5DB]"
                  }`}
                >
                  {m.name}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="p-4 rounded-2xl silk-sheet space-y-3">
              <div className="text-[13.5px] font-semibold text-white">CPU Turbo Boost & Xung tối đa</div>
              <div className="grid grid-cols-2 gap-2">
                {CPU_BOOST_MODES.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      api
                        .tufSetPowerTuning(b.id, cfg.maxCpuPct, cfg.gpuEco, cfg.batteryLimit)
                        .then((next) => {
                          setCfg(next);
                          flash(`CPU Boost → ${b.name}`);
                        })
                        .catch(() => {})
                    }
                    className={`px-3 py-2 rounded-xl text-[11.5px] border text-left ${
                      cfg.cpuBoost === b.id
                        ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/42 text-white font-semibold"
                        : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.07] text-[#B8C0D0]"
                    }`}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
              <div className="pt-1 space-y-1">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[#9CA3AF]">Giới hạn xung CPU tối đa</span>
                  <span className="font-mono text-[#E2C285]">{cfg.maxCpuPct}%</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={100}
                  value={cfg.maxCpuPct}
                  onChange={(e) =>
                    api
                      .tufSetPowerTuning(cfg.cpuBoost, Number(e.target.value), cfg.gpuEco, cfg.batteryLimit)
                      .then(setCfg)
                      .catch(() => {})
                  }
                  className="w-full accent-[#8AB4F8]"
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl silk-sheet space-y-3">
              <div className="text-[13.5px] font-semibold text-white">GPU & Giới hạn sạc</div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { eco: false, label: "Standard (Bật RTX 2050)" },
                  { eco: true, label: "Eco (Chỉ Intel iGPU)" },
                ].map((opt) => (
                  <button
                    key={String(opt.eco)}
                    type="button"
                    onClick={() =>
                      api
                        .tufSetPowerTuning(cfg.cpuBoost, cfg.maxCpuPct, opt.eco, cfg.batteryLimit)
                        .then((next) => {
                          setCfg(next);
                          flash(opt.label);
                        })
                        .catch(() => {})
                    }
                    className={`py-2 rounded-xl text-[12px] border ${
                      cfg.gpuEco === opt.eco
                        ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/42 text-white font-semibold"
                        : "bg-white/[0.03] border-white/[0.07] text-[#9CA3AF]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="text-[11.5px] text-[#9CA3AF]">Ngưỡng ngừng sạc bảo vệ tuổi thọ pin:</div>
              <div className="grid grid-cols-3 gap-2">
                {[60, 80, 100].map((lim) => (
                  <button
                    key={lim}
                    type="button"
                    onClick={() =>
                      api
                        .tufSetPowerTuning(cfg.cpuBoost, cfg.maxCpuPct, cfg.gpuEco, lim)
                        .then((next) => {
                          setCfg(next);
                          flash(`Ngưỡng sạc pin: ${lim}%`);
                        })
                        .catch(() => {})
                    }
                    className={`py-2 rounded-xl font-mono text-[12px] border ${
                      cfg.batteryLimit === lim
                        ? "bg-[#86EFAC]/16 border-[#86EFAC]/45 text-[#86EFAC] font-bold"
                        : "bg-white/[0.03] border-white/[0.07] text-[#D1D5DB]"
                    }`}
                  >
                    {lim}%{lim === 80 ? " ★" : ""}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: DISPLAY & 16-BIT COLOR LUT ==================== */}
      {subTab === "display" && cfg && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 p-4 rounded-2xl silk-sheet space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="text-[14px] font-semibold text-white">Tần số quét, Overdrive & 10 Chế độ màu</div>
              <button
                type="button"
                onClick={() =>
                  api
                    .tufResetColorGrade()
                    .then((next) => {
                      setCfg(next);
                      flash("Đã khôi phục màu gốc 6500K");
                    })
                    .catch(() => {})
                }
                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#D1D5DB] flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Về 6500K gốc
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(tel?.supportedHz ?? [48, 60, 75, 100, 120, 144]).map((hz) => (
                <button
                  key={hz}
                  type="button"
                  onClick={() =>
                    api
                      .tufSetRefreshRate(hz)
                      .then((applied) => {
                        flash(`Đã chuyển màn hình sang ${applied}Hz`);
                        api.tufGetTelemetry().then(setTel).catch(() => {});
                      })
                      .catch((e) => flash(String(e)))
                  }
                  className={`px-3 h-8 rounded-xl font-mono text-[12px] border ${
                    tel?.refreshHz === hz
                      ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/45 text-white font-bold"
                      : "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-[#B8C0D0]"
                  }`}
                >
                  {hz}Hz
                </button>
              ))}
              <button
                type="button"
                onClick={() => api.tufSetOverdrive(!cfg.overdrive).then(setCfg).catch(() => {})}
                className={`ml-auto px-3 h-8 rounded-xl text-[11.5px] border ${
                  cfg.overdrive
                    ? "bg-[#E2C285]/18 border-[#E2C285]/45 text-[#FDE68A] font-semibold"
                    : "bg-white/[0.03] border-white/[0.07] text-[#9CA3AF]"
                }`}
              >
                Panel Overdrive: {cfg.overdrive ? "BẬT" : "TẮT"}
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[12px]">
                <span className="text-[#9CA3AF]">Độ sáng màn hình Laptop (WMI)</span>
                <span className="font-mono text-[#E2C285]">{tel?.brightness ?? 80}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                value={tel?.brightness ?? 80}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setTel((t) => (t ? { ...t, brightness: v } : t));
                  if (brightDebounce.current) window.clearTimeout(brightDebounce.current);
                  brightDebounce.current = window.setTimeout(() => {
                    api.setBrightness(v).catch(() => {});
                  }, 80);
                }}
                className="w-full accent-[#E2C285]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {DISPLAY_COLOR_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    api
                      .tufApplyColorGrade(p.params)
                      .then((next) => {
                        setCfg(next);
                        flash(`Áp dụng màu: ${p.name}`);
                      })
                      .catch(() => {})
                  }
                  className={`p-2.5 rounded-xl border text-left transition-colors ${
                    cfg.color.presetId === p.id
                      ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/45 text-white"
                      : "bg-white/[0.028] hover:bg-white/[0.07] border-white/[0.07] text-[#D1D5DB]"
                  }`}
                >
                  <div className="text-[12px] font-semibold">{p.name}</div>
                  <div className="text-[10.5px] text-[#8B93A3] mt-0.5 truncate">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 p-4 rounded-2xl silk-sheet space-y-3.5">
            <div className="text-[14px] font-semibold text-white">Đường cong & Tinh chỉnh màu</div>
            <svg viewBox="0 0 434 148" className="w-full h-[145px] rounded-xl bg-black/35 border border-white/[0.06]">
              <line x1="22" y1="132" x2="412" y2="18" stroke="rgba(255,255,255,0.14)" strokeDasharray="4 4" />
              <path d={lutPath} stroke="#8AB4F8" strokeWidth="2.6" fill="none" />
              <text x="28" y="28" fill="#E2C285" fontSize="11" fontFamily="Cascadia Code">
                {cfg.color.kelvin}K · Gamma {cfg.color.gamma.toFixed(2)} · S-Curve {Math.round(cfg.color.filmicSCurve * 100)}%
              </text>
            </svg>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11.5px]">
              {[
                { k: "Nhiệt độ màu", v: `${cfg.color.kelvin}K`, min: 2700, max: 7500, step: 50, cur: cfg.color.kelvin, set: (n: number) => ({ ...cfg.color, presetId: "custom", kelvin: n }) },
                { k: "Gamma", v: cfg.color.gamma.toFixed(2), min: 0.75, max: 1.35, step: 0.01, cur: cfg.color.gamma, set: (n: number) => ({ ...cfg.color, presetId: "custom", gamma: n }) },
                { k: "Contrast", v: cfg.color.contrast.toFixed(2), min: 0.85, max: 1.25, step: 0.01, cur: cfg.color.contrast, set: (n: number) => ({ ...cfg.color, presetId: "custom", contrast: n }) },
                { k: "FPS Shadow Boost", v: `+${Math.round(cfg.color.blackLift * 100)}%`, min: 0, max: 0.22, step: 0.01, cur: cfg.color.blackLift, set: (n: number) => ({ ...cfg.color, presetId: "custom", blackLift: n }) },
                { k: "S-Curve Điện ảnh", v: `${Math.round(cfg.color.filmicSCurve * 100)}%`, min: 0, max: 1, step: 0.02, cur: cfg.color.filmicSCurve, set: (n: number) => ({ ...cfg.color, presetId: "custom", filmicSCurve: n }) },
                { k: "Trần trắng chống chói", v: `${Math.round(cfg.color.whiteCeiling * 100)}%`, min: 0.74, max: 1, step: 0.01, cur: cfg.color.whiteCeiling, set: (n: number) => ({ ...cfg.color, presetId: "custom", whiteCeiling: n }) },
              ].map((s) => (
                <div key={s.k} className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#9CA3AF]">{s.k}</span>
                    <span className="font-mono text-[#E2C285]">{s.v}</span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={s.cur}
                    onChange={(e) => applyColorImmediate(s.set(Number(e.target.value)))}
                    className="w-full accent-[#8AB4F8]"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: DEEP AUDIO, PER-APP MIXER & 10-BAND EQ ==================== */}
      {subTab === "audio" && cfg && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 p-4 rounded-2xl silk-sheet space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="text-[14px] font-semibold text-white">Âm lượng, VU Meter & Bộ trộn từng App</div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => api.audioOpenDts().catch(() => {})}
                  className="px-2.5 py-1 rounded-lg bg-[#8AB4F8]/14 border border-[#8AB4F8]/32 text-[11px] text-[#BFDBFE] flex items-center gap-1"
                >
                  DTS:X Ultra <ExternalLink className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => api.audioOpenRealtek().catch(() => {})}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] text-[11px] text-[#D1D5DB] flex items-center gap-1"
                >
                  Realtek <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Live Stereo L/R VU Meter */}
            <div className="p-3 rounded-xl bg-black/30 border border-white/[0.06] space-y-1.5 font-mono text-[10.5px]">
              {[
                { lbl: "L", val: audioSnap?.peakLeft ?? 0 },
                { lbl: "R", val: audioSnap?.peakRight ?? 0 },
              ].map((ch) => (
                <div key={ch.lbl} className="flex items-center gap-2">
                  <span className="w-4 text-[#8B93A3]">{ch.lbl}</span>
                  <div className="flex-1 h-2 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-100"
                      style={{
                        width: `${Math.min(100, Math.round(ch.val * 100))}%`,
                        background: "linear-gradient(90deg, #8AB4F8, #E2C285)",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Stereo Balance + Mic Quick Control */}
            <div className="grid grid-cols-2 gap-3 text-[11.5px]">
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#9CA3AF]">Cân bằng Trái / Phải</span>
                  <span className="font-mono text-[#E2C285]">
                    {Math.round((audioSnap?.balance ?? 0) * 100)}
                  </span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={audioSnap?.balance ?? 0}
                  onChange={(e) => {
                    const b = Number(e.target.value);
                    setAudioSnap((s) => (s ? { ...s, balance: b } : s));
                    api.audioSetBalance(b).catch(() => {});
                  }}
                  className="w-full accent-[#8AB4F8]"
                />
              </div>

              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#9CA3AF]">Micro hệ thống</span>
                  <button
                    type="button"
                    onClick={() => api.audioSetMic(undefined, !(audioSnap?.micMuted ?? false)).catch(() => {})}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] flex items-center gap-1 ${
                      audioSnap?.micMuted ? "bg-[#F28B82]/20 text-[#F28B82]" : "bg-[#86EFAC]/16 text-[#86EFAC]"
                    }`}
                  >
                    {audioSnap?.micMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                    {audioSnap?.micMuted ? "Đã tắt" : `${audioSnap?.micVolume ?? 80}%`}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={audioSnap?.micVolume ?? 80}
                  onChange={(e) => api.audioSetMic(Number(e.target.value), false).catch(() => {})}
                  className="w-full accent-[#86EFAC]"
                />
              </div>
            </div>

            {/* Per-App WASAPI Sessions */}
            <div className="space-y-1.5">
              <div className="text-[12px] font-medium text-[#9CA3AF]">
                Bộ trộn từng ứng dụng đang phát ({audioSnap?.sessions.length ?? 0})
              </div>
              {(audioSnap?.sessions ?? []).length === 0 ? (
                <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.05] text-center text-[12px] text-[#6B7280]">
                  Mở YouTube, nhạc hoặc game để chỉnh âm lượng từng ứng dụng độc lập tại đây.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[190px] overflow-y-auto pr-1">
                  {(audioSnap?.sessions ?? []).map((sess) => (
                    <div
                      key={sess.pid}
                      className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] flex items-center gap-3"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          api.audioSetAppSession(sess.pid, undefined, !sess.muted).catch(() => {})
                        }
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          sess.muted ? "bg-[#F28B82]/18 text-[#F28B82]" : "bg-white/[0.06] text-[#8AB4F8]"
                        }`}
                      >
                        {sess.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between text-[12px] mb-1">
                          <span className="truncate font-medium text-white">{sess.name}</span>
                          <span className="font-mono text-[#E2C285] tabular">{sess.volumePercent}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={sess.volumePercent}
                          onChange={(e) =>
                            api.audioSetAppSession(sess.pid, Number(e.target.value), false).catch(() => {})
                          }
                          className="w-full h-1.5 accent-[#8AB4F8]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 10-Band EQ */}
          <div className="lg:col-span-6 p-4 rounded-2xl silk-sheet space-y-3.5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <div className="text-[14px] font-semibold text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#E2C285]" /> Equalizer 10 băng tần (31Hz – 16kHz)
                </div>
                <span className="font-mono text-[10.5px] text-[#8B93A3]">
                  {audioSnap?.eqApoInstalled ? "Equalizer APO: Đồng bộ 0ms" : "Lưu cấu hình sẵn sàng"}
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap mt-3">
                {EQ_PRESETS.map((eq) => (
                  <button
                    key={eq.id}
                    type="button"
                    onClick={() =>
                      api
                        .audioApplyEq(eq.id, eq.bands)
                        .then(() => {
                          setCfg((c) => (c ? { ...c, eqPreset: eq.id, eqBandsDb: eq.bands } : c));
                          flash(`EQ → ${eq.name}`);
                        })
                        .catch(() => {})
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11.5px] border ${
                      cfg.eqPreset === eq.id
                        ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/45 text-white font-semibold"
                        : "bg-white/[0.03] border-white/[0.07] text-[#B8C0D0]"
                    }`}
                  >
                    {eq.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-10 gap-2 pt-2">
              {EQ_FREQS.map((freq, idx) => {
                const db = cfg.eqBandsDb[idx] ?? 0;
                return (
                  <div key={freq} className="flex flex-col items-center gap-1.5">
                    <span className="font-mono text-[9.5px] text-[#E2C285] tabular">
                      {db > 0 ? `+${db.toFixed(0)}` : db.toFixed(0)}
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={db}
                      onChange={(e) => {
                        const next = [...cfg.eqBandsDb];
                        next[idx] = Number(e.target.value);
                        setCfg((c) => (c ? { ...c, eqPreset: "custom", eqBandsDb: next } : c));
                        api.audioApplyEq("custom", next).catch(() => {});
                      }}
                      className="h-28 accent-[#8AB4F8]"
                      style={{ writingMode: "vertical-lr", direction: "rtl" }}
                    />
                    <span className="font-mono text-[9.5px] text-[#8B93A3]">{freq}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: ASUS TUF RGB KEYBOARD (12 MODES) ==================== */}
      {subTab === "keyboard" && cfg && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 p-4 rounded-2xl silk-sheet space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-[14px] font-semibold text-white">Bàn phím TUF F15</div>
            </div>

            {/* Live Backlit TUF Keyboard Deck */}
            <div
              className="p-3.5 rounded-2xl bg-[#080A10] border space-y-1.5 transition-all duration-150"
              style={{
                borderColor: `${kbLiveHex}66`,
                boxShadow:
                  cfg.keyboard.brightness > 0
                    ? `0 0 ${14 + cfg.keyboard.brightness * 12}px ${kbLiveHex}28`
                    : "none",
              }}
            >
              {KB_ROWS.map((row, rIdx) => (
                <div key={rIdx} className="flex gap-1">
                  {row.map((k, kIdx) => {
                    const isWasd = k === "W" || k === "A" || k === "S" || k === "D";
                    const grow = k === "SPACE" ? "flex-[4.5]" : k === "SHIFT" || k === "ENTER" ? "flex-[1.6]" : "flex-1";
                    return (
                      <div
                        key={`${rIdx}-${kIdx}`}
                        className={`${grow} h-7 rounded-md text-[9.5px] font-mono flex items-center justify-center border transition-colors duration-150`}
                        style={{
                          borderColor:
                            cfg.keyboard.brightness === 0
                              ? "rgba(255,255,255,0.08)"
                              : isWasd
                              ? kbLiveHex
                              : `${kbLiveHex}55`,
                          backgroundColor:
                            cfg.keyboard.brightness === 0
                              ? "rgba(255,255,255,0.03)"
                              : isWasd
                              ? `${kbLiveHex}38`
                              : `${kbLiveHex}14`,
                          color: isWasd ? "#FFFFFF" : "#D1D5DB",
                        }}
                      >
                        {k}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* 12 Modes Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {KB_EFFECTS.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() =>
                    api
                      .tufApplyKeyboardRgb({ ...cfg.keyboard, effect: fx.id })
                      .then((next) => {
                        setCfg(next);
                        flash(`LED TUF → ${fx.name}`);
                      })
                      .catch(() => {})
                  }
                  className={`px-3 py-2 rounded-xl border text-left text-[11.5px] flex items-center justify-between ${
                    cfg.keyboard.effect === fx.id
                      ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/48 text-white font-semibold"
                      : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.07] text-[#D1D5DB]"
                  }`}
                >
                  <span className="truncate">{fx.name}</span>
                  <span className="font-mono text-[9.5px] text-[#8B93A3]">
                    {fx.kind === "hw" ? "Gốc" : "Live"}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 p-4 rounded-2xl silk-sheet space-y-4">
            <div className="text-[14px] font-semibold text-white">Màu sắc & Độ sáng</div>

            {[
              { label: "Màu chính (Màu 1)", key: "color1" as const, val: cfg.keyboard.color1 },
              { label: "Màu phụ (Màu 2 — cho hiệu ứng Pha / Nháy / Nhạc)", key: "color2" as const, val: cfg.keyboard.color2 },
            ].map((picker) => (
              <div key={picker.key} className="space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#9CA3AF]">{picker.label}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={picker.val}
                      onChange={(e) =>
                        api
                          .tufApplyKeyboardRgb({ ...cfg.keyboard, [picker.key]: e.target.value })
                          .then(setCfg)
                          .catch(() => {})
                      }
                      className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-[#E2C285]">{picker.val}</span>
                  </div>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {KB_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() =>
                        api
                          .tufApplyKeyboardRgb({ ...cfg.keyboard, [picker.key]: hex })
                          .then(setCfg)
                          .catch(() => {})
                      }
                      style={{ backgroundColor: hex }}
                      className={`h-6 rounded-lg border-2 transition-transform hover:scale-105 ${
                        picker.val.toLowerCase() === hex.toLowerCase()
                          ? "border-white"
                          : "border-transparent"
                      }`}
                    />
                  ))}
                </div>
              </div>
            ))}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <div className="text-[11.5px] text-[#9CA3AF]">Độ sáng</div>
                <div className="grid grid-cols-4 gap-1">
                  {[0, 1, 2, 3].map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() =>
                        api.tufApplyKeyboardRgb({ ...cfg.keyboard, brightness: lvl }).then(setCfg).catch(() => {})
                      }
                      className={`h-8 rounded-lg font-mono text-[11px] border ${
                        cfg.keyboard.brightness === lvl
                          ? "bg-[#E2C285]/22 border-[#E2C285]/48 text-[#FDE68A] font-bold"
                          : "bg-white/[0.03] border-white/[0.07] text-[#9CA3AF]"
                      }`}
                    >
                      {lvl === 0 ? "Tắt" : lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11.5px] text-[#9CA3AF]">Tốc độ hiệu ứng</div>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { id: 0, l: "Chậm" },
                    { id: 1, l: "Vừa" },
                    { id: 2, l: "Nhanh" },
                  ].map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        api.tufApplyKeyboardRgb({ ...cfg.keyboard, speed: sp.id }).then(setCfg).catch(() => {})
                      }
                      className={`h-8 rounded-lg text-[11px] border ${
                        cfg.keyboard.speed === sp.id
                          ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/45 text-white font-semibold"
                          : "bg-white/[0.03] border-white/[0.07] text-[#9CA3AF]"
                      }`}
                    >
                      {sp.l}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="text-[11.5px] text-[#9CA3AF]">Đèn theo trạng thái nguồn</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ["awake", "Awake"],
                    ["boot", "Boot"],
                    ["sleep", "Sleep"],
                    ["shutdown", "Tắt máy"],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() =>
                      api
                        .tufApplyKeyboardRgb({ ...cfg.keyboard, [k]: !cfg.keyboard[k] })
                        .then(setCfg)
                        .catch(() => {})
                    }
                    className={`h-8 rounded-lg text-[11px] border ${
                      cfg.keyboard[k]
                        ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/42 text-white font-semibold"
                        : "bg-white/[0.03] border-white/[0.07] text-[#8B93A3]"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 5: WORKSPACE TABS & AUTO-SWITCH GAME ==================== */}
      {subTab === "tabs" && cfg && editTabScenario && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 p-4 rounded-2xl silk-sheet space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[14px] font-semibold text-white">Bộ Tab mở nhanh theo Kịch bản</div>
              <div className="flex items-center gap-1.5">
                {cfg.scenarios.slice(0, 5).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setEditTabScenarioId(s.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] border ${
                      editTabScenario.id === s.id
                        ? "bg-[#E2C285]/20 border-[#E2C285]/45 text-[#FDE68A] font-semibold"
                        : "bg-white/[0.03] border-white/[0.07] text-[#9CA3AF]"
                    }`}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[12px]">
              <span className="text-[#D1D5DB]">Tự động mở tất cả tab khi chuyển sang "{editTabScenario.name}"</span>
              <button
                type="button"
                onClick={() =>
                  api
                    .tufSaveAutomation(
                      editTabScenario.id,
                      !editTabScenario.autoOpenTabs,
                      editTabScenario.tabs,
                      cfg.autoSwitchGames,
                      cfg.restoreAfterGame,
                      cfg.gameProcesses
                    )
                    .then(setCfg)
                    .catch(() => {})
                }
                className={`px-3 py-1 rounded-full font-mono text-[11px] ${
                  editTabScenario.autoOpenTabs
                    ? "bg-[#8AB4F8]/22 text-white font-bold"
                    : "bg-white/[0.07] text-[#8B93A3]"
                }`}
              >
                {editTabScenario.autoOpenTabs ? "BẬT" : "TẮT"}
              </button>
            </div>

            {/* Quick Add Chips */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {QUICK_TAB_CHIPS.map((chip) => (
                <button
                  key={chip.url}
                  type="button"
                  onClick={() => {
                    const nextTabs = [
                      ...editTabScenario.tabs,
                      { title: chip.title, url: chip.url, enabled: true },
                    ];
                    api
                      .tufSaveAutomation(
                        editTabScenario.id,
                        editTabScenario.autoOpenTabs,
                        nextTabs,
                        cfg.autoSwitchGames,
                        cfg.restoreAfterGame,
                        cfg.gameProcesses
                      )
                      .then(setCfg)
                      .catch(() => {});
                  }}
                  className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-[11px] text-[#D1D5DB]"
                >
                  + {chip.title}
                </button>
              ))}
            </div>

            {/* Tab List */}
            <div className="space-y-1.5 max-h-[165px] overflow-y-auto">
              {editTabScenario.tabs.map((tab, idx) => (
                <div
                  key={`${tab.url}-${idx}`}
                  className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between gap-2 text-[12px]"
                >
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tab.enabled}
                      onChange={() => {
                        const nextTabs = editTabScenario.tabs.map((t, i) =>
                          i === idx ? { ...t, enabled: !t.enabled } : t
                        );
                        api
                          .tufSaveAutomation(
                            editTabScenario.id,
                            editTabScenario.autoOpenTabs,
                            nextTabs,
                            cfg.autoSwitchGames,
                            cfg.restoreAfterGame,
                            cfg.gameProcesses
                          )
                          .then(setCfg)
                          .catch(() => {});
                      }}
                      className="accent-[#8AB4F8]"
                    />
                    <span className="font-medium text-white truncate">{tab.title}</span>
                    <span className="text-[11px] text-[#6B7280] truncate">{tab.url}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextTabs = editTabScenario.tabs.filter((_, i) => i !== idx);
                      api
                        .tufSaveAutomation(
                          editTabScenario.id,
                          editTabScenario.autoOpenTabs,
                          nextTabs,
                          cfg.autoSwitchGames,
                          cfg.restoreAfterGame,
                          cfg.gameProcesses
                        )
                        .then(setCfg)
                        .catch(() => {});
                    }}
                    className="p-1 text-[#8B93A3] hover:text-[#F28B82]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Custom URL Input */}
            <div className="flex items-center gap-2">
              <input
                value={newTabTitle}
                onChange={(e) => setNewTabTitle(e.target.value)}
                placeholder="Tên tab..."
                className="w-36 h-8 px-2.5 rounded-lg bg-black/40 border border-white/[0.1] text-[12px] text-white outline-none"
              />
              <input
                value={newTabUrl}
                onChange={(e) => setNewTabUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 h-8 px-2.5 rounded-lg bg-black/40 border border-white/[0.1] text-[12px] text-white outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newTabUrl.trim()) return;
                  const url = newTabUrl.startsWith("http") ? newTabUrl.trim() : `https://${newTabUrl.trim()}`;
                  const nextTabs = [
                    ...editTabScenario.tabs,
                    { title: newTabTitle.trim() || url, url, enabled: true },
                  ];
                  api
                    .tufSaveAutomation(
                      editTabScenario.id,
                      editTabScenario.autoOpenTabs,
                      nextTabs,
                      cfg.autoSwitchGames,
                      cfg.restoreAfterGame,
                      cfg.gameProcesses
                    )
                    .then((next) => {
                      setCfg(next);
                      setNewTabTitle("");
                      setNewTabUrl("");
                    })
                    .catch(() => {});
                }}
                className="h-8 px-3 rounded-lg bg-[#8AB4F8] text-[#090B10] text-[12px] font-bold"
              >
                Thêm
              </button>
            </div>
          </div>

          {/* Auto-Switch Game Rules */}
          <div className="lg:col-span-5 p-4 rounded-2xl silk-sheet space-y-3.5">
            <div className="text-[14px] font-semibold text-white">Tự động nhận diện Game (Auto-Switch)</div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() =>
                  api
                    .tufSaveAutomation(
                      editTabScenario.id,
                      editTabScenario.autoOpenTabs,
                      editTabScenario.tabs,
                      !cfg.autoSwitchGames,
                      cfg.restoreAfterGame,
                      cfg.gameProcesses
                    )
                    .then(setCfg)
                    .catch(() => {})
                }
                className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between text-[12px] ${
                  cfg.autoSwitchGames
                    ? "bg-[#86EFAC]/12 border-[#86EFAC]/38 text-white"
                    : "bg-white/[0.03] border-white/[0.07] text-[#9CA3AF]"
                }`}
              >
                <span>Tự bật chế độ Chơi game khi mở Game</span>
                <span className="font-mono text-[11px]">{cfg.autoSwitchGames ? "BẬT" : "TẮT"}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  api
                    .tufSaveAutomation(
                      editTabScenario.id,
                      editTabScenario.autoOpenTabs,
                      editTabScenario.tabs,
                      cfg.autoSwitchGames,
                      !cfg.restoreAfterGame,
                      cfg.gameProcesses
                    )
                    .then(setCfg)
                    .catch(() => {})
                }
                className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between text-[12px] ${
                  cfg.restoreAfterGame
                    ? "bg-[#8AB4F8]/14 border-[#8AB4F8]/38 text-white"
                    : "bg-white/[0.03] border-white/[0.07] text-[#9CA3AF]"
                }`}
              >
                <span>Tự quay về kịch bản cũ khi thoát Game</span>
                <span className="font-mono text-[11px]">{cfg.restoreAfterGame ? "BẬT" : "TẮT"}</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11.5px] text-[#9CA3AF]">Danh sách file .exe nhận diện tự động (cách nhau dấu phẩy):</div>
              <textarea
                rows={4}
                value={gamesText}
                onChange={(e) => setGamesText(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-black/40 border border-white/[0.1] font-mono text-[11.5px] text-[#E5E7EB] outline-none resize-none"
              />
              <button
                type="button"
                onClick={() => {
                  const list = gamesText
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);
                  api
                    .tufSaveAutomation(
                      editTabScenario.id,
                      editTabScenario.autoOpenTabs,
                      editTabScenario.tabs,
                      cfg.autoSwitchGames,
                      cfg.restoreAfterGame,
                      list
                    )
                    .then((next) => {
                      setCfg(next);
                      flash(`Đã lưu ${list.length} tiến trình game`);
                    })
                    .catch(() => {});
                }}
                className="w-full h-9 rounded-xl bg-[#E2C285]/20 hover:bg-[#E2C285]/30 border border-[#E2C285]/45 text-[#FDE68A] text-[12px] font-semibold"
              >
                Lưu danh sách Game Auto-Switch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
