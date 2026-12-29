import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity,
  Download,
  FileImage,
  FileMusic,
  FileText,
  FileVideo,
  FolderOpen,
  HardDrive,
  Home,
  Monitor,
  Sparkles,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { DesktopShellModal } from "./components/DesktopShellModal";
import { TitleBar } from "./components/TitleBar";
import { CalendarFlyoutWindow } from "./hud/CalendarFlyoutWindow";
import { LockCurtainWindow } from "./hud/LockCurtainWindow";
import { PerfBentoWindow } from "./hud/PerfBentoWindow";
import { QuickFlyoutWindow } from "./hud/QuickFlyoutWindow";
import { TrayOverflowWindow } from "./hud/TrayOverflowWindow";
import {
  DesktopClockWindow,
  DynamicPillWindow,
  IslandTaskbarWindow,
  SpotlightWindow,
} from "./hud/HudWindows";
import { api, formatBytes } from "./lib/api";
import type {
  BackdropMode,
  DriveInfo,
  MiniTelemetry,
  ModuleId,
  QuickAccessItem,
} from "./lib/types";
import { DiskAnalyzerView } from "./modules/DiskAnalyzerView";
import { ExplorerView } from "./modules/ExplorerView";
import { PerformanceView } from "./modules/PerformanceView";
import { TaskManagerView } from "./modules/TaskManagerView";

function getWindowKind(): string {
  try {
    const label = getCurrentWindow().label;
    if (label) return label;
  } catch {
    // fallback for browser preview
  }
  const params = new URLSearchParams(window.location.search);
  return params.get("window") || "main";
}

function quickIcon(name: string) {
  const cls = "w-3.5 h-3.5 shrink-0";
  switch (name) {
    case "home":
      return <Home className={`${cls} text-[#8AB4F8]`} />;
    case "monitor":
      return <Monitor className={`${cls} text-[#E2C285]`} />;
    case "download":
      return <Download className={`${cls} text-[#8AB4F8]`} />;
    case "image":
      return <FileImage className={`${cls} text-[#E2C285]`} />;
    case "film":
      return <FileVideo className={`${cls} text-[#9CA3AF]`} />;
    case "music":
      return <FileMusic className={`${cls} text-[#E2C285]`} />;
    default:
      return <FileText className={`${cls} text-[#9CA3AF]`} />;
  }
}

function MainSuite() {
  const [perfOnly, setPerfOnly] = useState<boolean | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleId>("explorer");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shellModalOpen, setShellModalOpen] = useState(false);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [quickAccess, setQuickAccess] = useState<QuickAccessItem[]>([]);
  const [telemetry, setTelemetry] = useState<MiniTelemetry | null>(null);
  const [backdrop, setBackdrop] = useState<BackdropMode>("mica");
  const [glassOpacity, setGlassOpacity] = useState(0.78);
  const [pendingExplorerPath, setPendingExplorerPath] = useState<string | null>(null);

  useEffect(() => {
    api
      .isPerfOnly()
      .then((v) => {
        setPerfOnly(v);
        if (v) setActiveModule("perf");
      })
      .catch(() => setPerfOnly(false));
  }, []);

  useEffect(() => {
    if (perfOnly !== false) return;
    api.getDrives().then(setDrives).catch(() => {});
    api.getQuickAccess().then(setQuickAccess).catch(() => {});
    const pullTel = () => {
      api.getMiniTelemetry().then(setTelemetry).catch(() => {});
    };
    pullTel();
    const id = setInterval(pullTel, 2200);
    return () => clearInterval(id);
  }, [perfOnly]);

  useEffect(() => {
    if (perfOnly !== false) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.ctrlKey && e.key === "1") {
        e.preventDefault();
        setActiveModule("explorer");
      } else if (e.ctrlKey && e.key === "2") {
        e.preventDefault();
        setActiveModule("taskmgr");
      } else if (e.ctrlKey && e.key === "3") {
        e.preventDefault();
        setActiveModule("disk");
      } else if (e.ctrlKey && e.key === "4") {
        e.preventDefault();
        setActiveModule("perf");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [perfOnly]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<string>("switch-module", (e) => {
      if (perfOnly) {
        setActiveModule("perf");
        return;
      }
      const m = e.payload;
      if (m === "explorer" || m === "taskmgr" || m === "disk" || m === "perf") {
        setActiveModule(m);
      } else if (m === "shell") {
        setShellModalOpen(true);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [perfOnly]);

  const handleChangeBackdrop = async (mode: BackdropMode) => {
    setBackdrop(mode);
    await api.setBackdrop(mode).catch(() => {});
  };

  const openPathInExplorer = (path: string) => {
    setPendingExplorerPath(path);
    setActiveModule("explorer");
  };

  const primaryDrivePct = drives[0] ? `${Math.round(drives[0].usedPercent)}%` : "—";

  const navItems: {
    id: ModuleId;
    label: string;
    meta: string;
    icon: typeof FolderOpen;
  }[] = [
    {
      id: "explorer",
      label: "File Explorer",
      meta: "Ctrl+1",
      icon: FolderOpen,
    },
    {
      id: "taskmgr",
      label: "Task Manager",
      meta: telemetry ? `${Math.round(telemetry.cpuPercent)}%` : "Ctrl+2",
      icon: Activity,
    },
    {
      id: "disk",
      label: "Disk Analyzer",
      meta: primaryDrivePct,
      icon: HardDrive,
    },
    {
      id: "perf",
      label: "Hiệu năng",
      meta: "Ctrl+4",
      icon: Zap,
    },
  ];

  if (perfOnly === null) {
    return (
      <div
        style={{ backgroundColor: "rgba(13, 15, 20, 0.88)" }}
        className="silk-shell w-full h-full rounded-[14px]"
      />
    );
  }

  if (perfOnly) {
    return (
      <div
        style={{
          backgroundColor: `rgba(13, 15, 20, ${glassOpacity.toFixed(2)})`,
        }}
        className="silk-shell w-full h-full flex flex-col overflow-hidden rounded-[14px]"
      >
        <TitleBar
          activeModule="perf"
          onOpenPalette={() => {}}
          perfOnly
        />
        <main className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
          <PerformanceView />
        </main>
      </div>
    );
  }

  return (
    <div
      style={{
        backgroundColor:
          backdrop === "solid"
            ? undefined
            : `rgba(13, 15, 20, ${glassOpacity.toFixed(2)})`,
      }}
      className={`silk-shell ${
        backdrop === "solid" ? "solid-mode" : ""
      } w-full h-full flex overflow-hidden rounded-[14px]`}
    >
      {/* Unified Arc-Style Obsidian Silk Sidebar */}
      <aside className="w-[242px] shrink-0 bg-[#090B0F]/60 border-r border-white/[0.06] flex flex-col p-3.5 gap-4 overflow-y-auto">
        {/* Brand */}
        <div
          data-tauri-drag-region
          className="drag-region flex items-center justify-between px-1.5 pt-0.5"
        >
          <div className="flex items-center gap-2.5 pointer-events-none">
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-[#8AB4F8]/25 to-[#E2C285]/20 border border-[#8AB4F8]/35 flex items-center justify-center">
              <span className="w-2.5 h-2.5 rotate-45 rounded-[2px] bg-gradient-to-br from-[#8AB4F8] to-[#E2C285]" />
            </div>
            <span className="text-[14.5px] font-semibold tracking-tight text-[#F4F4F6]">
              Chủ nhân
            </span>
          </div>
          <span className="text-[10.5px] font-mono font-medium text-[#E2C285]/90 px-2 py-0.5 rounded-full bg-[#E2C285]/10 border border-[#E2C285]/25">
            TUF F15
          </span>
        </div>

        {/* 3 Core Apps Switcher */}
        <nav className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[13px] transition-all ${
                  active
                    ? "bg-[#8AB4F8]/[0.14] text-white font-semibold shadow-[inset_0_0_0_1px_rgba(138,180,248,0.3)]"
                    : "text-[#9CA3AF] hover:bg-white/[0.045] hover:text-[#F4F4F6]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`w-4 h-4 ${
                      active ? "text-[#8AB4F8]" : "text-[#7C8596]"
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                <span
                  className={`font-mono text-[10.5px] tabular ${
                    active ? "text-[#8AB4F8]" : "text-[#6B7280]"
                  }`}
                >
                  {active ? "●" : item.meta}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Quick Access */}
        <div className="space-y-1 pt-1 border-t border-white/[0.06]">
          <div className="px-2.5 pb-1 text-[11px] font-medium text-[#6B7280]">
            Truy cập nhanh
          </div>
          {quickAccess.slice(0, 6).map((qa) => (
            <button
              key={qa.path}
              type="button"
              onClick={() => openPathInExplorer(qa.path)}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[12.5px] text-[#D1D5DB] hover:bg-white/[0.05] hover:text-white transition-colors"
            >
              {quickIcon(qa.icon)}
              <span className="truncate">{qa.label}</span>
            </button>
          ))}
        </div>

        {/* Local Drives */}
        <div className="space-y-2 pt-1 border-t border-white/[0.06]">
          <div className="px-2.5 text-[11px] font-medium text-[#6B7280]">Ổ đĩa</div>
          {drives.map((d, idx) => (
            <button
              key={d.mountPoint}
              type="button"
              onClick={() => openPathInExplorer(d.mountPoint)}
              className="w-full text-left p-2.5 rounded-xl bg-white/[0.028] hover:bg-white/[0.06] border border-white/[0.06] transition-colors"
            >
              <div className="flex items-center justify-between text-[12px]">
                <span className="truncate font-medium text-[#E5E7EB]">{d.name}</span>
                <span
                  className={`font-mono text-[10.5px] tabular ${
                    idx === 0 ? "text-[#8AB4F8]" : "text-[#E2C285]"
                  }`}
                >
                  {d.usedPercent}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/[0.08] mt-2 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, d.usedPercent)}%`,
                    background:
                      d.usedPercent > 88
                        ? "#F28B82"
                        : idx === 0
                        ? "linear-gradient(90deg, #8AB4F8, #E2C285)"
                        : "#E2C285",
                  }}
                />
              </div>
              <div className="mt-1.5 font-mono text-[10px] text-[#6B7280] tabular">
                Trống {formatBytes(d.availableBytes)} / {formatBytes(d.totalBytes)}
              </div>
            </button>
          ))}
        </div>

        {/* Bottom Quiet Button for Part 1: Windows Desktop Shell */}
        <div className="mt-auto pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => setShellModalOpen(true)}
            className="w-full px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#8AB4F8]/[0.1] to-[#E2C285]/[0.1] hover:from-[#8AB4F8]/[0.18] hover:to-[#E2C285]/[0.18] border border-white/[0.09] flex items-center justify-between text-[12px] text-[#F4F4F6] transition-all"
          >
            <span className="flex items-center gap-2 font-medium">
              <Sparkles className="w-3.5 h-3.5 text-[#E2C285]" />
              Cài đặt Desktop
            </span>
            <span className="text-[10.5px] text-[#8AB4F8]">Bật</span>
          </button>
        </div>
      </aside>

      {/* Right Main Surface */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <TitleBar
          activeModule={activeModule}
          onOpenPalette={() => setPaletteOpen(true)}
        />

        <main className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
          {activeModule === "explorer" && (
            <ExplorerView
              drives={drives}
              initialPath={pendingExplorerPath}
              onConsumeInitialPath={() => setPendingExplorerPath(null)}
            />
          )}
          {activeModule === "taskmgr" && <TaskManagerView />}
          {activeModule === "disk" && <DiskAnalyzerView drives={drives} />}
          {activeModule === "perf" && <PerformanceView />}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelectModule={setActiveModule}
        onOpenExplorerPath={openPathInExplorer}
        onOpenDesktopShell={() => setShellModalOpen(true)}
        drives={drives}
      />

      <DesktopShellModal
        open={shellModalOpen}
        onClose={() => setShellModalOpen(false)}
        backdrop={backdrop}
        onChangeBackdrop={handleChangeBackdrop}
        glassOpacity={glassOpacity}
        onChangeGlassOpacity={setGlassOpacity}
      />
    </div>
  );
}

export default function App() {
  const kind = getWindowKind();

  useEffect(() => {
    if (kind !== "main") {
      // Reveal HUD overlays via Rust after React paints & enforce WS_EX_TOOLWINDOW
      requestAnimationFrame(() => {
        api.revealHud().catch(() => {});
      });
    }
  }, [kind]);

  if (kind === "island") return <IslandTaskbarWindow />;
  if (kind === "pill") return <DynamicPillWindow />;
  if (kind === "desktop_clock") return <DesktopClockWindow />;
  if (kind === "spotlight") return <SpotlightWindow />;
  if (kind === "tray_overflow") return <TrayOverflowWindow />;
  if (kind === "lock_curtain") return <LockCurtainWindow />;
  if (kind === "quick_flyout") return <QuickFlyoutWindow />;
  if (kind === "calendar_flyout") return <CalendarFlyoutWindow />;
  if (kind === "perf_bento") return <PerfBentoWindow />;
  return <MainSuite />;
}
