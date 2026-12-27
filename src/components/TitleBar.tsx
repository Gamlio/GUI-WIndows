import { getCurrentWindow } from "@tauri-apps/api/window";
import { Maximize2, Minus, Search, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ModuleId } from "../lib/types";

interface TitleBarProps {
  activeModule: ModuleId;
  onOpenPalette: () => void;
}

const MODULE_TITLES: Record<ModuleId, string> = {
  explorer: "File Explorer",
  taskmgr: "Task Manager",
  disk: "Disk Analyzer",
  perf: "Hiệu năng",
};

export function TitleBar({ activeModule, onOpenPalette }: TitleBarProps) {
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
        <span className="text-[13.5px] font-semibold text-[#F4F4F6] tracking-tight">
          {title}
        </span>
      </div>

      {/* Search Trigger */}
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
