import { listen } from "@tauri-apps/api/event";
import {
  BatteryCharging,
  BookOpen,
  Coffee,
  Code2,
  ExternalLink,
  Fan,
  Film,
  Gamepad2,
  Keyboard,
  Monitor,
  Play,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import {
  ASUS_MODES,
  DISPLAY_COLOR_PRESETS,
  EQ_PRESETS,
  KB_EFFECTS,
} from "../lib/tufPresets";
import type { TufPerfConfig, TufTelemetry } from "../lib/types";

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

/**
 * Mẫu B — Floating Command Bento (opens at 0ms when clicking ⚡ on Island Taskbar or pressing Ctrl+Shift+P)
 * Instant 1-click Scenarios, Dual-Turbine Fan/Power, 144Hz/Color, TUF RGB LED, Audio EQ + 1-click full Studio!
 */
export function PerfBentoWindow() {
  const [cfg, setCfg] = useState<TufPerfConfig | null>(null);
  const [tel, setTel] = useState<TufTelemetry | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2400);
  };

  const pull = useCallback(() => {
    api.tufGetConfig().then(setCfg).catch(() => {});
    api.tufGetTelemetry().then(setTel).catch(() => {});
  }, []);

  useEffect(() => {
    pull();
    const id = setInterval(() => {
      api.tufGetTelemetry().then(setTel).catch(() => {});
    }, 1800);

    let unlisten: (() => void) | undefined;
    listen("perf_bento-opened", () => {
      pull();
    }).then((fn) => {
      unlisten = fn;
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") api.hidePerfBento().catch(() => {});
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(id);
      unlisten?.();
      window.removeEventListener("keydown", onKey);
    };
  }, [pull]);

  const applyScenario = async (id: string, name: string) => {
    setBusyId(id);
    try {
      const next = await api.tufApplyScenario(id);
      setCfg(next);
      flash(`Đã chuyển sang ${name}`);
      setTimeout(() => api.tufGetTelemetry().then(setTel).catch(() => {}), 350);
    } catch (e) {
      flash(String(e));
    } finally {
      setBusyId(null);
    }
  };

  const openFullStudio = () => {
    api.hidePerfBento().catch(() => {});
    api.focusMainModule("perf").catch(() => {});
  };

  const activeScenario = cfg?.scenarios.find((s) => s.id === cfg.activeScenarioId) ?? cfg?.scenarios[0];
  const quickColors = ["cinema", "fps", "coding", "night_book", "srgb"];
  const quickKbEffects = [0, 1, 101, 104, 106, 107];
  const quickEqs = ["flat", "cinema", "fps", "night"];

  return (
    <div className="w-full h-full rounded-[22px] bg-[#0E1017]/[0.97] border border-white/[0.14] border-t-white/[0.26] flex flex-col overflow-hidden select-none p-4 gap-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#8AB4F8] to-[#E2C285] text-[#090B10] flex items-center justify-center shrink-0">
            <Zap className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[14.5px] font-bold text-white flex items-center gap-2">
              <span>Hiệu năng · Chủ nhân</span>
              {toast && (
                <span className="text-[11px] font-medium text-[#FDE68A] truncate">{toast}</span>
              )}
            </div>
            <div className="font-mono text-[11px] text-[#8B93A3] tabular truncate">
              CPU {tel ? `${Math.round(tel.cpuTempC)}°C` : "—"} (
              {tel && tel.cpuFanRpm >= 0 ? `${tel.cpuFanRpm} RPM` : "Auto"}) · RTX 2050{" "}
              {tel ? `${Math.round(tel.gpuTempC)}°C` : "—"} (
              {tel && tel.gpuFanRpm >= 0 ? `${tel.gpuFanRpm} RPM` : "Auto"} ·{" "}
              {tel ? `${tel.gpuPowerW.toFixed(0)}W` : "—"}) · Pin {tel?.batteryPercent ?? 100}%
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activeScenario && activeScenario.tabs.length > 0 && (
            <button
              type="button"
              onClick={() =>
                api
                  .tufOpenScenarioTabs(activeScenario.id)
                  .then((n) => flash(`Đã mở ${n} tab (${activeScenario.name})`))
                  .catch(() => {})
              }
              className="h-8 px-3 rounded-xl bg-[#E2C285]/16 hover:bg-[#E2C285]/26 border border-[#E2C285]/40 text-[#FDE68A] text-[11.5px] font-semibold flex items-center gap-1.5"
            >
              <Play className="w-3 h-3" /> Mở bộ Tab
            </button>
          )}
          <button
            type="button"
            onClick={openFullStudio}
            className="h-8 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#F4F4F6] text-[11.5px] font-medium flex items-center gap-1.5"
          >
            Mở đầy đủ <ExternalLink className="w-3 h-3 text-[#8AB4F8]" />
          </button>
          <button
            type="button"
            onClick={() => api.hidePerfBento().catch(() => {})}
            className="w-8 h-8 rounded-xl text-[#8B93A3] hover:text-white hover:bg-white/[0.08] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 5 Scenarios Strip */}
      <div className="grid grid-cols-5 gap-2">
        {(cfg?.scenarios ?? []).slice(0, 5).map((sc) => {
          const Icon = scenarioIcon(sc.icon);
          const active = cfg?.activeScenarioId === sc.id;
          return (
            <button
              key={sc.id}
              type="button"
              disabled={busyId === sc.id}
              onClick={() => applyScenario(sc.id, sc.name)}
              className={`px-3 py-2.5 rounded-xl border text-left transition-all ${
                active
                  ? "bg-gradient-to-br from-[#8AB4F8]/20 to-[#E2C285]/16 border-[#E2C285]/50 text-white"
                  : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.07] text-[#D1D5DB]"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <Icon className={`w-4 h-4 ${active ? "text-[#E2C285]" : "text-[#8AB4F8]"}`} />
                <span className="font-mono text-[9.5px] text-[#8B93A3]">
                  {sc.hotkeySlot ? `^!${sc.hotkeySlot}` : ""}
                </span>
              </div>
              <div className="text-[12px] font-semibold mt-1.5 truncate">{sc.name}</div>
              <div className="text-[10px] text-[#8B93A3] truncate mt-0.5">{sc.subtitle}</div>
            </button>
          );
        })}
      </div>

      {/* 2x2 Bento Grid */}
      <div className="flex-1 min-h-0 grid grid-cols-2 gap-2.5">
        {/* Card 1: Turbin & Power */}
        <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-white flex items-center gap-1.5">
              <Fan className="w-3.5 h-3.5 text-[#8AB4F8]" /> Quạt & Nguồn
            </span>
            <button
              type="button"
              onClick={() => {
                if (!cfg) return;
                api
                  .tufSetThermalPolicy({
                    ...cfg.thermalPolicy,
                    smartEnabled: !cfg.thermalPolicy.smartEnabled,
                  })
                  .then(setCfg)
                  .catch(() => {});
              }}
              className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-medium border ${
                cfg?.thermalPolicy.smartEnabled
                  ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/42 text-[#BFDBFE]"
                  : "bg-white/[0.04] border-white/[0.08] text-[#8B93A3]"
              }`}
            >
              Smart Turbine: {cfg?.thermalPolicy.smartEnabled ? "BẬT" : "TẮT"}
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {ASUS_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() =>
                  api
                    .tufSetAsusMode(m.id)
                    .then((next) => {
                      setCfg(next);
                      flash(`Quạt ASUS → ${m.name}`);
                    })
                    .catch(() => {})
                }
                className={`h-8 rounded-xl text-[11.5px] border transition-colors ${
                  cfg?.asusMode === m.id
                    ? "bg-[#E2C285]/20 border-[#E2C285]/48 text-[#FDE68A] font-semibold"
                    : "bg-white/[0.035] hover:bg-white/[0.08] border-white/[0.07] text-[#D1D5DB]"
                }`}
              >
                {m.name}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <BatteryCharging className="w-3.5 h-3.5 text-[#86EFAC]" />
              <span className="text-[#9CA3AF]">Sạc pin:</span>
              {[60, 80, 100].map((lim) => (
                <button
                  key={lim}
                  type="button"
                  onClick={() => {
                    if (!cfg) return;
                    api
                      .tufSetPowerTuning(cfg.cpuBoost, cfg.maxCpuPct, cfg.gpuEco, lim)
                      .then((next) => {
                        setCfg(next);
                        flash(`Giới hạn sạc pin ${lim}%`);
                      })
                      .catch(() => {});
                  }}
                  className={`px-2 py-0.5 rounded-md font-mono text-[10.5px] border ${
                    cfg?.batteryLimit === lim
                      ? "bg-[#86EFAC]/16 border-[#86EFAC]/42 text-[#86EFAC] font-semibold"
                      : "bg-white/[0.04] border-white/[0.07] text-[#9CA3AF] hover:text-white"
                  }`}
                >
                  {lim}%
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                if (!cfg) return;
                const nextEco = !cfg.gpuEco;
                api
                  .tufSetPowerTuning(cfg.cpuBoost, cfg.maxCpuPct, nextEco, cfg.batteryLimit)
                  .then((next) => {
                    setCfg(next);
                    flash(nextEco ? "GPU Eco (chỉ Intel iGPU)" : "GPU Standard (RTX 2050 bật)");
                  })
                  .catch(() => {});
              }}
              className={`px-2.5 py-0.5 rounded-md text-[10.5px] border ${
                cfg?.gpuEco
                  ? "bg-[#86EFAC]/15 border-[#86EFAC]/38 text-[#86EFAC]"
                  : "bg-white/[0.04] border-white/[0.08] text-[#D1D5DB]"
              }`}
            >
              GPU: {cfg?.gpuEco ? "Eco" : "RTX Bật"}
            </button>
          </div>
        </div>

        {/* Card 2: Display Refresh Rate & Color */}
        <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-white flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-[#E2C285]" /> Màn hình & Màu
            </span>
            <span className="font-mono text-[11px] text-[#E2C285] tabular">
              {tel?.refreshHz ?? 144}Hz · {cfg?.color.kelvin ?? 6500}K
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(tel?.supportedHz ?? [60, 75, 144]).slice(-4).map((hz) => (
              <button
                key={hz}
                type="button"
                onClick={() =>
                  api
                    .tufSetRefreshRate(hz)
                    .then((applied) => {
                      flash(`Màn hình ${applied}Hz`);
                      api.tufGetTelemetry().then(setTel).catch(() => {});
                    })
                    .catch(() => {})
                }
                className={`px-2.5 h-7 rounded-lg font-mono text-[11px] border ${
                  tel?.refreshHz === hz
                    ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/45 text-white font-semibold"
                    : "bg-white/[0.035] hover:bg-white/[0.08] border-white/[0.07] text-[#9CA3AF]"
                }`}
              >
                {hz}Hz
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                if (!cfg) return;
                api.tufSetOverdrive(!cfg.overdrive).then(setCfg).catch(() => {});
              }}
              className={`ml-auto px-2.5 h-7 rounded-lg text-[11px] border ${
                cfg?.overdrive
                  ? "bg-[#E2C285]/18 border-[#E2C285]/42 text-[#FDE68A] font-medium"
                  : "bg-white/[0.035] border-white/[0.07] text-[#8B93A3]"
              }`}
            >
              Overdrive: {cfg?.overdrive ? "BẬT" : "TẮT"}
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {DISPLAY_COLOR_PRESETS.filter((p) => quickColors.includes(p.id)).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  api
                    .tufApplyColorGrade(preset.params)
                    .then((next) => {
                      setCfg(next);
                      flash(`Màu: ${preset.name}`);
                    })
                    .catch(() => {})
                }
                className={`px-2 py-1 rounded-lg text-[10.5px] border ${
                  cfg?.color.presetId === preset.id
                    ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/42 text-white font-semibold"
                    : "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-[#B8C0D0]"
                }`}
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        {/* Card 3: TUF Keyboard RGB */}
        <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-white flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5 text-[#8AB4F8]" /> Đèn bàn phím
            </span>
            <div className="flex items-center gap-1">
              {[0, 1, 2, 3].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => {
                    if (!cfg) return;
                    api
                      .tufApplyKeyboardRgb({ ...cfg.keyboard, brightness: lvl })
                      .then(setCfg)
                      .catch(() => {});
                  }}
                  className={`px-2 py-0.5 rounded-md font-mono text-[10.5px] border ${
                    cfg?.keyboard.brightness === lvl
                      ? "bg-[#E2C285]/22 border-[#E2C285]/45 text-[#FDE68A] font-semibold"
                      : "bg-white/[0.04] border-white/[0.07] text-[#8B93A3]"
                  }`}
                >
                  {lvl === 0 ? "Tắt" : `${lvl}/3`}
                </button>
              ))}
            </div>
          </div>

          <div
            className="h-8 rounded-xl px-3 flex items-center justify-between border text-[11px]"
            style={{
              background: `linear-gradient(90deg, ${tel?.kbLiveHex || "#8AB4F8"}30, ${
                cfg?.keyboard.color2 || "#E2C285"
              }28)`,
              borderColor: `${tel?.kbLiveHex || "#8AB4F8"}66`,
            }}
          >
            <span className="font-mono font-semibold text-white">
              [W A S D] · {KB_EFFECTS.find((e) => e.id === cfg?.keyboard.effect)?.name ?? "Tĩnh"}
            </span>
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/60"
              style={{ backgroundColor: tel?.kbLiveHex || cfg?.keyboard.color1 || "#8AB4F8" }}
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {KB_EFFECTS.filter((e) => quickKbEffects.includes(e.id)).map((fx) => (
              <button
                key={fx.id}
                type="button"
                onClick={() => {
                  if (!cfg) return;
                  api
                    .tufApplyKeyboardRgb({ ...cfg.keyboard, effect: fx.id })
                    .then((next) => {
                      setCfg(next);
                      flash(`LED: ${fx.name}`);
                    })
                    .catch(() => {});
                }}
                className={`px-2 py-1 rounded-lg text-[10.5px] border ${
                  cfg?.keyboard.effect === fx.id
                    ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/45 text-white font-semibold"
                    : "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-[#B8C0D0]"
                }`}
              >
                {fx.name}
              </button>
            ))}
          </div>
        </div>

        {/* Card 4: Audio EQ & Game Auto-Switch */}
        <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-white flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#E2C285]" /> Âm thanh & Tự động
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] border ${
                cfg?.autoSwitchGames
                  ? "bg-[#86EFAC]/14 border-[#86EFAC]/34 text-[#86EFAC]"
                  : "bg-white/[0.04] border-white/[0.08] text-[#8B93A3]"
              }`}
            >
              Auto-Game: {cfg?.autoSwitchGames ? "BẬT" : "TẮT"}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {EQ_PRESETS.filter((p) => quickEqs.includes(p.id)).map((eq) => (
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
                className={`h-8 rounded-xl text-[11px] border ${
                  cfg?.eqPreset === eq.id
                    ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/42 text-white font-semibold"
                    : "bg-white/[0.035] hover:bg-white/[0.08] border-white/[0.07] text-[#B8C0D0]"
                }`}
              >
                {eq.name}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => api.audioOpenDts().catch(() => {})}
                className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB]"
              >
                DTS:X ↗
              </button>
              <button
                type="button"
                onClick={() => api.audioOpenRealtek().catch(() => {})}
                className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB]"
              >
                Realtek ↗
              </button>
            </div>
            <button
              type="button"
              onClick={openFullStudio}
              className="text-[#8AB4F8] hover:underline font-medium"
            >
              Mixer & EQ →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
