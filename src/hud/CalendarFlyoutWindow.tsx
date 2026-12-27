import { listen } from "@tauri-apps/api/event";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";

type PickerMode = "days" | "months" | "years";

const WEEKDAYS_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const WEEKDAYS_FULL = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];
const MONTHS_SHORT = [
  "Thg 1",
  "Thg 2",
  "Thg 3",
  "Thg 4",
  "Thg 5",
  "Thg 6",
  "Thg 7",
  "Thg 8",
  "Thg 9",
  "Thg 10",
  "Thg 11",
  "Thg 12",
];

interface DayCell {
  year: number;
  month: number;
  day: number;
  inCurrentMonth: boolean;
}

function buildMonthGrid(year: number, month: number): DayCell[] {
  const firstOfMonth = new Date(year, month, 1);
  // Monday-first index (0 = Mon .. 6 = Sun)
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDate = new Date(year, month, 0);
  const daysInPrev = prevMonthDate.getDate();
  const prevY = prevMonthDate.getFullYear();
  const prevM = prevMonthDate.getMonth();

  const nextMonthDate = new Date(year, month + 1, 1);
  const nextY = nextMonthDate.getFullYear();
  const nextM = nextMonthDate.getMonth();

  const cells: DayCell[] = [];
  for (let i = startOffset - 1; i >= 0; i--) {
    cells.push({ year: prevY, month: prevM, day: daysInPrev - i, inCurrentMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ year, month, day: d, inCurrentMonth: true });
  }
  let nextDay = 1;
  while (cells.length < 42) {
    cells.push({ year: nextY, month: nextM, day: nextDay++, inCurrentMonth: false });
  }
  return cells;
}

function dayDeltaLabel(selected: Date, today: Date): string {
  const a = Date.UTC(selected.getFullYear(), selected.getMonth(), selected.getDate());
  const b = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((a - b) / 86_400_000);
  if (diff === 0) return "Hôm nay";
  if (diff === 1) return "Ngày mai";
  if (diff === -1) return "Hôm qua";
  return diff > 0 ? `Còn ${diff} ngày` : `Cách đây ${Math.abs(diff)} ngày`;
}

/**
 * Obsidian Silk Interactive Calendar Flyout (Day · Month · Year Picker)
 */
export function CalendarFlyoutWindow() {
  const [now, setNow] = useState(() => new Date());
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [selected, setSelected] = useState<{ y: number; m: number; d: number }>(() => {
    const t = new Date();
    return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() };
  });
  const [mode, setMode] = useState<PickerMode>("days");
  const [yearPageStart, setYearPageStart] = useState(
    () => Math.floor(new Date().getFullYear() / 12) * 12
  );

  useEffect(() => {
    const tId = setInterval(() => setNow(new Date()), 1000);
    let unlisten: (() => void) | undefined;
    try {
      listen("calendar_flyout-opened", () => {
        const cur = new Date();
        setNow(cur);
        setViewYear(cur.getFullYear());
        setViewMonth(cur.getMonth());
        setSelected({ y: cur.getFullYear(), m: cur.getMonth(), d: cur.getDate() });
        setYearPageStart(Math.floor(cur.getFullYear() / 12) * 12);
        setMode("days");
      })
        .then((fn) => {
          unlisten = fn;
        })
        .catch(() => {});
    } catch {
      // browser preview
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") api.hideCalendarFlyout().catch(() => {});
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(tId);
      unlisten?.();
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const grid = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const jumpToday = () => {
    const cur = new Date();
    setNow(cur);
    setViewYear(cur.getFullYear());
    setViewMonth(cur.getMonth());
    setSelected({ y: cur.getFullYear(), m: cur.getMonth(), d: cur.getDate() });
    setYearPageStart(Math.floor(cur.getFullYear() / 12) * 12);
    setMode("days");
  };

  const stepNav = (dir: -1 | 1) => {
    if (mode === "days") {
      const next = new Date(viewYear, viewMonth + dir, 1);
      setViewYear(next.getFullYear());
      setViewMonth(next.getMonth());
    } else if (mode === "months") {
      setViewYear((y) => Math.max(1900, Math.min(2199, y + dir)));
    } else {
      setYearPageStart((s) => Math.max(1900, Math.min(2188, s + dir * 12)));
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    stepNav(e.deltaY > 0 ? 1 : -1);
  };

  const pad = (n: number) => String(n).padStart(2, "0");
  const hms = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const todayFull = `${WEEKDAYS_FULL[now.getDay()]}, ${now.getDate()} Tháng ${
    now.getMonth() + 1
  }, ${now.getFullYear()}`;
  const selDateObj = new Date(selected.y, selected.m, selected.d);
  const selSummary = `${WEEKDAYS_FULL[selDateObj.getDay()]} · ${pad(selected.d)}/${pad(
    selected.m + 1
  )}/${selected.y}`;
  const deltaText = dayDeltaLabel(selDateObj, now);

  const todayY = now.getFullYear();
  const todayM = now.getMonth();
  const todayD = now.getDate();

  return (
    <div
      onWheel={handleWheel}
      className="w-full h-full rounded-[20px] bg-[#101218]/[0.96] border border-white/[0.13] border-t-white/[0.22] flex flex-col overflow-hidden select-none"
    >
      {/* Top Live Clock & Full Today Header */}
      <div className="px-4 pt-3.5 pb-3 border-b border-white/[0.08] flex items-start justify-between gap-2">
        <button
          type="button"
          data-testid="cal-today-header"
          onClick={jumpToday}
          title="Quay về hôm nay"
          className="text-left group"
        >
          <div className="font-mono text-[26px] font-light tracking-tight leading-none text-[#F4F4F6] tabular">
            {hms}
          </div>
          <div className="mt-1.5 text-[11.5px] font-medium text-[#8AB4F8] group-hover:underline">
            {todayFull}
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="cal-open-settings"
            title="Cài đặt Desktop"
            onClick={() => {
              api.hideCalendarFlyout().catch(() => {});
              api.focusMainModule("shell").catch(() => {});
            }}
            className="w-7 h-7 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="cal-close-btn"
            title="Đóng (ESC)"
            onClick={() => api.hideCalendarFlyout().catch(() => {})}
            className="w-7 h-7 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Month & Year Picker Navigation Bar */}
      <div className="px-3.5 pt-2.5 pb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="cal-pick-month"
            onClick={() => setMode((m) => (m === "months" ? "days" : "months"))}
            className={`h-7 px-2.5 rounded-lg text-[12.5px] font-semibold border transition-colors ${
              mode === "months"
                ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/45 text-white"
                : "bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-[#F4F4F6]"
            }`}
          >
            Tháng {viewMonth + 1}
          </button>
          <button
            type="button"
            data-testid="cal-pick-year"
            onClick={() => {
              setYearPageStart(Math.floor(viewYear / 12) * 12);
              setMode((m) => (m === "years" ? "days" : "years"));
            }}
            className={`h-7 px-2.5 rounded-lg font-mono text-[12.5px] font-semibold border transition-colors ${
              mode === "years"
                ? "bg-[#E2C285]/20 border-[#E2C285]/50 text-[#FDE68A]"
                : "bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-[#E2C285]"
            }`}
          >
            {mode === "years" ? `${yearPageStart}–${yearPageStart + 11}` : viewYear}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="cal-prev-btn"
            onClick={() => stepNav(-1)}
            title={mode === "days" ? "Tháng trước" : mode === "months" ? "Năm trước" : "12 năm trước"}
            className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[#D1D5DB] hover:text-white flex items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-testid="cal-next-btn"
            onClick={() => stepNav(1)}
            title={mode === "days" ? "Tháng sau" : mode === "months" ? "Năm sau" : "12 năm sau"}
            className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[#D1D5DB] hover:text-white flex items-center justify-center transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Picker Body */}
      <div className="flex-1 min-h-0 px-3.5 pb-2 flex flex-col">
        {mode === "days" && (
          <>
            <div className="grid grid-cols-7 gap-1 mb-1">
              {WEEKDAYS_SHORT.map((wd, idx) => (
                <div
                  key={wd}
                  className={`h-6 flex items-center justify-center text-[10.5px] font-semibold ${
                    idx === 6 ? "text-[#E2C285]" : "text-[#6B7280]"
                  }`}
                >
                  {wd}
                </div>
              ))}
            </div>
            <div className="flex-1 grid grid-cols-7 grid-rows-6 gap-1">
              {grid.map((cell) => {
                const isToday =
                  cell.year === todayY && cell.month === todayM && cell.day === todayD;
                const isSel =
                  cell.year === selected.y &&
                  cell.month === selected.m &&
                  cell.day === selected.d;
                return (
                  <button
                    key={`${cell.year}-${cell.month}-${cell.day}`}
                    type="button"
                    data-testid={`cal-day-${cell.year}-${cell.month + 1}-${cell.day}`}
                    onClick={() => {
                      setSelected({ y: cell.year, m: cell.month, d: cell.day });
                      if (!cell.inCurrentMonth) {
                        setViewYear(cell.year);
                        setViewMonth(cell.month);
                      }
                    }}
                    className={`rounded-lg font-mono text-[12px] flex items-center justify-center transition-all ${
                      isToday
                        ? "bg-gradient-to-br from-[#8AB4F8] to-[#E2C285] text-[#090B10] font-bold shadow-[0_0_12px_rgba(138,180,248,0.4)]"
                        : isSel
                        ? "bg-[#8AB4F8]/22 border border-[#8AB4F8]/60 text-white font-semibold"
                        : cell.inCurrentMonth
                        ? "text-[#E5E7EB] hover:bg-white/[0.08]"
                        : "text-[#6B7280]/55 hover:bg-white/[0.05] hover:text-[#9CA3AF]"
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {mode === "months" && (
          <div className="flex-1 grid grid-cols-3 grid-rows-4 gap-2 py-1">
            {MONTHS_SHORT.map((label, mIdx) => {
              const isCurrent = viewYear === todayY && mIdx === todayM;
              const isActive = mIdx === viewMonth;
              return (
                <button
                  key={label}
                  type="button"
                  data-testid={`cal-month-${mIdx + 1}`}
                  onClick={() => {
                    setViewMonth(mIdx);
                    setMode("days");
                  }}
                  className={`rounded-xl border text-[12.5px] font-medium flex flex-col items-center justify-center transition-all ${
                    isCurrent
                      ? "bg-gradient-to-br from-[#8AB4F8]/25 to-[#E2C285]/20 border-[#8AB4F8]/55 text-white font-bold"
                      : isActive
                      ? "bg-[#8AB4F8]/16 border-[#8AB4F8]/45 text-white"
                      : "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-[#D1D5DB]"
                  }`}
                >
                  <span>{label}</span>
                  <span className="font-mono text-[9.5px] text-[#8B93A3] mt-0.5">{viewYear}</span>
                </button>
              );
            })}
          </div>
        )}

        {mode === "years" && (
          <div className="flex-1 grid grid-cols-3 grid-rows-4 gap-2 py-1">
            {Array.from({ length: 12 }, (_, i) => yearPageStart + i).map((yr) => {
              const isThisYear = yr === todayY;
              const isActive = yr === viewYear;
              return (
                <button
                  key={yr}
                  type="button"
                  data-testid={`cal-year-${yr}`}
                  onClick={() => {
                    setViewYear(yr);
                    setMode("months");
                  }}
                  className={`rounded-xl border font-mono text-[13px] font-semibold flex items-center justify-center transition-all ${
                    isThisYear
                      ? "bg-gradient-to-br from-[#8AB4F8]/25 to-[#E2C285]/22 border-[#E2C285]/60 text-[#FDE68A]"
                      : isActive
                      ? "bg-[#8AB4F8]/18 border-[#8AB4F8]/48 text-white"
                      : "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-[#D1D5DB]"
                  }`}
                >
                  {yr}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer: Selected Date + Day Delta + Quick Jump Today */}
      <div className="px-3.5 py-2.5 border-t border-white/[0.08] bg-black/30 flex items-center justify-between gap-2 text-[11px]">
        <div className="min-w-0 flex items-center gap-1.5">
          <CalendarIcon className="w-3.5 h-3.5 text-[#8AB4F8] shrink-0" />
          <span className="text-[#D1D5DB] truncate">{selSummary}</span>
          <span className="font-mono text-[10px] text-[#E2C285] shrink-0">· {deltaText}</span>
        </div>

        <button
          type="button"
          data-testid="cal-jump-today"
          onClick={jumpToday}
          className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[#F4F4F6] flex items-center gap-1 shrink-0 transition-colors"
        >
          <RotateCcw className="w-3 h-3 text-[#8AB4F8]" /> Hôm nay
        </button>
      </div>
    </div>
  );
}
