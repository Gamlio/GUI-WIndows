import {
  AppWindow,
  Check,
  Image,
  KeyRound,
  Lock,
  Monitor,
  Pin,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type {
  BackdropMode,
  HudStatus,
  HudWindowKind,
  IslandConfig,
  LockPublicState,
  PinnedAppItem,
} from "../lib/types";

interface DesktopShellModalProps {
  open: boolean;
  onClose: () => void;
  backdrop: BackdropMode;
  onChangeBackdrop: (mode: BackdropMode) => void;
  glassOpacity: number;
  onChangeGlassOpacity: (val: number) => void;
}

const MATERIALS: { id: BackdropMode; name: string }[] = [
  { id: "mica", name: "Mica" },
  { id: "mica_alt", name: "Mica Alt" },
  { id: "acrylic", name: "Acrylic" },
  { id: "solid", name: "Solid" },
];

const DEFAULT_ISLAND_CONFIG: IslandConfig = {
  showPinnedApps: true,
  hiddenPinnedNames: [],
  showPerfButton: true,
  showTrayButton: true,
  showHideButton: true,
  showTelemetryPill: true,
  showClockSeconds: true,
};

export function DesktopShellModal({
  open,
  onClose,
  backdrop,
  onChangeBackdrop,
  glassOpacity,
  onChangeGlassOpacity,
}: DesktopShellModalProps) {
  const [status, setStatus] = useState<HudStatus>({
    islandOpen: false,
    pillOpen: false,
    clockOpen: false,
    spotlightOpen: false,
    backdropMode: backdrop,
    autostartEnabled: false,
  });
  const [islandCfg, setIslandCfg] = useState<IslandConfig>(DEFAULT_ISLAND_CONFIG);
  const [pinnedApps, setPinnedApps] = useState<PinnedAppItem[]>([]);
  const [rescanning, setRescanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [lockState, setLockState] = useState<LockPublicState>({
    displayName: "Chủ nhân",
    authMode: "windows",
    hasPin: false,
    pinLength: 0,
    showOnStartup: false,
    idleMinutes: 0,
  });
  const [pinInput, setPinInput] = useState("");

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2600);
  };

  const refresh = () => {
    api.getHudStatus().then(setStatus).catch(() => {});
    api.getLockState().then(setLockState).catch(() => {});
    api.getIslandConfig().then(setIslandCfg).catch(() => {});
  };

  useEffect(() => {
    if (!open) return;
    refresh();
    api.listPinnedApps(false).then(setPinnedApps).catch(() => {});
    const id = setInterval(refresh, 2200);
    return () => clearInterval(id);
  }, [open]);

  if (!open) return null;

  const allDesktopOn = status.islandOpen && status.pillOpen && status.clockOpen;

  const saveCfg = async (next: IslandConfig) => {
    setIslandCfg(next);
    try {
      const saved = await api.saveIslandConfig(next);
      setIslandCfg(saved);
    } catch (e) {
      flash(String(e));
    }
  };

  const togglePinnedApp = (name: string) => {
    const low = name.toLowerCase();
    const exists = islandCfg.hiddenPinnedNames.some((n) => n.toLowerCase() === low);
    const nextHidden = exists
      ? islandCfg.hiddenPinnedNames.filter((n) => n.toLowerCase() !== low)
      : [...islandCfg.hiddenPinnedNames, low];
    saveCfg({ ...islandCfg, hiddenPinnedNames: nextHidden });
  };

  const handleRescanPinned = async () => {
    setRescanning(true);
    try {
      const list = await api.listPinnedApps(true);
      setPinnedApps(list);
      await api.saveIslandConfig(islandCfg);
      flash(`Đã quét ${list.length} ứng dụng ghim`);
    } catch (e) {
      flash(String(e));
    } finally {
      setRescanning(false);
    }
  };

  const toggleOne = async (kind: HudWindowKind) => {
    await api.toggleHud(kind).catch((e) => flash(String(e)));
    refresh();
  };

  const toggleAllBundle = async () => {
    const next = !allDesktopOn;
    await api.setDesktopBundle(next).catch((e) => flash(String(e)));
    flash(next ? "Đã bật Desktop" : "Đã tắt Desktop");
    refresh();
  };

  const handleApplyWallpaper = async () => {
    try {
      await api.applySilkWallpaper();
      flash("Đã đặt hình nền 4K");
    } catch (e) {
      flash(String(e));
    }
  };

  const handleAutostart = async () => {
    try {
      const enabled = await api.setAutostart(!status.autostartEnabled);
      flash(enabled ? "Đã bật tự khởi động" : "Đã tắt tự khởi động");
      refresh();
    } catch (e) {
      flash(String(e));
    }
  };

  const hiddenSet = new Set(islandCfg.hiddenPinnedNames.map((n) => n.toLowerCase()));

  const componentToggles: {
    id: string;
    label: string;
    on: boolean;
    onClick: () => void;
  }[] = [
    {
      id: "island",
      label: "Thanh Island",
      on: status.islandOpen,
      onClick: () => toggleOne("island"),
    },
    {
      id: "perf_btn",
      label: "Nút Hiệu năng",
      on: islandCfg.showPerfButton,
      onClick: () => saveCfg({ ...islandCfg, showPerfButton: !islandCfg.showPerfButton }),
    },
    {
      id: "tray_btn",
      label: "Khay chạy ngầm",
      on: islandCfg.showTrayButton,
      onClick: () => saveCfg({ ...islandCfg, showTrayButton: !islandCfg.showTrayButton }),
    },
    {
      id: "hide_btn",
      label: "Nút ẩn thanh",
      on: islandCfg.showHideButton,
      onClick: () => saveCfg({ ...islandCfg, showHideButton: !islandCfg.showHideButton }),
    },
    {
      id: "tel_pill",
      label: "Chỉ số CPU · RAM",
      on: islandCfg.showTelemetryPill,
      onClick: () => saveCfg({ ...islandCfg, showTelemetryPill: !islandCfg.showTelemetryPill }),
    },
    {
      id: "clock_sec",
      label: "Đồng hồ có giây",
      on: islandCfg.showClockSeconds,
      onClick: () => saveCfg({ ...islandCfg, showClockSeconds: !islandCfg.showClockSeconds }),
    },
    {
      id: "pill",
      label: "Dynamic Pill",
      on: status.pillOpen,
      onClick: () => toggleOne("pill"),
    },
    {
      id: "desktop_clock",
      label: "Đồng hồ Desktop",
      on: status.clockOpen,
      onClick: () => toggleOne("desktop_clock"),
    },
    {
      id: "autostart",
      label: "Chạy khi bật máy",
      on: status.autostartEnabled,
      onClick: handleAutostart,
    },
    {
      id: "bundle",
      label: "Trọn bộ Desktop",
      on: allDesktopOn,
      onClick: toggleAllBundle,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-[700px] max-w-[94vw] max-h-[88vh] rounded-2xl bg-[#101218]/[0.96] border border-white/[0.12] border-t-white/[0.22] shadow-[0_38px_100px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden"
      >
        {/* Minimal Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#8AB4F8]/20 to-[#E2C285]/20 border border-[#8AB4F8]/35 flex items-center justify-center text-[#E2C285]">
              <Monitor className="w-4 h-4" />
            </div>
            <span className="text-[14.5px] font-semibold text-[#F4F4F6]">
              Cài đặt Desktop
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.07]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* 1. Pinned Taskbar Apps */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#F4F4F6]">
                <Pin className="w-3.5 h-3.5 text-[#8AB4F8]" />
                App ghim Taskbar
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRescanPinned}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-[#D1D5DB] flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3 h-3 ${rescanning ? "animate-spin text-[#8AB4F8]" : ""}`} />
                  Quét lại
                </button>
                <button
                  type="button"
                  onClick={() => saveCfg({ ...islandCfg, showPinnedApps: !islandCfg.showPinnedApps })}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                    islandCfg.showPinnedApps
                      ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/45 text-[#BFDBFE]"
                      : "bg-white/[0.04] border-white/[0.08] text-[#8B93A3]"
                  }`}
                >
                  {islandCfg.showPinnedApps ? "Đang hiện" : "Đang ẩn"}
                </button>
              </div>
            </div>

            {pinnedApps.length === 0 ? (
              <div className="px-3 py-2.5 rounded-xl bg-white/[0.025] border border-white/[0.06] text-[11.5px] text-[#6B7280]">
                Không tìm thấy app ghim Taskbar
              </div>
            ) : (
              <div
                className={`grid grid-cols-2 sm:grid-cols-4 gap-2 transition-opacity ${
                  islandCfg.showPinnedApps ? "opacity-100" : "opacity-45"
                }`}
              >
                {pinnedApps.map((app) => {
                  const shown = !hiddenSet.has(app.name.toLowerCase());
                  return (
                    <button
                      key={app.lnkPath}
                      type="button"
                      onClick={() => togglePinnedApp(app.name)}
                      className={`px-2.5 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                        shown
                          ? "bg-[#8AB4F8]/[0.11] border-[#8AB4F8]/35 text-white"
                          : "bg-white/[0.02] border-white/[0.06] text-[#6B7280] hover:bg-white/[0.05]"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {app.iconDataUri ? (
                          <img
                            src={app.iconDataUri}
                            alt={app.name}
                            className="w-4 h-4 object-contain shrink-0"
                            draggable={false}
                          />
                        ) : (
                          <AppWindow className="w-4 h-4 text-[#8AB4F8] shrink-0" />
                        )}
                        <span className="text-[11.5px] truncate">{app.name}</span>
                      </span>
                      <span
                        className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 ${
                          shown
                            ? "bg-[#8AB4F8] text-[#090B10]"
                            : "bg-white/[0.06] text-transparent"
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Component Visibility Grid */}
          <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#F4F4F6]">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#E2C285]" />
              Ẩn / Hiện thành phần
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {componentToggles.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-[12px] transition-colors ${
                    item.on
                      ? "bg-[#8AB4F8]/[0.12] border-[#8AB4F8]/35 text-white"
                      : "bg-white/[0.025] border-white/[0.07] text-[#9CA3AF] hover:bg-white/[0.055]"
                  }`}
                >
                  <span className="truncate font-medium">{item.label}</span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md shrink-0 ${
                      item.on
                        ? "bg-[#8AB4F8]/22 text-[#BFDBFE]"
                        : "bg-white/[0.06] text-[#6B7280]"
                    }`}
                  >
                    {item.on ? "Bật" : "Tắt"}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Lock Screen */}
          <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#F4F4F6]">
                <Lock className="w-3.5 h-3.5 text-[#E2C285]" />
                Khóa màn hình
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    api
                      .syncWinLockWallpaper()
                      .then(() => flash("Đã đồng bộ nền Lock"))
                      .catch((e) => flash(String(e)));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-[#D1D5DB]"
                >
                  Đồng bộ nền Lock
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    api.openLockCurtain().catch(() => {});
                  }}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#8AB4F8] to-[#E2C285] text-[#090B10] text-[11px] font-bold"
                >
                  Khóa ngay
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    api
                      .saveLockSettings(
                        lockState.displayName,
                        !lockState.showOnStartup,
                        lockState.idleMinutes
                      )
                      .then(setLockState)
                      .catch((e) => flash(String(e)));
                  }}
                  className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between text-[12px] ${
                    lockState.showOnStartup
                      ? "bg-[#8AB4F8]/12 border-[#8AB4F8]/35 text-white"
                      : "bg-white/[0.025] border-white/[0.07] text-[#9CA3AF]"
                  }`}
                >
                  <span>Chào mừng khi bật máy</span>
                  <span className="font-mono text-[10px] text-[#E2C285]">
                    {lockState.showOnStartup ? "Bật" : "Tắt"}
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.025] border border-white/[0.07] text-[11.5px]">
                  <span className="text-[#9CA3AF]">Tự khóa</span>
                  <div className="flex items-center gap-1">
                    {[0, 3, 5, 10].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          api
                            .saveLockSettings(lockState.displayName, lockState.showOnStartup, m)
                            .then(setLockState)
                            .catch((e) => flash(String(e)));
                        }}
                        className={`px-2 py-0.5 rounded-md font-mono text-[11px] ${
                          lockState.idleMinutes === m
                            ? "bg-[#E2C285]/22 text-[#FDE68A] font-semibold"
                            : "text-[#8B93A3] hover:text-white hover:bg-white/[0.06]"
                        }`}
                      >
                        {m === 0 ? "Tắt" : `${m}p`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-white/[0.025] border border-white/[0.07] flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="flex items-center gap-1.5 font-medium text-[#E5E7EB]">
                    <KeyRound className="w-3.5 h-3.5 text-[#E2C285]" />
                    Xác thực (Win+L)
                  </span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        ["windows", "Mật khẩu Win"],
                        ["custom", "Riêng"],
                      ] as const
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          api
                            .setLockAuthMode(m)
                            .then((st) => {
                              setLockState(st);
                              flash(m === "windows" ? "Dùng mật khẩu Windows" : "Dùng mật khẩu riêng");
                            })
                            .catch((e) => flash(String(e)));
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10.5px] transition-colors ${
                          lockState.authMode === m
                            ? "bg-[#8AB4F8]/22 text-[#BFDBFE] font-semibold"
                            : "text-[#8B93A3] hover:text-white hover:bg-white/[0.06]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                {lockState.authMode === "custom" ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="password"
                      maxLength={32}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="Mật khẩu mới (4–32 ký tự)"
                      className="flex-1 h-7 px-2.5 rounded-lg bg-black/40 border border-white/[0.1] text-[11.5px] text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        api
                          .setLockPin(pinInput)
                          .then((st) => {
                            setLockState(st);
                            setPinInput("");
                            flash("Đã lưu mật khẩu riêng");
                          })
                          .catch((e) => flash(String(e)));
                      }}
                      className="h-7 px-3 rounded-lg bg-[#8AB4F8] text-[#090B10] text-[11px] font-bold"
                    >
                      Lưu
                    </button>
                  </div>
                ) : (
                  <div className="h-7 px-2.5 rounded-lg bg-[#86EFAC]/10 border border-[#86EFAC]/25 flex items-center text-[11px] text-[#86EFAC]">
                    Đang đồng bộ trực tiếp mật khẩu tài khoản Windows
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4. Surface & Wallpaper */}
          <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
            <div className="flex items-center justify-between gap-2 flex-wrap text-[12px]">
              <span className="font-semibold text-[#F4F4F6]">Nền kính & Hình nền</span>
              <div className="flex items-center gap-2 text-[#9CA3AF]">
                <input
                  type="range"
                  min={48}
                  max={94}
                  value={Math.round(glassOpacity * 100)}
                  onChange={(e) => onChangeGlassOpacity(Number(e.target.value) / 100)}
                  className="accent-[#8AB4F8] w-24"
                />
                <span className="font-mono text-white w-8 tabular text-[11px]">
                  {Math.round(glassOpacity * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleApplyWallpaper}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-[#E2C285] flex items-center gap-1"
                >
                  <Image className="w-3 h-3" /> Hình nền 4K
                </button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {MATERIALS.map((m) => {
                const active = backdrop === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChangeBackdrop(m.id)}
                    className={`py-2 px-3 rounded-xl border text-center text-[12px] font-medium transition-colors ${
                      active
                        ? "bg-[#8AB4F8]/16 border-[#8AB4F8]/45 text-white"
                        : "bg-white/[0.025] border-white/[0.07] text-[#9CA3AF] hover:bg-white/[0.055]"
                    }`}
                  >
                    {m.name}
                  </button>
                );
              })}
            </div>
          </div>

          {notice && (
            <div className="px-3 py-2 rounded-xl bg-[#8AB4F8]/14 border border-[#8AB4F8]/35 text-[12px] text-[#E0ECFF]">
              {notice}
            </div>
          )}

          <div className="pt-2 border-t border-white/[0.06] flex items-center justify-end">
            <button
              type="button"
              onClick={() => api.quitApp().catch(() => {})}
              className="px-3 py-1.5 rounded-lg bg-[#F28B82]/14 hover:bg-[#F28B82]/26 text-[#F28B82] text-[11.5px] font-medium"
            >
              Thoát Aether
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
