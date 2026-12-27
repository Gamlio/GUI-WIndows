import { listen } from "@tauri-apps/api/event";
import {
  ChevronRight,
  CopyCheck,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  PieChart,
  Play,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, formatBytes } from "../lib/api";
import type {
  CleanCategory,
  DiskScanProgress,
  DiskScanResult,
  DriveInfo,
  DuplicateReport,
  FolderNode,
} from "../lib/types";

interface DiskAnalyzerViewProps {
  drives: DriveInfo[];
}

type DiskTab = "treemap" | "largest" | "duplicates" | "cleaner";

interface RectBox {
  node: FolderNode;
  x: number;
  y: number;
  w: number;
  h: number;
  colorIdx: number;
}

// Refined Obsidian Silk muted luxury palette
const SILK_PALETTE = [
  ["#4E6CA8", "#243456"],
  ["#A88C56", "#4D3E24"],
  ["#685B94", "#312A4A"],
  ["#4A7B73", "#223D39"],
  ["#8F576A", "#442630"],
  ["#546D82", "#263440"],
  ["#7A7456", "#393626"],
  ["#5C6478", "#292E38"],
];

function layoutTreemap(
  items: FolderNode[],
  x: number,
  y: number,
  w: number,
  h: number,
  offsetIdx = 0
): RectBox[] {
  const valid = items.filter((n) => n.size > 0).sort((a, b) => b.size - a.size);
  if (valid.length === 0 || w <= 0.5 || h <= 0.5) return [];
  if (valid.length === 1) {
    return [{ node: valid[0], x, y, w, h, colorIdx: offsetIdx % SILK_PALETTE.length }];
  }

  const total = valid.reduce((s, n) => s + n.size, 0);
  if (total <= 0) return [];

  let acc = 0;
  let splitIdx = 1;
  for (let i = 0; i < valid.length - 1; i++) {
    acc += valid[i].size;
    splitIdx = i + 1;
    if (acc >= total * 0.48) break;
  }

  const first = valid.slice(0, splitIdx);
  const second = valid.slice(splitIdx);
  const firstSum = first.reduce((s, n) => s + n.size, 0);
  const ratio = firstSum / total;

  if (w >= h) {
    const w1 = w * ratio;
    return [
      ...layoutTreemap(first, x, y, w1, h, offsetIdx),
      ...layoutTreemap(second, x + w1, y, w - w1, h, offsetIdx + first.length),
    ];
  } else {
    const h1 = h * ratio;
    return [
      ...layoutTreemap(first, x, y, w, h1, offsetIdx),
      ...layoutTreemap(second, x, y + h1, w, h - h1, offsetIdx + first.length),
    ];
  }
}

export function DiskAnalyzerView({ drives }: DiskAnalyzerViewProps) {
  const [targetPath, setTargetPath] = useState(drives[0]?.mountPoint || "C:\\Users");
  const [activeTab, setActiveTab] = useState<DiskTab>("treemap");
  const [chartKind, setChartKind] = useState<"treemap" | "sunburst">("treemap");
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<DiskScanProgress | null>(null);
  const [result, setResult] = useState<DiskScanResult | null>(null);
  const [drillStack, setDrillStack] = useState<FolderNode[]>([]);
  const [hovered, setHovered] = useState<FolderNode | null>(null);

  const [dupLoading, setDupLoading] = useState(false);
  const [dupReport, setDupReport] = useState<DuplicateReport | null>(null);
  const [cleanLoading, setCleanLoading] = useState(false);
  const [cleanCats, setCleanCats] = useState<CleanCategory[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<DiskScanProgress>("disk-scan-progress", (e) => {
      setProgress(e.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (activeTab === "cleaner" && cleanCats.length === 0 && !cleanLoading) {
      loadTempClean();
    }
  }, [activeTab]);

  const startScan = async (customPath?: string) => {
    const p = (customPath ?? targetPath).trim();
    if (!p) return;
    setTargetPath(p);
    setScanning(true);
    setProgress(null);
    try {
      const res = await api.scanDisk(p);
      setResult(res);
      setDrillStack([res.root]);
      setHovered(null);
    } catch (e) {
      notify(String(e));
    } finally {
      setScanning(false);
    }
  };

  const stopScan = () => api.cancelDiskScan().catch(() => {});

  const runDuplicates = async () => {
    setDupLoading(true);
    try {
      const rep = await api.findDuplicates(targetPath, 256 * 1024);
      setDupReport(rep);
    } catch (e) {
      notify(String(e));
    } finally {
      setDupLoading(false);
    }
  };

  const loadTempClean = async () => {
    setCleanLoading(true);
    try {
      const cats = await api.scanTempClean();
      setCleanCats(cats);
    } catch (e) {
      notify(String(e));
    } finally {
      setCleanLoading(false);
    }
  };

  const handleRecycle = async (paths: string[], label: string) => {
    try {
      const n = await api.deleteToTrash(paths);
      notify(`Đã chuyển ${n} mục (${label}) vào Recycle Bin`);
      if (activeTab === "cleaner") loadTempClean();
    } catch (e) {
      notify(String(e));
    }
  };

  const currentNode = drillStack[drillStack.length - 1] ?? result?.root ?? null;
  const treemapBoxes = useMemo(() => {
    if (!currentNode) return [];
    return layoutTreemap(currentNode.children.slice(0, 22), 0, 0, 100, 100);
  }, [currentNode]);

  const sunburstSegments = useMemo(() => {
    if (!currentNode || currentNode.size <= 0) return [];
    const items = currentNode.children.filter((c) => c.size > 0).slice(0, 10);
    const total = items.reduce((s, c) => s + c.size, 0);
    if (total <= 0) return [];
    let angle = -Math.PI / 2;
    return items.map((item, idx) => {
      const span = (item.size / total) * Math.PI * 2;
      const startA = angle;
      const endA = angle + Math.max(0.03, span - 0.015);
      angle += span;
      const rOut = 126;
      const rIn = 64;
      const x1 = 150 + rOut * Math.cos(startA);
      const y1 = 150 + rOut * Math.sin(startA);
      const x2 = 150 + rOut * Math.cos(endA);
      const y2 = 150 + rOut * Math.sin(endA);
      const x3 = 150 + rIn * Math.cos(endA);
      const y3 = 150 + rIn * Math.sin(endA);
      const x4 = 150 + rIn * Math.cos(startA);
      const y4 = 150 + rIn * Math.sin(startA);
      const large = endA - startA > Math.PI ? 1 : 0;
      const d = `M ${x1} ${y1} A ${rOut} ${rOut} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 ${large} 0 ${x4} ${y4} Z`;
      return {
        node: item,
        d,
        color: SILK_PALETTE[idx % SILK_PALETTE.length][0],
      };
    });
  }, [currentNode]);

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 p-4 gap-3.5 overflow-hidden">
      {/* Top Drive & Path Controls */}
      <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {drives.map((d) => (
            <button
              key={d.mountPoint}
              type="button"
              onClick={() => setTargetPath(d.mountPoint)}
              className={`px-3 py-1.5 rounded-full text-[12px] border flex items-center gap-1.5 transition-colors ${
                targetPath.toLowerCase() === d.mountPoint.toLowerCase()
                  ? "bg-[#8AB4F8]/16 border-[#8AB4F8]/35 text-white"
                  : "bg-white/[0.03] border-white/[0.07] text-[#D1D5DB] hover:bg-white/[0.07]"
              }`}
            >
              <HardDrive className="w-3.5 h-3.5 text-[#8AB4F8]" />
              <span>{d.mountPoint}</span>
              <span className="font-mono text-[10.5px] text-[#9CA3AF]">{d.usedPercent}%</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-1 max-w-[490px]">
          <input
            value={targetPath}
            onChange={(e) => setTargetPath(e.target.value)}
            placeholder="Nhập thư mục hoặc ổ đĩa cần quét (vd C:\Users)..."
            className="flex-1 h-8 px-3.5 rounded-full bg-white/[0.04] border border-white/[0.09] focus:border-[#8AB4F8]/45 font-mono text-[12px] text-white outline-none"
          />
          {scanning ? (
            <button
              type="button"
              onClick={stopScan}
              className="h-8 px-4 rounded-full bg-[#F28B82]/16 border border-[#F28B82]/35 text-[#F28B82] text-[12px] font-medium flex items-center gap-1.5"
            >
              <Square className="w-3 h-3" /> Dừng
            </button>
          ) : (
            <button
              type="button"
              onClick={() => startScan()}
              className="h-8 px-4 rounded-full bg-[#F4F4F6] hover:bg-white text-[#0B0C10] text-[12px] font-semibold flex items-center gap-1.5 shrink-0"
            >
              <Play className="w-3.5 h-3.5" /> Quét song song
            </button>
          )}
        </div>
      </div>

      {scanning && (
        <div className="px-4 py-2.5 rounded-2xl bg-[#8AB4F8]/10 border border-[#8AB4F8]/25 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium text-[#F4F4F6]">
              Đang quét song song (jwalk + rayon)...{" "}
              <span className="font-mono text-[#8AB4F8] tabular">
                {(progress?.filesScanned ?? 0).toLocaleString()} tệp ·{" "}
                {formatBytes(progress?.bytesScanned ?? 0)}
              </span>
            </div>
            <div className="text-[11px] font-mono text-[#9CA3AF] truncate mt-0.5">
              {progress?.currentPath || targetPath}
            </div>
          </div>
          <span className="font-mono text-[11.5px] text-[#E2C285] shrink-0 tabular">
            {((progress?.elapsedMs ?? 0) / 1000).toFixed(1)}s
          </span>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="flex items-center justify-between gap-2 shrink-0 flex-wrap">
        <div className="flex items-center gap-1.5">
          {(
            [
              ["treemap", "Bản đồ dung lượng", LayoutGrid],
              ["largest", "Top tệp lớn nhất", HardDrive],
              ["duplicates", "File trùng", CopyCheck],
              ["cleaner", "Dọn Temp & Cache", Sparkles],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] border transition-colors ${
                activeTab === id
                  ? "bg-[#8AB4F8]/15 border-[#8AB4F8]/35 text-white font-medium"
                  : "bg-white/[0.03] border-white/[0.06] text-[#9CA3AF] hover:bg-white/[0.07]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>

        {result && activeTab === "treemap" && (
          <div className="flex items-center gap-2.5 text-[11.5px]">
            <span className="font-mono text-[#9CA3AF] tabular">
              {result.totalFiles.toLocaleString()} tệp · {formatBytes(result.totalSize)} ·{" "}
              {(result.elapsedMs / 1000).toFixed(2)}s
            </span>
            <div className="flex rounded-full bg-white/[0.04] border border-white/[0.07] p-0.5">
              <button
                type="button"
                onClick={() => setChartKind("treemap")}
                className={`px-2.5 py-0.5 rounded-full text-[11px] flex items-center gap-1 ${
                  chartKind === "treemap" ? "bg-[#8AB4F8]/20 text-white" : "text-[#9CA3AF]"
                }`}
              >
                <LayoutGrid className="w-3 h-3" /> Treemap
              </button>
              <button
                type="button"
                onClick={() => setChartKind("sunburst")}
                className={`px-2.5 py-0.5 rounded-full text-[11px] flex items-center gap-1 ${
                  chartKind === "sunburst" ? "bg-[#8AB4F8]/20 text-white" : "text-[#9CA3AF]"
                }`}
              >
                <PieChart className="w-3 h-3" /> Sunburst
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeTab === "treemap" && (
          <>
            {!currentNode ? (
              <div className="flex-1 rounded-2xl silk-sheet flex flex-col items-center justify-center text-center p-8 gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#8AB4F8]/12 border border-[#8AB4F8]/25 flex items-center justify-center text-[#8AB4F8]">
                  <HardDrive className="w-6 h-6" />
                </div>
                <div className="text-[15px] font-semibold text-[#F4F4F6]">
                  Phân tích dung lượng ổ đĩa bằng Rust đa luồng
                </div>
                <p className="text-[12.5px] text-[#9CA3AF] max-w-md leading-relaxed">
                  Chọn ổ đĩa hoặc thư mục phía trên rồi nhấn <strong>Quét song song</strong> để hiển thị bản đồ Treemap &amp; Sunburst tương tác.
                </p>
                <button
                  type="button"
                  onClick={() => startScan()}
                  className="mt-1 px-5 py-2 rounded-full bg-[#F4F4F6] hover:bg-white text-[#0B0C10] font-semibold text-[12.5px]"
                >
                  Bắt đầu quét {targetPath}
                </button>
              </div>
            ) : (
              <div className="flex-1 flex flex-col gap-2.5 min-h-0">
                <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06] text-[12px] shrink-0">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {drillStack.map((node, idx) => (
                      <div key={`${node.path}-${idx}`} className="flex items-center gap-1 shrink-0">
                        {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-white/30" />}
                        <button
                          type="button"
                          onClick={() => setDrillStack((s) => s.slice(0, idx + 1))}
                          className={`px-1.5 py-0.5 rounded-md hover:bg-white/[0.07] ${
                            idx === drillStack.length - 1
                              ? "text-[#E2C285] font-semibold"
                              : "text-[#D1D5DB]"
                          }`}
                        >
                          {node.name}
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="font-mono text-[11px] text-[#9CA3AF] shrink-0 ml-3 tabular">
                    {hovered
                      ? `${hovered.name} — ${formatBytes(hovered.size)} (${(
                          (hovered.size / Math.max(1, currentNode.size)) *
                          100
                        ).toFixed(1)}%)`
                      : `Tổng: ${formatBytes(currentNode.size)}`}
                  </div>
                </div>

                <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1.5fr_0.85fr] gap-3 min-h-0">
                  {chartKind === "treemap" ? (
                    <div className="relative rounded-2xl bg-black/30 border border-white/[0.07] overflow-hidden min-h-[260px]">
                      {treemapBoxes.map((b, i) => {
                        const [c1, c2] = SILK_PALETTE[b.colorIdx];
                        const pct = ((b.node.size / Math.max(1, currentNode.size)) * 100).toFixed(1);
                        const canDrill = b.node.isDir && b.node.children.length > 0;
                        return (
                          <div
                            key={`${b.node.path}-${i}`}
                            onMouseEnter={() => setHovered(b.node)}
                            onMouseLeave={() => setHovered(null)}
                            onClick={() => {
                              if (canDrill) setDrillStack((s) => [...s, b.node]);
                            }}
                            style={{
                              left: `${b.x}%`,
                              top: `${b.y}%`,
                              width: `${b.w}%`,
                              height: `${b.h}%`,
                              padding: "3.5px",
                            }}
                            className="absolute"
                          >
                            <div
                              style={{
                                background: `linear-gradient(155deg, ${c1}BB, ${c2}CC)`,
                              }}
                              className={`w-full h-full rounded-xl border border-white/15 hover:border-white/45 p-2.5 flex flex-col justify-between overflow-hidden transition-all ${
                                canDrill ? "cursor-pointer" : "cursor-default"
                              }`}
                            >
                              {b.w > 9 && b.h > 10 && (
                                <div className="text-[12px] font-semibold text-white truncate">
                                  {b.node.name}
                                </div>
                              )}
                              {b.w > 11 && b.h > 14 && (
                                <div className="font-mono text-[10.5px] text-white/85 tabular">
                                  {formatBytes(b.node.size)} ({pct}%)
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-2xl silk-sheet flex items-center justify-center p-4">
                      <svg viewBox="0 0 300 300" className="w-[300px] h-[300px] max-w-full">
                        {sunburstSegments.map((seg, i) => (
                          <path
                            key={i}
                            d={seg.d}
                            fill={seg.color}
                            fillOpacity={hovered?.path === seg.node.path ? 0.96 : 0.78}
                            stroke="rgba(255,255,255,0.2)"
                            strokeWidth="1"
                            className="cursor-pointer transition-opacity"
                            onMouseEnter={() => setHovered(seg.node)}
                            onMouseLeave={() => setHovered(null)}
                            onClick={() => {
                              if (seg.node.isDir && seg.node.children.length > 0) {
                                setDrillStack((s) => [...s, seg.node]);
                              }
                            }}
                          />
                        ))}
                        <text
                          x="150"
                          y="144"
                          textAnchor="middle"
                          fill="#F4F4F6"
                          fontSize="14"
                          fontWeight="600"
                        >
                          {hovered ? formatBytes(hovered.size) : formatBytes(currentNode.size)}
                        </text>
                        <text
                          x="150"
                          y="163"
                          textAnchor="middle"
                          fill="#9CA3AF"
                          fontSize="10.5"
                        >
                          {(hovered?.name || currentNode.name).slice(0, 18)}
                        </text>
                      </svg>
                    </div>
                  )}

                  <div className="rounded-2xl silk-sheet overflow-y-auto p-2.5 space-y-1">
                    {currentNode.children.map((child, idx) => {
                      const pct = (child.size / Math.max(1, currentNode.size)) * 100;
                      const canDrill = child.isDir && child.children.length > 0;
                      return (
                        <div
                          key={`${child.path}-${idx}`}
                          onMouseEnter={() => setHovered(child)}
                          onMouseLeave={() => setHovered(null)}
                          onClick={() => canDrill && setDrillStack((s) => [...s, child])}
                          className={`p-2.5 rounded-xl border border-transparent hover:border-white/[0.08] hover:bg-white/[0.04] ${
                            canDrill ? "cursor-pointer" : ""
                          }`}
                        >
                          <div className="flex items-center justify-between text-[12px] gap-2">
                            <span className="truncate font-medium text-[#F4F4F6]">
                              {child.name}
                            </span>
                            <span className="font-mono text-[11px] text-[#E2C285] shrink-0 tabular">
                              {formatBytes(child.size)}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.max(2, pct)}%`,
                                background: SILK_PALETTE[idx % SILK_PALETTE.length][0],
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === "largest" && (
          <div className="flex-1 rounded-2xl silk-sheet overflow-y-auto p-2.5 space-y-1">
            {!result || result.largestFiles.length === 0 ? (
              <div className="py-16 text-center text-[13px] text-[#6B7280]">
                Chưa có dữ liệu. Hãy nhấn &ldquo;Quét song song&rdquo; để liệt kê các tệp chiếm dung lượng lớn nhất.
              </div>
            ) : (
              result.largestFiles.map((f) => (
                <div
                  key={f.path}
                  className="px-3.5 py-2.5 rounded-xl hover:bg-white/[0.04] flex items-center justify-between gap-3 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#F4F4F6] truncate">{f.name}</div>
                    <div className="font-mono text-[10.5px] text-[#6B7280] truncate">{f.path}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[12px] text-[#E2C285] font-semibold tabular">
                      {formatBytes(f.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() => api.revealInExplorer(f.path).catch(() => {})}
                      className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1]"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRecycle([f.path], f.name)}
                      className="p-1.5 rounded-lg bg-[#F28B82]/14 hover:bg-[#F28B82]/26 text-[#F28B82]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "duplicates" && (
          <div className="flex-1 flex flex-col gap-3 min-h-0">
            <div className="flex items-center justify-between px-4 py-3 rounded-2xl silk-sheet shrink-0">
              <div className="text-[12.5px]">
                <span className="font-semibold text-white">Tìm file trùng</span>
                <span className="text-[#9CA3AF] ml-2">
                  trên <code>{targetPath}</code>
                </span>
              </div>
              <button
                type="button"
                onClick={runDuplicates}
                disabled={dupLoading}
                className="px-4 py-1.5 rounded-full bg-[#F4F4F6] hover:bg-white text-[#0B0C10] font-semibold text-[12px]"
              >
                {dupLoading ? "Đang quét..." : "Quét file trùng"}
              </button>
            </div>

            <div className="flex-1 rounded-2xl silk-sheet overflow-y-auto p-3 space-y-2.5">
              {dupReport && (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#8AB4F8]/10 border border-[#8AB4F8]/25 text-[12px] flex justify-between">
                  <span>
                    Đã kiểm tra <strong>{dupReport.scannedFiles.toLocaleString()}</strong> tệp trong{" "}
                    {(dupReport.elapsedMs / 1000).toFixed(2)}s ·{" "}
                    <strong>{dupReport.groups.length}</strong> nhóm trùng
                  </span>
                  <span className="font-mono font-semibold text-[#E2C285] tabular">
                    Giải phóng được: {formatBytes(dupReport.totalWastedBytes)}
                  </span>
                </div>
              )}

              {dupReport?.groups.map((g) => (
                <div
                  key={g.hash}
                  className="p-3.5 rounded-xl bg-white/[0.025] border border-white/[0.06] space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-mono text-[#8AB4F8]">
                      #{g.hash.slice(0, 8)} · {formatBytes(g.fileSize)} × {g.files.length} bản
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRecycle(g.files.slice(1), `bản trùng ${g.hash}`)}
                      className="px-3 py-1 rounded-full bg-[#F28B82]/14 hover:bg-[#F28B82]/26 text-[#F28B82] text-[11px]"
                    >
                      Giữ 1 bản gốc, xóa {g.files.length - 1} bản thừa ({formatBytes(g.wastedBytes)})
                    </button>
                  </div>
                  {g.files.map((fp, i) => (
                    <div
                      key={fp}
                      className="text-[11px] font-mono text-[#D1D5DB] truncate pl-2"
                    >
                      <span className={i === 0 ? "text-[#E2C285]" : "text-[#6B7280]"}>
                        {i === 0 ? "[GỐC] " : "[TRÙNG] "}
                      </span>
                      {fp}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "cleaner" && (
          <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-y-auto">
            <div className="flex items-center justify-between px-4 py-3 rounded-2xl silk-sheet">
              <div className="text-[12.5px] text-[#D1D5DB]">
                Quét thư mục tạm an toàn trên Windows — mọi mục dọn đều chuyển vào <strong>Recycle Bin</strong>.
              </div>
              <button
                type="button"
                onClick={loadTempClean}
                disabled={cleanLoading}
                className="px-3.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-[12px]"
              >
                {cleanLoading ? "Đang kiểm tra..." : "Quét lại"}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {cleanCats.map((cat) => (
                <div
                  key={cat.id}
                  className="p-4 rounded-2xl silk-sheet flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[13.5px] font-semibold text-white">{cat.title}</div>
                      <span className="font-mono text-[14px] font-semibold text-[#E2C285] tabular">
                        {formatBytes(cat.totalBytes)}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[#9CA3AF] mt-1">{cat.description}</p>
                    <div className="font-mono text-[10.5px] text-[#6B7280] mt-1.5 truncate">
                      {cat.path} ({cat.fileCount.toLocaleString()} tệp)
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => api.revealInExplorer(cat.path).catch(() => {})}
                      className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-[11.5px]"
                    >
                      Mở thư mục
                    </button>
                    <button
                      type="button"
                      disabled={cat.samplePaths.length === 0}
                      onClick={() => handleRecycle(cat.samplePaths, cat.title)}
                      className="flex-1 py-1.5 rounded-xl bg-[#E2C285]/16 hover:bg-[#E2C285]/26 disabled:opacity-40 border border-[#E2C285]/35 text-[#FDE68A] font-medium text-[11.5px]"
                    >
                      Dọn vào Recycle Bin
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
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
