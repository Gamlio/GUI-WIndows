import {
  Activity,
  AppWindow,
  Calculator,
  FolderOpen,
  HardDrive,
  Monitor,
  Search,
  Terminal,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import type { DriveInfo, InstalledApp, ModuleId } from "../lib/types";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectModule: (m: ModuleId) => void;
  onOpenExplorerPath: (path: string) => void;
  onOpenDesktopShell: () => void;
  drives: DriveInfo[];
}

interface PaletteItem {
  id: string;
  label: string;
  subtitle: string;
  badge: string;
  icon: "explorer" | "taskmgr" | "disk" | "perf" | "shell" | "app" | "drive" | "calc" | "cmd";
  action: () => void;
}

function tryEvalMath(raw: string): string | null {
  const expr = raw.startsWith("=") ? raw.slice(1).trim() : raw.trim();
  if (!expr || !/^[0-9+\-*/().%\s^]+$/.test(expr) || !/[+\-*/%]/.test(expr)) {
    return null;
  }
  try {
    const val = Function(`"use strict"; return (${expr.replace(/\^/g, "**")});`)();
    if (typeof val === "number" && Number.isFinite(val)) {
      return Number.isInteger(val)
        ? val.toLocaleString("en-US")
        : val.toFixed(4).replace(/\.?0+$/, "");
    }
  } catch {
    return null;
  }
  return null;
}

export function CommandPalette({
  open,
  onClose,
  onSelectModule,
  onOpenExplorerPath,
  onOpenDesktopShell,
  drives,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelected(0);
      setTimeout(() => inputRef.current?.focus(), 20);
      if (apps.length === 0) {
        api.listInstalledApps().then(setApps).catch(() => {});
      }
    }
  }, [open, apps.length]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    const mathResult = tryEvalMath(query);
    if (mathResult !== null) {
      list.push({
        id: "math-eval",
        label: `= ${mathResult}`,
        subtitle: `Nhấn Enter để sao chép kết quả (${query.trim()})`,
        badge: "Tính nhanh",
        icon: "calc",
        action: () => {
          navigator.clipboard?.writeText(mathResult).catch(() => {});
          onClose();
        },
      });
    }

    const coreActions: PaletteItem[] = [
      {
        id: "mod-explorer",
        label: "File Explorer",
        subtitle: "Quản lý tệp & thư mục",
        badge: "Ctrl+1",
        icon: "explorer",
        action: () => {
          onSelectModule("explorer");
          onClose();
        },
      },
      {
        id: "mod-taskmgr",
        label: "Task Manager",
        subtitle: "CPU, RAM, tiến trình & cổng",
        badge: "Ctrl+2",
        icon: "taskmgr",
        action: () => {
          onSelectModule("taskmgr");
          onClose();
        },
      },
      {
        id: "mod-disk",
        label: "Disk Analyzer",
        subtitle: "Dung lượng, file trùng & dọn rác",
        badge: "Ctrl+3",
        icon: "disk",
        action: () => {
          onSelectModule("disk");
          onClose();
        },
      },
      {
        id: "mod-perf",
        label: "Hiệu năng",
        subtitle: "Quạt, màn hình, đèn phím & âm thanh",
        badge: "Ctrl+4",
        icon: "perf",
        action: () => {
          onSelectModule("perf");
          onClose();
        },
      },
      {
        id: "open-shell-modal",
        label: "Cài đặt Desktop",
        subtitle: "Taskbar, app ghim, khay & khóa màn hình",
        badge: "Cài đặt",
        icon: "shell",
        action: () => {
          onClose();
          onOpenDesktopShell();
        },
      },
      {
        id: "sys-wt",
        label: "Windows Terminal",
        subtitle: "PowerShell / Terminal",
        badge: "Windows",
        icon: "cmd",
        action: () => {
          api.launchTarget("wt.exe").catch(() => {});
          onClose();
        },
      },
    ];

    for (const d of drives) {
      coreActions.push({
        id: `drv-${d.mountPoint}`,
        label: `Mở ổ đĩa ${d.name}`,
        subtitle: `${d.mountPoint} (${d.fileSystem}) — Đã dùng ${d.usedPercent}%`,
        badge: "Ổ đĩa",
        icon: "drive",
        action: () => {
          onOpenExplorerPath(d.mountPoint);
          onClose();
        },
      });
    }

    const filteredCore = q
      ? coreActions.filter(
          (i) =>
            i.label.toLowerCase().includes(q) ||
            i.subtitle.toLowerCase().includes(q) ||
            i.badge.toLowerCase().includes(q)
        )
      : coreActions;

    list.push(...filteredCore);

    if (q.length >= 1) {
      const matchedApps = apps
        .filter((a) => a.name.toLowerCase().includes(q))
        .slice(0, 12)
        .map<PaletteItem>((a) => ({
          id: `app-${a.path}`,
          label: a.name,
          subtitle: a.category,
          badge: "Ứng dụng",
          icon: "app",
          action: () => {
            api.launchTarget(a.path).catch(() => {});
            onClose();
          },
        }));
      list.push(...matchedApps);
    }

    return list.slice(0, 18);
  }, [query, drives, apps, onClose, onOpenDesktopShell, onOpenExplorerPath, onSelectModule]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  if (!open) return null;

  const renderIcon = (kind: PaletteItem["icon"]) => {
    const cls = "w-4 h-4 shrink-0";
    switch (kind) {
      case "explorer":
        return <FolderOpen className={`${cls} text-[#8AB4F8]`} />;
      case "taskmgr":
        return <Activity className={`${cls} text-[#E2C285]`} />;
      case "disk":
        return <HardDrive className={`${cls} text-[#8AB4F8]`} />;
      case "perf":
        return <Zap className={`${cls} text-[#E2C285]`} />;
      case "shell":
        return <Monitor className={`${cls} text-[#E2C285]`} />;
      case "drive":
        return <HardDrive className={`${cls} text-[#E2C285]`} />;
      case "calc":
        return <Calculator className={`${cls} text-[#8AB4F8]`} />;
      case "cmd":
        return <Terminal className={`${cls} text-[#D1D5DB]`} />;
      default:
        return <AppWindow className={`${cls} text-[#9CA3AF]`} />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-start justify-center pt-[13vh]"
      onMouseDown={onClose}
    >
      <div
        className="w-[610px] max-w-[92vw] rounded-2xl bg-[#11131A]/95 border border-white/[0.12] border-t-white/[0.2] shadow-[0_34px_95px_rgba(0,0,0,0.8)] overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.07]">
          <Search className="w-4 h-4 text-[#8AB4F8]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelected((s) => Math.min(s + 1, Math.max(0, items.length - 1)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelected((s) => Math.max(s - 1, 0));
              } else if (e.key === "Enter" && items[selected]) {
                e.preventDefault();
                items[selected].action();
              }
            }}
            placeholder="Tìm kiếm..."
            className="flex-1 bg-transparent text-[14px] text-[#F4F4F6] placeholder-[#6B7280] outline-none"
          />
          <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-full bg-white/[0.07] text-[#9CA3AF]">
            ESC
          </span>
        </div>

        <div className="max-h-[370px] overflow-y-auto p-2 space-y-0.5">
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => setSelected(idx)}
              onClick={item.action}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left transition-colors ${
                idx === selected
                  ? "bg-[#8AB4F8]/14 border border-[#8AB4F8]/30 text-white"
                  : "border border-transparent hover:bg-white/[0.04] text-[#D1D5DB]"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {renderIcon(item.icon)}
                <div className="min-w-0">
                  <div className="text-[13px] font-medium truncate">{item.label}</div>
                  <div className="text-[11.5px] text-[#8B93A3] truncate">{item.subtitle}</div>
                </div>
              </div>
              <span className="shrink-0 ml-3 font-mono text-[10.5px] px-2 py-0.5 rounded-full bg-white/[0.06] text-[#9CA3AF]">
                {item.badge}
              </span>
            </button>
          ))}
        </div>

        <div className="px-4 py-2 border-t border-white/[0.06] bg-black/25 flex items-center justify-between text-[11px] text-[#6B7280]">
          <span>{apps.length} ứng dụng</span>
          <span className="font-mono">↑↓ · Enter</span>
        </div>
      </div>
    </div>
  );
}
