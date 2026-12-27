import { listen } from "@tauri-apps/api/event";
import { Activity, AppWindow, ExternalLink, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { BackgroundAppItem } from "../lib/types";

function formatRam(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

export function TrayOverflowWindow() {
  const [apps, setApps] = useState<BackgroundAppItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [quitting, setQuitting] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listBackgroundApps();
      setApps(list);
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    let unlisten: (() => void) | undefined;
    listen("tray_overflow-opened", () => {
      refresh();
    }).then((fn) => {
      unlisten = fn;
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        api.hideTrayOverflow().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      unlisten?.();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [refresh]);

  const totalMb = apps.reduce((sum, a) => sum + a.ramMb, 0);

  const handleOpenApp = (app: BackgroundAppItem) => {
    if (app.hwnd) {
      api.activateWindow(app.hwnd).catch(() => {});
    } else if (app.exePath) {
      api.launchTarget(app.exePath).catch(() => {});
    }
    api.hideTrayOverflow().catch(() => {});
  };

  const handleQuit = async (e: React.MouseEvent, app: BackgroundAppItem) => {
    e.stopPropagation();
    setQuitting(app.exeName);
    try {
      await api.quitBackgroundApp(app.exeName);
      setApps((prev) => prev.filter((x) => x.exeName !== app.exeName));
      setTimeout(() => refresh(), 400);
    } catch {
      // ignore
    } finally {
      setQuitting(null);
    }
  };

  return (
    <div className="w-full h-full rounded-2xl bg-[#0E1017]/[0.96] border border-white/[0.14] border-t-white/[0.24] flex flex-col overflow-hidden select-none">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#34D399] shadow-[0_0_8px_#34D399]" />
          <span className="text-[12.5px] font-semibold text-[#F4F4F6]">
            Chạy ngầm · {apps.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10.5px] text-[#E2C285] tabular px-1.5 py-0.5 rounded-md bg-white/[0.05]">
            {formatRam(totalMb)}
          </span>
          <button
            type="button"
            onClick={refresh}
            title="Làm mới"
            className="w-6 h-6 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#8AB4F8]" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => api.hideTrayOverflow().catch(() => {})}
            title="Đóng"
            className="w-6 h-6 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* App List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {apps.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[12px] text-[#6B7280]">
            Không có ứng dụng chạy ngầm
          </div>
        ) : (
          apps.map((app) => (
            <div
              key={app.exeName}
              onClick={() => handleOpenApp(app)}
              className="group px-2.5 py-2 rounded-xl bg-white/[0.025] hover:bg-white/[0.07] border border-white/[0.05] hover:border-white/[0.11] flex items-center justify-between gap-2 cursor-pointer transition-all"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0 overflow-hidden">
                  {app.iconDataUri ? (
                    <img
                      src={app.iconDataUri}
                      alt={app.name}
                      className="w-[18px] h-[18px] object-contain"
                      draggable={false}
                    />
                  ) : (
                    <AppWindow className="w-4 h-4 text-[#8AB4F8]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12.5px] font-medium text-[#F4F4F6] truncate">
                      {app.name}
                    </span>
                    {app.isTrayOnly && (
                      <span
                        title="Đang chạy ngầm"
                        className="w-1.5 h-1.5 rounded-full bg-[#34D399] shrink-0"
                      />
                    )}
                  </div>
                  <div className="font-mono text-[10px] text-[#8B93A3] tabular">
                    {formatRam(app.ramMb)}
                    {app.processCount > 1 ? ` · ×${app.processCount}` : ""}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={quitting === app.exeName}
                onClick={(e) => handleQuit(e, app)}
                title={`Đóng ${app.name}`}
                className="w-6 h-6 rounded-lg text-[#6B7280] hover:text-[#F28B82] hover:bg-[#F28B82]/15 flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Compact Footer */}
      <div className="px-3 py-2 border-t border-white/[0.08] bg-black/30 flex items-center justify-between gap-2 text-[11px]">
        <button
          type="button"
          onClick={() => {
            api.focusMainModule("taskmgr").catch(() => {});
            api.hideTrayOverflow().catch(() => {});
          }}
          className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] hover:text-white flex items-center gap-1.5 transition-colors"
        >
          <Activity className="w-3.5 h-3.5 text-[#E2C285]" />
          Task Manager
        </button>

        <button
          type="button"
          onClick={() => api.openNativeTray().catch(() => {})}
          className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#9CA3AF] hover:text-white flex items-center gap-1.5 transition-colors"
        >
          <ExternalLink className="w-3 h-3 text-[#8AB4F8]" />
          Khay gốc
        </button>
      </div>
    </div>
  );
}
