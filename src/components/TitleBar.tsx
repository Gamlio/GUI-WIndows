import { getCurrentWindow } from "@tauri-apps/api/window";
import { Maximize2, Minus, Power, Search, Square, X, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { ModuleId } from "../lib/types";

interface TitleBarProps {
  activeModule: ModuleId;
  onOpenPalette: () => void;
  perfOnly?: boolean;
}

const MODULE_TITLES: Record<ModuleId, string> = {
  explorer: "File Explorer",
  taskmgr: "Task Manager",
  disk: "Disk Analyzer",
  perf: "Quản lý Hiệu năng máy",
};

export function TitleBar({ activeModule, onOpenPalette, perfOnly = false }: TitleBarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    getCurrentWindow()
      .isMaximized()
      .then(setMaximized)
      .catch(() => {});
  }, []);

  const handleToggleMax = async () => {
    const win = getCurrentWindow();
    await win.toggleMaximize().catch(() => {});
    const isMax = await win.isMaximized().catch(() => false);
    setMaximized(isMax);
  };

  const title = MODULE_TITLES[activeModule];

  return (
    <header
      data-tauri-drag-region
      className="drag-region h-12 shrink-0 flex items-center justify-between px-5 border-b border-white/[0.06] bg-white/[0.012]"
    >
      {/* Active Module Context */}
      <div className="flex items-center gap-2.5 pointer-events-none">
        {perfOnly && <Zap className="w-4 h-4 text-[#E2C285]" />}
        <span className="text-[13.5px] font-semibold text-[#F4F4F6] tracking-tight">
          {perfOnly ? "Quản lý Hiệu năng máy · Chủ nhân" : title}
        </span>
      </div>

      {/* Center: Quick Bento toggle in Perf-Only mode, or Search in Full Suite */}
      {perfOnly ? (
        <div className="flex items-center gap-2 no-drag">
          <button
            type="button"
            onClick={() => api.togglePerfBento().catch(() => {})}
            className="h-7 px-3 rounded-full bg-[#E2C285]/15 hover:bg-[#E2C285]/25 border border-[#E2C285]/35 text-[11.5px] font-medium text-[#F5DFB0] flex items-center gap-1.5 transition-colors"
          >
            <Zap className="w-3 h-3 text-[#E2C285]" />
            Bảng nhanh (Ctrl+Shift+P)
          </button>
          <button
            type="button"
            onClick={() => api.quitApp().catch(() => {})}
            title="Thoát hẳn Quản lý Hiệu năng"
            className="h-7 px-2.5 rounded-full bg-white/[0.04] hover:bg-[#C42B1C]/25 border border-white/[0.08] hover:border-[#F87171]/40 text-[11px] text-[#9CA3AF] hover:text-[#FCA5A5] flex items-center gap-1 transition-colors"
          >
            <Power className="w-3 h-3" /> Thoát hẳn
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpenPalette}
          className="no-drag flex items-center justify-between w-[380px] max-w-[44vw] h-8 px-4 rounded-full bg-white/[0.04] hover:bg-white/[0.075] border border-white/[0.08] hover:border-[#8AB4F8]/35 transition-colors text-[12px] text-[#9CA3AF]"
        >
          <span className="flex items-center gap-2.5 truncate">
            <Search className="w-3.5 h-3.5 text-[#8AB4F8]" />
            <span className="truncate">Tìm kiếm...</span>
          </span>
          <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-full bg-white/[0.07] text-[#D1D5DB]">
            Ctrl + K
          </span>
        </button>
      )}

      {/* Native Quiet Window Controls */}
      <div className="flex items-center no-drag -mr-2">
        <button
          type="button"
          onClick={() => getCurrentWindow().minimize().catch(() => {})}
          title="Thu nhỏ"
          className="w-10 h-8 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.07] hover:text-white transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMax}
          title={maximized ? "Khôi phục" : "Phóng to"}
          className="w-10 h-8 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.07] hover:text-white transition-colors"
        >
          {maximized ? <Square className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
        </button>
        <button
          type="button"
          onClick={() => getCurrentWindow().close().catch(() => {})}
          title="Đóng"
          className="w-10 h-8 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-[#C42B1C] hover:text-white transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
