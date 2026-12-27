import {
  Activity,
  Cpu,
  FolderOpen,
  GitFork,
  List,
  MemoryStick,
  Network,
  Pause,
  Play,
  Radio,
  Search,
  Skull,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, formatBytes, formatSpeedKbs, formatUptime } from "../lib/api";
import type { ProcessEntry, SystemSnapshot } from "../lib/types";

type SubView = "flat" | "tree" | "ports";
type ProcSort = "cpu" | "memory" | "name" | "pid";

interface TreeRow {
  proc: ProcessEntry;
  depth: number;
}

function buildProcessTree(procs: ProcessEntry[]): TreeRow[] {
  const byPid = new Map<number, ProcessEntry>();
  const children = new Map<number, ProcessEntry[]>();
  for (const p of procs) byPid.set(p.pid, p);

  const roots: ProcessEntry[] = [];
  for (const p of procs) {
    if (p.parentPid && byPid.has(p.parentPid) && p.parentPid !== p.pid) {
      const arr = children.get(p.parentPid) || [];
      arr.push(p);
      children.set(p.parentPid, arr);
    } else {
      roots.push(p);
    }
  }

  const out: TreeRow[] = [];
  const visited = new Set<number>();
  const walk = (node: ProcessEntry, depth: number) => {
    if (visited.has(node.pid) || depth > 8) return;
    visited.add(node.pid);
    out.push({ proc: node, depth });
    const kids = children.get(node.pid);
    if (kids) {
      kids.sort((a, b) => b.memoryBytes - a.memoryBytes);
      for (const k of kids) walk(k, depth + 1);
    }
  };
  roots.sort((a, b) => b.memoryBytes - a.memoryBytes);
  for (const r of roots) walk(r, 0);
  return out;
}

export function TaskManagerView() {
  const [snap, setSnap] = useState<SystemSnapshot | null>(null);
  const [paused, setPaused] = useState(false);
  const [intervalMs, setIntervalMs] = useState(1200);
  const [subView, setSubView] = useState<SubView>("flat");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<ProcSort>("memory");
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    let alive = true;
    const load = () => {
      api
        .getSystemSnapshot()
        .then((res) => {
          if (alive) setSnap(res);
        })
        .catch(() => {});
    };
    load();
    if (paused) return () => { alive = false; };
    const id = setInterval(load, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [paused, intervalMs]);

  const filteredProcesses = useMemo(() => {
    if (!snap) return [];
    const q = query.trim().toLowerCase();
    let list = snap.processes;
    if (q) {
      if (q.startsWith(":")) {
        const portStr = q.slice(1);
        list = list.filter((p) =>
          p.ports.some((pt) => String(pt).startsWith(portStr))
        );
      } else {
        list = list.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            String(p.pid).includes(q) ||
            p.ports.some((pt) => String(pt).includes(q))
        );
      }
    }
    const copy = [...list];
    copy.sort((a, b) => {
      if (sortBy === "cpu") return b.cpuUsage - a.cpuUsage;
      if (sortBy === "memory") return b.memoryBytes - a.memoryBytes;
      if (sortBy === "pid") return a.pid - b.pid;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
    return copy.slice(0, 180);
  }, [snap, query, sortBy]);

  const treeRows = useMemo(() => {
    if (subView !== "tree") return [];
    return buildProcessTree(filteredProcesses).slice(0, 180);
  }, [subView, filteredProcesses]);

  const filteredPorts = useMemo(() => {
    if (!snap) return [];
    const q = query.trim().toLowerCase().replace(/^:/, "");
    if (!q) return snap.ports;
    return snap.ports.filter(
      (pb) =>
        String(pb.localPort).includes(q) ||
        pb.processName.toLowerCase().includes(q) ||
        pb.protocol.toLowerCase().includes(q) ||
        pb.state.toLowerCase().includes(q)
    );
  }, [snap, query]);

  const selectedProc = useMemo(
    () => snap?.processes.find((p) => p.pid === selectedPid) ?? null,
    [snap, selectedPid]
  );

  const handleKill = async (pid: number, name: string) => {
    try {
      await api.killProcess(pid);
      notify(`Đã kết thúc tiến trình ${name} (PID ${pid})`);
      const fresh = await api.getSystemSnapshot();
      setSnap(fresh);
    } catch (e) {
      notify(String(e));
    }
  };

  const handlePriority = async (pid: number, level: string) => {
    try {
      await api.setPriority(pid, level);
      notify(`Đã đặt độ ưu tiên PID ${pid} → ${level}`);
    } catch (e) {
      notify(String(e));
    }
  };

  const chartPaths = useMemo(() => {
    const pts = snap?.history ?? [];
    if (pts.length < 2) return null;
    const w = 640;
    const h = 128;
    const step = w / Math.max(1, pts.length - 1);
    const toCoords = (selector: (p: (typeof pts)[0]) => number) =>
      pts
        .map((p, i) => {
          const x = (i * step).toFixed(1);
          const v = Math.max(0, Math.min(100, selector(p)));
          const y = (h - (v / 100) * (h - 14) - 7).toFixed(1);
          return `${x},${y}`;
        })
        .join(" ");
    const cpuPts = toCoords((p) => p.cpuPercent);
    const memPts = toCoords((p) => p.memPercent);
    return {
      cpuLine: cpuPts,
      cpuArea: `0,${h} ${cpuPts} ${w},${h}`,
      memLine: memPts,
      memArea: `0,${h} ${memPts} ${w},${h}`,
    };
  }, [snap?.history]);

  const memPct =
    snap && snap.memTotal > 0 ? ((snap.memUsed / snap.memTotal) * 100).toFixed(1) : "0";

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 p-4 gap-3.5 overflow-hidden">
      {/* Top Quiet Silk Telemetry Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="silk-sheet rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11.5px] text-[#9CA3AF]">
            <span className="flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#8AB4F8]" /> CPU Tổng
            </span>
            <span className="font-mono text-[10.5px] text-[#6B7280] tabular">
              {snap ? `${(snap.cpuFreqMhz / 1000).toFixed(2)} GHz` : "—"}
            </span>
          </div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono text-[#8AB4F8] tabular">
            {snap ? `${snap.cpuGlobal.toFixed(1)}%` : "—"}
          </div>
          <div className="text-[11px] text-[#6B7280] truncate mt-0.5">
            {snap?.cpuBrand || "Đang đọc phần cứng..."}
          </div>
        </div>

        <div className="silk-sheet rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11.5px] text-[#9CA3AF]">
            <span className="flex items-center gap-1.5">
              <MemoryStick className="w-3.5 h-3.5 text-[#E2C285]" /> Bộ nhớ RAM
            </span>
            <span className="font-mono text-[10.5px] text-[#E2C285] tabular">{memPct}%</span>
          </div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono text-[#F4F4F6] tabular">
            {snap ? formatBytes(snap.memUsed) : "—"}
          </div>
          <div className="text-[11px] text-[#6B7280] font-mono mt-0.5 tabular">
            Tổng {snap ? formatBytes(snap.memTotal) : "—"} · Swap{" "}
            {snap ? formatBytes(snap.swapUsed) : "—"}
          </div>
        </div>

        <div className="silk-sheet rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11.5px] text-[#9CA3AF]">
            <span className="flex items-center gap-1.5">
              <Network className="w-3.5 h-3.5 text-[#8AB4F8]" /> Mạng RX / TX
            </span>
            <span className="font-mono text-[10.5px] text-[#6B7280]">Live</span>
          </div>
          <div className="mt-1.5 text-[19px] font-semibold font-mono text-[#F4F4F6] tabular">
            ↓ {snap ? formatSpeedKbs(snap.netRxKbs) : "0 KB/s"}
          </div>
          <div className="text-[11px] text-[#9CA3AF] font-mono mt-0.5 tabular">
            ↑ {snap ? formatSpeedKbs(snap.netTxKbs) : "0 KB/s"}
          </div>
        </div>

        <div className="silk-sheet rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11.5px] text-[#9CA3AF]">
            <span className="flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-[#E2C285]" /> Tiến trình &amp; Cổng
            </span>
            <span className="font-mono text-[10.5px] text-[#6B7280]">
              {snap ? formatUptime(snap.uptimeSecs) : "—"}
            </span>
          </div>
          <div className="mt-1.5 text-[24px] font-semibold font-mono text-[#E2C285] tabular">
            {snap?.processCount ?? "—"}
          </div>
          <div className="text-[11px] text-[#6B7280] font-mono mt-0.5 tabular">
            {snap?.ports.length ?? 0} kết nối TCP/UDP (Win32)
          </div>
        </div>
      </div>

      {/* Telemetry Curves + Per-Core Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-3 shrink-0">
        <div className="silk-sheet rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[12px] mb-1.5">
            <span className="font-medium text-[#F4F4F6] flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-[#8AB4F8]" />
              Biểu đồ CPU &amp; RAM trực tiếp
            </span>
            <div className="flex items-center gap-3 font-mono text-[10.5px]">
              <span className="text-[#8AB4F8]">● CPU</span>
              <span className="text-[#E2C285]">● RAM</span>
            </div>
          </div>
          <svg viewBox="0 0 640 128" className="w-full h-[108px]">
            <defs>
              <linearGradient id="silkCpu" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8AB4F8" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#8AB4F8" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="silkMem" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E2C285" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#E2C285" stopOpacity="0" />
              </linearGradient>
            </defs>
            <g stroke="rgba(255,255,255,0.05)" strokeWidth="1">
              <line x1="0" y1="32" x2="640" y2="32" />
              <line x1="0" y1="64" x2="640" y2="64" />
              <line x1="0" y1="96" x2="640" y2="96" />
            </g>
            {chartPaths && (
              <>
                <polygon points={chartPaths.memArea} fill="url(#silkMem)" />
                <polyline
                  fill="none"
                  stroke="#E2C285"
                  strokeWidth="1.8"
                  points={chartPaths.memLine}
                />
                <polygon points={chartPaths.cpuArea} fill="url(#silkCpu)" />
                <polyline
                  fill="none"
                  stroke="#8AB4F8"
                  strokeWidth="2.2"
                  points={chartPaths.cpuLine}
                />
              </>
            )}
          </svg>
        </div>

        <div className="silk-sheet rounded-2xl p-3.5 flex flex-col">
          <div className="flex items-center justify-between text-[12px] mb-2">
            <span className="font-medium text-[#F4F4F6]">Tải từng luồng CPU</span>
            <span className="font-mono text-[10.5px] text-[#6B7280]">
              {snap?.cpuCores.length ?? 0} cores
            </span>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 flex-1 items-end">
            {(snap?.cpuCores ?? []).map((val, idx) => (
              <div key={idx} className="flex flex-col items-center gap-1 h-full justify-end">
                <div className="w-full h-[70px] rounded-lg bg-white/[0.045] relative overflow-hidden">
                  <div
                    className="absolute bottom-0 left-0 right-0 transition-all duration-300 rounded-t-sm"
                    style={{
                      height: `${Math.max(4, Math.min(100, val))}%`,
                      background:
                        val > 80
                          ? "linear-gradient(180deg,#F28B82,#F28B8244)"
                          : val > 50
                          ? "linear-gradient(180deg,#E2C285,#E2C28544)"
                          : "linear-gradient(180deg,#8AB4F8,#8AB4F840)",
                    }}
                  />
                </div>
                <span className="font-mono text-[9.5px] text-[#6B7280] tabular">
                  {Math.round(val)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-1.5">
          {(
            [
              ["flat", "Tiến trình", List],
              ["tree", "Cây tiến trình", GitFork],
              ["ports", "Cổng TCP/UDP", Radio],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubView(id)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] border transition-colors ${
                subView === id
                  ? "bg-[#8AB4F8]/15 border-[#8AB4F8]/35 text-white font-medium"
                  : "bg-white/[0.03] border-white/[0.06] text-[#9CA3AF] hover:bg-white/[0.065]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 h-8 px-3 rounded-full bg-white/[0.04] border border-white/[0.08] focus-within:border-[#8AB4F8]/45 w-72">
            <Search className="w-3.5 h-3.5 text-[#8AB4F8]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Lọc tên, PID hoặc :port (vd :3000)..."
              className="flex-1 bg-transparent text-[12px] text-white placeholder-[#6B7280] outline-none"
            />
          </div>

          <select
            value={intervalMs}
            onChange={(e) => setIntervalMs(Number(e.target.value))}
            className="h-8 px-2.5 rounded-xl bg-[#131620] border border-white/[0.08] text-[11.5px] font-mono text-[#D1D5DB] outline-none"
          >
            <option value={800}>0.8s</option>
            <option value={1200}>1.2s</option>
            <option value={2500}>2.5s</option>
          </select>

          <button
            type="button"
            onClick={() => setPaused((v) => !v)}
            className={`h-8 px-3.5 rounded-xl border text-[12px] flex items-center gap-1.5 ${
              paused
                ? "bg-[#E2C285]/16 border-[#E2C285]/35 text-[#FDE68A]"
                : "bg-white/[0.04] border-white/[0.08] text-[#D1D5DB]"
            }`}
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? "Tiếp tục" : "Tạm dừng"}
          </button>
        </div>
      </div>

      {/* Table + Selected Inspector */}
      <div className="flex-1 flex gap-3 min-h-0 overflow-hidden">
        <div className="flex-1 rounded-2xl silk-sheet overflow-y-auto min-h-0">
          {subView === "ports" ? (
            <div>
              <div className="sticky top-0 z-10 grid grid-cols-[72px_92px_110px_80px_1fr_80px] px-4 py-2 text-[11px] font-medium text-[#6B7280] bg-[#101218]/95 border-b border-white/[0.06]">
                <span>Giao thức</span>
                <span>Cổng</span>
                <span>Trạng thái</span>
                <span>PID</span>
                <span>Tiến trình</span>
                <span className="text-right">Thao tác</span>
              </div>
              <div className="p-2 space-y-0.5">
                {filteredPorts.map((pb, idx) => (
                  <div
                    key={`${pb.protocol}-${pb.localPort}-${pb.pid}-${idx}`}
                    className="grid grid-cols-[72px_92px_110px_80px_1fr_80px] items-center px-3 py-2 rounded-xl hover:bg-white/[0.04] text-[12px]"
                  >
                    <span className="font-mono text-[11px] text-[#9CA3AF]">{pb.protocol}</span>
                    <span className="font-mono font-semibold text-[#8AB4F8] tabular">
                      :{pb.localPort}
                    </span>
                    <span
                      className={`font-mono text-[10.5px] ${
                        pb.state === "LISTEN" ? "text-[#E2C285]" : "text-[#9CA3AF]"
                      }`}
                    >
                      {pb.state}
                    </span>
                    <span className="font-mono text-[#9CA3AF] tabular">{pb.pid}</span>
                    <span className="truncate text-[#F4F4F6]">{pb.processName}</span>
                    <div className="text-right">
                      <button
                        type="button"
                        onClick={() => handleKill(pb.pid, pb.processName)}
                        className="px-2.5 py-0.5 rounded-full bg-[#F28B82]/14 hover:bg-[#F28B82]/26 text-[#F28B82] text-[11px]"
                      >
                        Kill
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <div className="sticky top-0 z-10 grid grid-cols-[1.5fr_76px_110px_76px_96px_96px] px-4 py-2 text-[11px] font-medium text-[#6B7280] bg-[#101218]/95 border-b border-white/[0.06]">
                <button type="button" onClick={() => setSortBy("name")} className="text-left hover:text-white">
                  Tiến trình {sortBy === "name" ? "▼" : ""}
                </button>
                <button type="button" onClick={() => setSortBy("pid")} className="text-left hover:text-white">
                  PID {sortBy === "pid" ? "▼" : ""}
                </button>
                <span>Cổng mở</span>
                <button type="button" onClick={() => setSortBy("cpu")} className="text-right hover:text-white">
                  CPU {sortBy === "cpu" ? "▼" : ""}
                </button>
                <button type="button" onClick={() => setSortBy("memory")} className="text-right hover:text-white">
                  RAM {sortBy === "memory" ? "▼" : ""}
                </button>
                <span className="text-right">Disk R/W</span>
              </div>
              <div className="p-2 space-y-0.5">
                {(subView === "tree"
                  ? treeRows
                  : filteredProcesses.map((proc) => ({ proc, depth: 0 }))
                ).map(({ proc, depth }) => {
                  const sel = selectedPid === proc.pid;
                  return (
                    <div
                      key={proc.pid}
                      onClick={() => setSelectedPid(proc.pid)}
                      className={`grid grid-cols-[1.5fr_76px_110px_76px_96px_96px] items-center px-3 py-2 rounded-xl text-[12px] cursor-pointer transition-colors ${
                        sel
                          ? "bg-[#8AB4F8]/14 shadow-[inset_0_0_0_1px_rgba(138,180,248,0.28)] text-white"
                          : "hover:bg-white/[0.04] text-[#E5E7EB]"
                      }`}
                    >
                      <div
                        className="truncate pr-2 flex items-center gap-1.5"
                        style={{ paddingLeft: `${depth * 14}px` }}
                      >
                        {depth > 0 && <span className="text-white/25 font-mono">└</span>}
                        <span className="truncate font-medium">{proc.name}</span>
                      </div>
                      <span className="font-mono text-[11px] text-[#9CA3AF] tabular">
                        {proc.pid}
                      </span>
                      <div className="flex gap-1 overflow-hidden">
                        {proc.ports.slice(0, 2).map((pt) => (
                          <span
                            key={pt}
                            className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#8AB4F8]/14 text-[#8AB4F8]"
                          >
                            :{pt}
                          </span>
                        ))}
                        {proc.ports.length === 0 && (
                          <span className="text-white/20 text-[11px]">—</span>
                        )}
                      </div>
                      <span
                        className={`font-mono text-[11.5px] text-right tabular ${
                          proc.cpuUsage > 15 ? "text-[#E2C285] font-semibold" : "text-[#D1D5DB]"
                        }`}
                      >
                        {proc.cpuUsage.toFixed(1)}%
                      </span>
                      <span className="font-mono text-[11.5px] text-right text-[#F4F4F6] tabular">
                        {formatBytes(proc.memoryBytes)}
                      </span>
                      <span className="font-mono text-[10.5px] text-right text-[#6B7280] tabular">
                        {formatBytes(proc.diskReadBytes + proc.diskWrittenBytes)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {selectedProc && (
          <aside className="w-[272px] shrink-0 rounded-2xl silk-sheet p-4 flex flex-col gap-3.5">
            <div>
              <div className="text-[14px] font-semibold text-white truncate">
                {selectedProc.name}
              </div>
              <div className="font-mono text-[11px] text-[#8AB4F8] mt-0.5 tabular">
                PID {selectedProc.pid} · {selectedProc.status}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="text-[#6B7280]">CPU</div>
                <div className="font-mono text-[15px] text-[#8AB4F8] tabular">
                  {selectedProc.cpuUsage.toFixed(1)}%
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="text-[#6B7280]">RAM</div>
                <div className="font-mono text-[15px] text-[#E2C285] tabular">
                  {formatBytes(selectedProc.memoryBytes)}
                </div>
              </div>
            </div>

            {selectedProc.ports.length > 0 && (
              <div>
                <div className="text-[11px] text-[#6B7280] mb-1.5">Cổng đang chiếm giữ</div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedProc.ports.map((pt) => (
                    <span
                      key={pt}
                      className="font-mono text-[10.5px] px-2.5 py-0.5 rounded-full bg-[#8AB4F8]/14 text-[#8AB4F8]"
                    >
                      :{pt}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="text-[11px] text-[#6B7280] mb-1.5">Độ ưu tiên Win32</div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {(
                  [
                    ["idle", "Idle"],
                    ["below_normal", "Thấp"],
                    ["normal", "Bình thường"],
                    ["above_normal", "Cao hơn"],
                    ["high", "Cao (High)"],
                  ] as const
                ).map(([lvl, lbl]) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => handlePriority(selectedProc.pid, lvl)}
                    className="py-1.5 px-2 rounded-xl bg-white/[0.045] hover:bg-[#8AB4F8]/16 hover:text-white border border-white/[0.06] text-[#D1D5DB]"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {selectedProc.exePath && (
              <div className="text-[10.5px] font-mono text-[#6B7280] break-all">
                {selectedProc.exePath}
              </div>
            )}

            <div className="mt-auto space-y-2 pt-2 border-t border-white/[0.06]">
              {selectedProc.exePath && (
                <button
                  type="button"
                  onClick={() => api.revealInExplorer(selectedProc.exePath).catch(() => {})}
                  className="w-full py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[12px] flex items-center justify-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#8AB4F8]" /> Mở vị trí tệp .exe
                </button>
              )}
              <button
                type="button"
                onClick={() => handleKill(selectedProc.pid, selectedProc.name)}
                className="w-full py-2 rounded-xl bg-[#F28B82]/16 hover:bg-[#F28B82]/28 border border-[#F28B82]/35 text-[#F28B82] font-medium text-[12px] flex items-center justify-center gap-1.5"
              >
                <Skull className="w-3.5 h-3.5" /> Kết thúc tiến trình
              </button>
            </div>
          </aside>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl bg-[#12151E]/95 border border-[#8AB4F8]/35 text-[12px] text-[#E5E7EB] shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
