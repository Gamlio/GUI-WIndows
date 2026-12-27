import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileArchive,
  FileCode2,
  FileImage,
  FileMusic,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, formatBytes, formatTimestamp } from "../lib/api";
import type {
  DirListing,
  DriveInfo,
  FileEntry,
  FilePreview,
  SearchHit,
} from "../lib/types";

interface ExplorerViewProps {
  drives: DriveInfo[];
  initialPath?: string | null;
  onConsumeInitialPath?: () => void;
}

interface TabState {
  id: string;
  path: string;
  history: string[];
  historyIdx: number;
}

type SortKey = "name" | "size" | "modified" | "type";

function categoryIcon(entry: { isDir: boolean; category?: string }) {
  if (entry.isDir) return <Folder className="w-4 h-4 text-[#8AB4F8] shrink-0" />;
  switch (entry.category) {
    case "code":
      return <FileCode2 className="w-4 h-4 text-[#E2C285] shrink-0" />;
    case "image":
      return <FileImage className="w-4 h-4 text-[#A5B4FC] shrink-0" />;
    case "video":
      return <FileVideo className="w-4 h-4 text-[#C4B5FD] shrink-0" />;
    case "audio":
      return <FileMusic className="w-4 h-4 text-[#E2C285] shrink-0" />;
    case "archive":
      return <FileArchive className="w-4 h-4 text-[#D6B88D] shrink-0" />;
    case "doc":
      return <FileText className="w-4 h-4 text-[#93C5FD] shrink-0" />;
    default:
      return <File className="w-4 h-4 text-[#9CA3AF] shrink-0" />;
  }
}

function folderLabel(p: string) {
  const clean = p.replace(/[\\/]+$/, "");
  if (!clean) return p;
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean;
}

function splitBreadcrumbs(path: string): { label: string; fullPath: string }[] {
  if (!path) return [];
  const normalized = path.replace(/\//g, "\\");
  const parts = normalized.split("\\").filter(Boolean);
  const out: { label: string; fullPath: string }[] = [];
  let acc = "";
  parts.forEach((seg, idx) => {
    if (idx === 0 && seg.endsWith(":")) {
      acc = `${seg}\\`;
      out.push({ label: seg, fullPath: acc });
    } else {
      acc = acc.endsWith("\\") ? `${acc}${seg}` : `${acc}\\${seg}`;
      out.push({ label: seg, fullPath: acc });
    }
  });
  return out;
}

interface PaneProps {
  paneId: "left" | "right";
  active: boolean;
  path: string;
  showHidden: boolean;
  viewMode: "list" | "grid";
  onActivate: () => void;
  onNavigate: (newPath: string) => void;
  onSelectEntry: (entry: FileEntry | null) => void;
  selectedPath: string | null;
  refreshNonce: number;
  onNotify: (msg: string) => void;
}

function ExplorerPane({
  paneId,
  active,
  path,
  showHidden,
  viewMode,
  onActivate,
  onNavigate,
  onSelectEntry,
  selectedPath,
  refreshNonce,
  onNotify,
}: PaneProps) {
  const [listing, setListing] = useState<DirListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState(path);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [deepHits, setDeepHits] = useState<SearchHit[] | null>(null);
  const [deepSearching, setDeepSearching] = useState(false);

  useEffect(() => {
    setPathDraft(path);
    setDeepHits(null);
  }, [path]);

  useEffect(() => {
    if (!path) return;
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .listDirectory(path, showHidden)
      .then((res) => {
        if (!alive) return;
        setListing(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(String(err));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [path, showHidden, refreshNonce]);

  const sortedEntries = useMemo(() => {
    if (!listing) return [];
    const q = filterText.trim().toLowerCase();
    const arr = q
      ? listing.entries.filter((e) => e.name.toLowerCase().includes(q))
      : [...listing.entries];

    arr.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let cmp = 0;
      if (sortKey === "name") cmp = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      else if (sortKey === "size") cmp = a.size - b.size;
      else if (sortKey === "modified") cmp = a.modifiedTs - b.modifiedTs;
      else cmp = a.extension.localeCompare(b.extension);
      return sortAsc ? cmp : -cmp;
    });
    return arr;
  }, [listing, filterText, sortKey, sortAsc]);

  const runDeepSearch = async () => {
    const q = filterText.trim();
    if (!q || !path) return;
    setDeepSearching(true);
    try {
      const hits = await api.fuzzySearch(path, q, 80);
      setDeepHits(hits);
    } catch (e) {
      onNotify(`Lỗi tìm kiếm: ${String(e)}`);
    } finally {
      setDeepSearching(false);
    }
  };

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortAsc((v) => !v);
    else {
      setSortKey(k);
      setSortAsc(k === "name");
    }
  };

  const crumbs = splitBreadcrumbs(listing?.path || path);

  return (
    <div
      onMouseDown={onActivate}
      className={`flex flex-col flex-1 min-w-0 min-h-0 rounded-2xl border transition-colors overflow-hidden ${
        active
          ? "border-[#8AB4F8]/25 bg-white/[0.025]"
          : "border-white/[0.06] bg-white/[0.015]"
      }`}
    >
      {/* Breadcrumb & Filter Bar */}
      <div className="px-3 py-2.5 border-b border-white/[0.06] flex items-center gap-2">
        <button
          type="button"
          onClick={() => listing?.parent && onNavigate(listing.parent)}
          disabled={!listing?.parent}
          title="Lên thư mục cha"
          className="p-1.5 rounded-lg hover:bg-white/[0.07] disabled:opacity-30 text-[#D1D5DB]"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>

        {editingPath ? (
          <input
            autoFocus
            value={pathDraft}
            onChange={(e) => setPathDraft(e.target.value)}
            onBlur={() => setEditingPath(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setEditingPath(false);
                onNavigate(pathDraft.trim());
              } else if (e.key === "Escape") {
                setEditingPath(false);
                setPathDraft(path);
              }
            }}
            className="flex-1 min-w-0 h-8 px-3 rounded-xl bg-black/40 border border-[#8AB4F8]/45 font-mono text-[12px] text-white outline-none"
          />
        ) : (
          <div
            onDoubleClick={() => setEditingPath(true)}
            title="Nháy đúp để nhập đường dẫn trực tiếp"
            className="flex-1 min-w-0 h-8 px-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center gap-1 overflow-x-auto text-[12.5px]"
          >
            {crumbs.map((c, idx) => (
              <div key={c.fullPath} className="flex items-center gap-1 shrink-0">
                {idx > 0 && <span className="text-white/25">›</span>}
                <button
                  type="button"
                  onClick={() => onNavigate(c.fullPath)}
                  className={`px-1.5 py-0.5 rounded-md hover:bg-white/[0.07] transition-colors ${
                    idx === crumbs.length - 1
                      ? "text-[#F4F4F6] font-semibold"
                      : "text-[#9CA3AF]"
                  }`}
                >
                  {c.label}
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5 bg-white/[0.035] border border-white/[0.07] rounded-full px-3 h-8 w-52 shrink-0 focus-within:border-[#8AB4F8]/45">
          <Search className="w-3.5 h-3.5 text-[#8AB4F8] shrink-0" />
          <input
            value={filterText}
            onChange={(e) => {
              setFilterText(e.target.value);
              if (!e.target.value.trim()) setDeepHits(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") runDeepSearch();
            }}
            placeholder="Lọc / Enter tìm sâu..."
            className="w-full bg-transparent text-[11.5px] text-white placeholder-[#6B7280] outline-none"
          />
          {filterText && (
            <button
              type="button"
              onClick={runDeepSearch}
              className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#8AB4F8]/18 text-[#BFDBFE]"
            >
              {deepSearching ? "..." : "Sâu"}
            </button>
          )}
        </div>
      </div>

      {deepHits !== null && (
        <div className="px-3.5 py-1.5 bg-[#8AB4F8]/10 border-b border-[#8AB4F8]/20 flex items-center justify-between text-[11.5px]">
          <span className="text-[#DBEAFE]">
            Tìm sâu Rust <code>nucleo</code>: <strong>{deepHits.length}</strong> mục khớp &ldquo;{filterText}&rdquo;
          </span>
          <button
            type="button"
            onClick={() => setDeepHits(null)}
            className="text-[#D1D5DB] hover:text-white flex items-center gap-1"
          >
            <X className="w-3 h-3" /> Quay lại
          </button>
        </div>
      )}

      {/* Listing */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {error ? (
          <div className="p-6 text-[13px] text-[#F28B82]">{error}</div>
        ) : deepHits !== null ? (
          <div className="p-2 space-y-0.5">
            {deepHits.map((hit) => (
              <div
                key={hit.path}
                onDoubleClick={() =>
                  hit.isDir ? onNavigate(hit.path) : api.openItem(hit.path).catch(() => {})
                }
                onClick={() =>
                  onSelectEntry({
                    name: hit.name,
                    path: hit.path,
                    isDir: hit.isDir,
                    size: hit.size,
                    modifiedTs: 0,
                    extension: hit.name.split(".").pop()?.toLowerCase() || "",
                    category: hit.isDir ? "dir" : "other",
                    isHidden: false,
                  })
                }
                className={`px-3 py-2 rounded-xl flex items-center justify-between cursor-pointer text-[12.5px] ${
                  selectedPath === hit.path
                    ? "bg-[#8AB4F8]/14 shadow-[inset_0_0_0_1px_rgba(138,180,248,0.28)]"
                    : "hover:bg-white/[0.04]"
                }`}
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  {categoryIcon({ isDir: hit.isDir })}
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#F4F4F6]">{hit.name}</div>
                    <div className="truncate text-[11px] font-mono text-[#6B7280]">{hit.path}</div>
                  </div>
                </div>
                <span className="font-mono text-[11px] text-[#9CA3AF] ml-3 shrink-0 tabular">
                  {hit.isDir ? "DIR" : formatBytes(hit.size)}
                </span>
              </div>
            ))}
          </div>
        ) : viewMode === "list" ? (
          <div>
            <div className="sticky top-0 z-10 grid grid-cols-[1fr_76px_96px_132px] px-4 py-2 text-[11px] font-medium text-[#6B7280] bg-[#101218]/95 border-b border-white/[0.06]">
              <button type="button" onClick={() => toggleSort("name")} className="text-left hover:text-white">
                Tên mục {sortKey === "name" ? (sortAsc ? "▲" : "▼") : ""}
              </button>
              <button type="button" onClick={() => toggleSort("type")} className="text-left hover:text-white">
                Loại
              </button>
              <button type="button" onClick={() => toggleSort("size")} className="text-right hover:text-white">
                Kích thước {sortKey === "size" ? (sortAsc ? "▲" : "▼") : ""}
              </button>
              <button type="button" onClick={() => toggleSort("modified")} className="text-right hover:text-white">
                Cập nhật {sortKey === "modified" ? (sortAsc ? "▲" : "▼") : ""}
              </button>
            </div>
            <div className="p-2 space-y-0.5">
              {sortedEntries.map((entry) => {
                const isSel = selectedPath === entry.path;
                return (
                  <div
                    key={entry.path}
                    onClick={() => onSelectEntry(entry)}
                    onDoubleClick={() => {
                      if (entry.isDir) onNavigate(entry.path);
                      else api.openItem(entry.path).catch((e) => onNotify(String(e)));
                    }}
                    className={`grid grid-cols-[1fr_76px_96px_132px] items-center px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
                      isSel
                        ? "bg-[#8AB4F8]/[0.14] text-white shadow-[inset_0_0_0_1px_rgba(138,180,248,0.28)]"
                        : "text-[#E5E7EB] hover:bg-white/[0.04]"
                    } ${entry.isHidden ? "opacity-60" : ""}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-2">
                      {categoryIcon(entry)}
                      <span className="truncate">{entry.name}</span>
                    </div>
                    <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded-full bg-white/[0.05] text-[#9CA3AF] w-fit">
                      {entry.isDir ? "DIR" : entry.extension || "FILE"}
                    </span>
                    <span className="font-mono text-[11.5px] text-right text-[#D1D5DB] tabular">
                      {entry.isDir ? "—" : formatBytes(entry.size)}
                    </span>
                    <span className="font-mono text-[11px] text-right text-[#6B7280] tabular">
                      {formatTimestamp(entry.modifiedTs)}
                    </span>
                  </div>
                );
              })}
              {!loading && sortedEntries.length === 0 && (
                <div className="py-14 text-center text-[12.5px] text-[#6B7280]">
                  Thư mục trống hoặc không có mục khớp bộ lọc.
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-3.5 grid grid-cols-[repeat(auto-fill,minmax(126px,1fr))] gap-2.5">
            {sortedEntries.map((entry) => {
              const isSel = selectedPath === entry.path;
              return (
                <div
                  key={entry.path}
                  onClick={() => onSelectEntry(entry)}
                  onDoubleClick={() => {
                    if (entry.isDir) onNavigate(entry.path);
                    else api.openItem(entry.path).catch((e) => onNotify(String(e)));
                  }}
                  className={`p-3 rounded-2xl flex flex-col items-center text-center gap-2 cursor-pointer transition-colors ${
                    isSel
                      ? "bg-[#8AB4F8]/15 shadow-[inset_0_0_0_1px_rgba(138,180,248,0.3)] text-white"
                      : "bg-white/[0.025] hover:bg-white/[0.055] text-[#E5E7EB]"
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center">
                    {categoryIcon(entry)}
                  </div>
                  <div className="w-full truncate text-[12px] font-medium">{entry.name}</div>
                  <div className="font-mono text-[10px] text-[#6B7280] tabular">
                    {entry.isDir ? "Thư mục" : formatBytes(entry.size)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quiet Footer */}
      <div className="px-4 py-1.5 border-t border-white/[0.06] bg-black/15 flex items-center justify-between text-[11px] text-[#6B7280] font-mono tabular">
        <span>
          {loading
            ? "Đang tải..."
            : `${listing?.totalDirs ?? 0} thư mục · ${listing?.totalFiles ?? 0} tệp`}
        </span>
        <span className="text-[#8AB4F8]/85">
          {paneId === "left" ? "Pane 1" : "Pane 2"} · {listing ? `${listing.elapsedMs} ms` : ""}
        </span>
      </div>
    </div>
  );
}

export function ExplorerView({
  drives,
  initialPath,
  onConsumeInitialPath,
}: ExplorerViewProps) {
  const [tabs, setTabs] = useState<TabState[]>([
    { id: "tab-1", path: drives[0]?.mountPoint || "C:\\", history: ["C:\\"], historyIdx: 0 },
  ]);
  const [activeTabId, setActiveTabId] = useState("tab-1");
  const [dualPane, setDualPane] = useState(false);
  const [rightPath, setRightPath] = useState("C:\\");
  const [activePane, setActivePane] = useState<"left" | "right">("left");
  const [showHidden, setShowHidden] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [selectedEntry, setSelectedEntry] = useState<FileEntry | null>(null);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [folderCalcSize, setFolderCalcSize] = useState<[number, number] | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<"newFolder" | "rename" | null>(null);
  const [modalInput, setModalInput] = useState("");

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }, []);

  const currentTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const currentPanePath = activePane === "left" ? currentTab.path : rightPath;

  const navigateTab = useCallback((tabId: string, newPath: string) => {
    if (!newPath) return;
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId || t.path === newPath) return t;
        const sliced = t.history.slice(0, t.historyIdx + 1);
        sliced.push(newPath);
        return { ...t, path: newPath, history: sliced, historyIdx: sliced.length - 1 };
      })
    );
  }, []);

  const navigateCurrentPane = useCallback(
    (newPath: string) => {
      if (activePane === "left") navigateTab(activeTabId, newPath);
      else setRightPath(newPath);
    },
    [activePane, activeTabId, navigateTab]
  );

  useEffect(() => {
    api
      .getQuickAccess()
      .then((qa) => {
        if (qa.length > 0 && !initialPath) {
          const start = qa[0].path;
          setTabs([{ id: "tab-1", path: start, history: [start], historyIdx: 0 }]);
          setRightPath(qa[2]?.path || qa[0].path);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialPath) {
      navigateCurrentPane(initialPath);
      onConsumeInitialPath?.();
    }
  }, [initialPath, navigateCurrentPane, onConsumeInitialPath]);

  const goBack = () => {
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTabId || t.historyIdx <= 0) return t;
        const ni = t.historyIdx - 1;
        return { ...t, historyIdx: ni, path: t.history[ni] };
      })
    );
  };

  const goForward = () => {
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTabId || t.historyIdx >= t.history.length - 1) return t;
        const ni = t.historyIdx + 1;
        return { ...t, historyIdx: ni, path: t.history[ni] };
      })
    );
  };

  const addTab = () => {
    const id = `tab-${Date.now()}`;
    const p = currentTab.path;
    setTabs((prev) => [...prev, { id, path: p, history: [p], historyIdx: 0 }]);
    setActiveTabId(id);
  };

  const closeTab = (id: string) => {
    if (tabs.length <= 1) return;
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) setActiveTabId(remaining[remaining.length - 1].id);
  };

  useEffect(() => {
    setFolderCalcSize(null);
    if (!selectedEntry) {
      setPreview(null);
      return;
    }
    let alive = true;
    api
      .previewFile(selectedEntry.path)
      .then((res) => {
        if (alive) setPreview(res);
      })
      .catch(() => {
        if (alive) setPreview(null);
      });
    return () => {
      alive = false;
    };
  }, [selectedEntry]);

  const handleComputeFolderSize = async () => {
    if (!selectedEntry?.isDir) return;
    setCalcLoading(true);
    try {
      const res = await api.folderSize(selectedEntry.path);
      setFolderCalcSize(res);
    } catch (e) {
      notify(String(e));
    } finally {
      setCalcLoading(false);
    }
  };

  const handleConfirmModal = async () => {
    const val = modalInput.trim();
    if (!val) return;
    try {
      if (modalMode === "newFolder") {
        await api.createFolder(currentPanePath, val);
        notify(`Đã tạo thư mục "${val}"`);
      } else if (modalMode === "rename" && selectedEntry) {
        await api.renameItem(selectedEntry.path, val);
        notify(`Đã đổi tên thành "${val}"`);
        setSelectedEntry(null);
      }
      setModalMode(null);
      setRefreshNonce((n) => n + 1);
    } catch (e) {
      notify(String(e));
    }
  };

  const handleDeleteSelected = async () => {
    if (!selectedEntry) return;
    try {
      await api.deleteToTrash([selectedEntry.path]);
      notify(`Đã chuyển "${selectedEntry.name}" vào Recycle Bin`);
      setSelectedEntry(null);
      setRefreshNonce((n) => n + 1);
    } catch (e) {
      notify(String(e));
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 p-4 gap-3">
      {/* Tabs + Clean Action Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={goBack}
            disabled={currentTab.historyIdx <= 0}
            className="p-1.5 rounded-lg bg-white/[0.035] hover:bg-white/[0.08] disabled:opacity-30"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={goForward}
            disabled={currentTab.historyIdx >= currentTab.history.length - 1}
            className="p-1.5 rounded-lg bg-white/[0.035] hover:bg-white/[0.08] disabled:opacity-30"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="p-1.5 rounded-lg bg-white/[0.035] hover:bg-white/[0.08]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-1 ml-1 overflow-x-auto">
            {tabs.map((t) => (
              <div
                key={t.id}
                onClick={() => {
                  setActiveTabId(t.id);
                  setActivePane("left");
                }}
                className={`flex items-center gap-2 px-3 py-1 rounded-full text-[12px] cursor-pointer border transition-colors ${
                  t.id === activeTabId
                    ? "bg-white/[0.09] border-white/[0.12] text-white font-medium"
                    : "bg-white/[0.02] border-transparent text-[#9CA3AF] hover:bg-white/[0.055]"
                }`}
              >
                <Folder className="w-3 h-3 text-[#8AB4F8]" />
                <span className="max-w-[130px] truncate">{folderLabel(t.path)}</span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(t.id);
                    }}
                    className="text-white/40 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={addTab}
              title="Mở tab mới"
              className="p-1.5 rounded-full hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setModalMode("newFolder");
              setModalInput("Thư mục mới");
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.085] border border-white/[0.07] text-[12px]"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#E2C285]" /> Tạo mới
          </button>
          <button
            type="button"
            onClick={() => setDualPane((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[12px] transition-colors ${
              dualPane
                ? "bg-[#8AB4F8]/16 border-[#8AB4F8]/35 text-white"
                : "bg-white/[0.04] border-white/[0.07] text-[#D1D5DB] hover:bg-white/[0.085]"
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" /> Dual-Pane
          </button>
          <button
            type="button"
            onClick={() => setShowHidden((v) => !v)}
            className={`p-1.5 rounded-xl border ${
              showHidden
                ? "bg-[#8AB4F8]/16 border-[#8AB4F8]/35 text-[#8AB4F8]"
                : "bg-white/[0.04] border-white/[0.07] text-[#9CA3AF]"
            }`}
          >
            {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setViewMode((v) => (v === "list" ? "grid" : "list"))}
            className="p-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[#D1D5DB]"
          >
            {viewMode === "list" ? (
              <LayoutGrid className="w-3.5 h-3.5" />
            ) : (
              <List className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Panes + Quiet Quick Preview Sheet */}
      <div className="flex-1 flex gap-3 min-h-0 min-w-0">
        <ExplorerPane
          paneId="left"
          active={activePane === "left"}
          path={currentTab.path}
          showHidden={showHidden}
          viewMode={viewMode}
          onActivate={() => setActivePane("left")}
          onNavigate={(p) => navigateTab(activeTabId, p)}
          onSelectEntry={setSelectedEntry}
          selectedPath={selectedEntry?.path ?? null}
          refreshNonce={refreshNonce}
          onNotify={notify}
        />

        {dualPane && (
          <ExplorerPane
            paneId="right"
            active={activePane === "right"}
            path={rightPath}
            showHidden={showHidden}
            viewMode={viewMode}
            onActivate={() => setActivePane("right")}
            onNavigate={setRightPath}
            onSelectEntry={setSelectedEntry}
            selectedPath={selectedEntry?.path ?? null}
            refreshNonce={refreshNonce}
            onNotify={notify}
          />
        )}

        <aside className="w-[292px] shrink-0 rounded-2xl silk-sheet p-4 flex flex-col gap-3.5 overflow-y-auto">
          {selectedEntry ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {categoryIcon(selectedEntry)}
                  <div className="font-semibold text-[13px] truncate text-[#F4F4F6]">
                    {selectedEntry.name}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEntry(null)}
                  className="text-[#6B7280] hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <div className="text-[#6B7280]">Kích thước</div>
                  <div className="font-mono text-[12.5px] text-white mt-0.5 tabular">
                    {selectedEntry.isDir
                      ? folderCalcSize
                        ? formatBytes(folderCalcSize[0])
                        : "Thư mục"
                      : formatBytes(selectedEntry.size)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <div className="text-[#6B7280]">Cập nhật</div>
                  <div className="font-mono text-[11px] text-[#D1D5DB] mt-0.5 tabular">
                    {formatTimestamp(selectedEntry.modifiedTs)}
                  </div>
                </div>
              </div>

              {selectedEntry.isDir && (
                <button
                  type="button"
                  onClick={handleComputeFolderSize}
                  disabled={calcLoading}
                  className="w-full py-2 rounded-xl bg-[#8AB4F8]/12 hover:bg-[#8AB4F8]/20 border border-[#8AB4F8]/30 text-[#DBEAFE] text-[12px] flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E2C285]" />
                  {calcLoading
                    ? "Đang tính bằng Rust jwalk..."
                    : folderCalcSize
                    ? `${formatBytes(folderCalcSize[0])} (${folderCalcSize[1].toLocaleString()} tệp)`
                    : "Tính dung lượng thư mục"}
                </button>
              )}

              {preview?.kind === "image" && preview.imageDataUri && (
                <div className="rounded-xl overflow-hidden border border-white/[0.08] bg-black/35 p-2 flex items-center justify-center">
                  <img
                    src={preview.imageDataUri}
                    alt={preview.name}
                    className="max-h-[210px] object-contain rounded-lg"
                  />
                </div>
              )}

              {preview?.kind === "text" && preview.textContent !== null && (
                <div className="flex-1 min-h-[160px] flex flex-col rounded-xl bg-black/40 border border-white/[0.06] overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-white/[0.06] flex justify-between text-[10.5px] font-mono text-[#6B7280]">
                    <span>Xem nhanh</span>
                    <span>{preview.lineCount ?? 0} dòng</span>
                  </div>
                  <pre className="p-3 text-[11px] font-mono text-[#D1D5DB] overflow-auto flex-1 leading-relaxed whitespace-pre-wrap break-all">
                    {preview.textContent.slice(0, 6000)}
                  </pre>
                </div>
              )}

              {preview?.blake3Hash && (
                <div className="px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.06] font-mono text-[10.5px] text-[#9CA3AF] flex justify-between">
                  <span>BLAKE3</span>
                  <span className="text-[#E2C285]">{preview.blake3Hash}</span>
                </div>
              )}

              <div className="text-[10.5px] font-mono text-[#6B7280] break-all">
                {selectedEntry.path}
              </div>

              <div className="mt-auto grid grid-cols-2 gap-1.5 pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() =>
                    selectedEntry.isDir
                      ? navigateCurrentPane(selectedEntry.path)
                      : api.openItem(selectedEntry.path).catch((e) => notify(String(e)))
                  }
                  className="col-span-2 py-2 rounded-xl bg-[#F4F4F6] hover:bg-white text-[#0B0C10] font-semibold text-[12px] flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Mở ngay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(selectedEntry.path);
                    notify("Đã sao chép đường dẫn");
                  }}
                  className="py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-[11.5px] flex items-center justify-center gap-1"
                >
                  <Copy className="w-3 h-3" /> Path
                </button>
                <button
                  type="button"
                  onClick={() => api.revealInExplorer(selectedEntry.path).catch(() => {})}
                  className="py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-[11.5px] flex items-center justify-center gap-1"
                >
                  <Folder className="w-3 h-3" /> Explorer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalMode("rename");
                    setModalInput(selectedEntry.name);
                  }}
                  className="py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-[11.5px] flex items-center justify-center gap-1"
                >
                  <Pencil className="w-3 h-3" /> Đổi tên
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  className="py-1.5 rounded-xl bg-[#F28B82]/14 hover:bg-[#F28B82]/25 text-[#F28B82] text-[11.5px] flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> Xóa
                </button>
              </div>
            </>
          ) : (
            <div className="my-auto text-center space-y-2.5 px-3">
              <div className="w-11 h-11 mx-auto rounded-2xl bg-white/[0.04] border border-white/[0.07] flex items-center justify-center text-[#8AB4F8]">
                <FileCode2 className="w-5 h-5" />
              </div>
              <div className="text-[13.5px] font-semibold text-[#F4F4F6]">Quick Preview</div>
              <p className="text-[11.5px] text-[#6B7280] leading-relaxed">
                Chọn bất kỳ tệp hoặc thư mục nào để xem nhanh nội dung, ảnh, mã băm BLAKE3 và thao tác tức thì.
              </p>
            </div>
          )}
        </aside>
      </div>

      {modalMode && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center"
          onMouseDown={() => setModalMode(null)}
        >
          <div
            className="w-[380px] rounded-2xl bg-[#12141B] border border-white/[0.12] p-5 shadow-2xl space-y-3.5"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="text-[14px] font-semibold">
              {modalMode === "newFolder" ? "Tạo thư mục mới" : "Đổi tên mục"}
            </div>
            <input
              autoFocus
              value={modalInput}
              onChange={(e) => setModalInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleConfirmModal();
                else if (e.key === "Escape") setModalMode(null);
              }}
              className="w-full h-9 px-3 rounded-xl bg-black/40 border border-[#8AB4F8]/45 text-[13px] text-white outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="px-3.5 py-1.5 rounded-xl bg-white/[0.06] text-[12px]"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmModal}
                className="px-4 py-1.5 rounded-xl bg-[#F4F4F6] text-[#0B0C10] font-semibold text-[12px]"
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl bg-[#12151E]/95 border border-[#8AB4F8]/35 text-[12px] text-[#E5E7EB] shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
