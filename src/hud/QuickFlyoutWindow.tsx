import { listen } from "@tauri-apps/api/event";
import {
  Bluetooth,
  Check,
  ExternalLink,
  Headphones,
  Loader2,
  Lock,
  RefreshCw,
  Sliders,
  Speaker,
  Sun,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type { AudioOverview, WifiNetworkItem, WifiOverview } from "../lib/types";

function SignalBars({ percent, connected }: { percent: number; connected?: boolean }) {
  const level = percent >= 75 ? 4 : percent >= 50 ? 3 : percent >= 25 ? 2 : 1;
  const activeColor = connected
    ? "bg-[#8AB4F8]"
    : percent >= 60
    ? "bg-[#E5E7EB]"
    : "bg-[#E2C285]";
  return (
    <div className="flex items-end gap-[2px] h-3.5 w-4 shrink-0" title={`Tín hiệu ${percent}%`}>
      {[1, 2, 3, 4].map((bar) => (
        <span
          key={bar}
          style={{ height: `${bar * 25}%` }}
          className={`w-[3px] rounded-full transition-colors ${
            bar <= level ? activeColor : "bg-white/[0.14]"
          }`}
        />
      ))}
    </div>
  );
}

/**
 * Obsidian Silk Quick Settings Flyout — floats right above Island Taskbar tray!
 * Tab 1: Wi-Fi & Network switcher (scan, connect/disconnect, inline WPA2/WPA3 password)
 * Tab 2: Native Core Audio Volume slider, Mute toggle, Audio Output Device switcher & Brightness slider
 */
export function QuickFlyoutWindow() {
  const [tab, setTab] = useState<"wifi" | "audio">("wifi");
  const [wifi, setWifi] = useState<WifiOverview | null>(null);
  const [wifiLoading, setWifiLoading] = useState(false);
  const [connectingSsid, setConnectingSsid] = useState<string | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<string | null>(null);
  const [passwordDraft, setPasswordDraft] = useState("");
  const [wifiNote, setWifiNote] = useState<string | null>(null);

  const [audio, setAudio] = useState<AudioOverview | null>(null);
  const [volDraft, setVolDraft] = useState<number>(50);
  const [brightDraft, setBrightDraft] = useState<number | null>(null);
  const [switchingDev, setSwitchingDev] = useState<string | null>(null);
  const [audioNote, setAudioNote] = useState<string | null>(null);

  const volTimerRef = useRef<number | null>(null);
  const brightTimerRef = useRef<number | null>(null);

  const loadWifi = useCallback((rescan = false) => {
    setWifiLoading(true);
    api
      .getWifiOverview(rescan)
      .then((data) => {
        setWifi(data);
        if (rescan) {
          // Windows WlanScan completes asynchronously in ~1.2s; pull fresh list once more
          setTimeout(() => {
            api.getWifiOverview(false).then(setWifi).catch(() => {});
          }, 1300);
        }
      })
      .catch(() => {})
      .finally(() => setWifiLoading(false));
  }, []);

  const loadAudio = useCallback(() => {
    api
      .getAudioOverview(true)
      .then((data) => {
        setAudio(data);
        setVolDraft(data.volumePercent);
        if (data.brightness !== null) {
          setBrightDraft(data.brightness);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadWifi(false);
    loadAudio();

    let unlisten: (() => void) | undefined;
    listen<string>("quick_flyout-opened", (e) => {
      const nextTab = e.payload === "audio" ? "audio" : "wifi";
      setTab(nextTab);
      setWifiNote(null);
      setAudioNote(null);
      setPasswordTarget(null);
      setPasswordDraft("");
      if (nextTab === "wifi") {
        loadWifi(true);
        loadAudio();
      } else {
        loadAudio();
      }
    }).then((fn) => {
      unlisten = fn;
    });

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        api.hideQuickFlyout().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unlisten?.();
      window.removeEventListener("keydown", onKey);
    };
  }, [loadAudio, loadWifi]);

  const handleSelectWifi = async (net: WifiNetworkItem) => {
    if (net.connected) {
      setConnectingSsid(net.ssid);
      setWifiNote(null);
      await api.disconnectWifi().catch(() => {});
      setTimeout(() => {
        setConnectingSsid(null);
        loadWifi(false);
      }, 900);
      return;
    }

    if (net.saved || !net.secured) {
      setConnectingSsid(net.ssid);
      setPasswordTarget(null);
      setWifiNote(null);
      try {
        const msg = await api.connectWifi(net.ssid, undefined, !net.secured);
        setWifiNote(msg);
      } catch (err) {
        setWifiNote(String(err));
      } finally {
        setTimeout(() => {
          setConnectingSsid(null);
          loadWifi(false);
        }, 1600);
      }
    } else {
      // Unsaved secured network -> expand inline password field right in the list!
      setPasswordTarget((cur) => (cur === net.ssid ? null : net.ssid));
      setPasswordDraft("");
      setWifiNote(null);
    }
  };

  const handleConnectWithPassword = async (ssid: string) => {
    if (passwordDraft.length < 8) {
      setWifiNote("Mật khẩu Wi-Fi WPA2/WPA3 cần ít nhất 8 ký tự");
      return;
    }
    setConnectingSsid(ssid);
    setWifiNote(null);
    try {
      const msg = await api.connectWifi(ssid, passwordDraft, false);
      setWifiNote(msg);
      setPasswordTarget(null);
      setPasswordDraft("");
    } catch (err) {
      setWifiNote(String(err));
    } finally {
      setTimeout(() => {
        setConnectingSsid(null);
        loadWifi(false);
      }, 2200);
    }
  };

  const handleVolumeSlider = (nextVal: number) => {
    setVolDraft(nextVal);
    setAudio((prev) =>
      prev ? { ...prev, volumePercent: nextVal, muted: nextVal === 0 ? true : false } : prev
    );
    if (volTimerRef.current) window.clearTimeout(volTimerRef.current);
    volTimerRef.current = window.setTimeout(() => {
      api.setMasterVolume(nextVal).catch(() => {});
    }, 24);
  };

  const handleToggleMute = async () => {
    const nextMute = !(audio?.muted ?? false);
    setAudio((prev) => (prev ? { ...prev, muted: nextMute } : prev));
    await api.setMasterMute(nextMute).catch(() => {});
  };

  const handleSwitchDevice = async (devId: string) => {
    setSwitchingDev(devId);
    setAudioNote(null);
    try {
      await api.setDefaultAudioDevice(devId);
      setTimeout(() => {
        loadAudio();
        setSwitchingDev(null);
      }, 220);
    } catch (err) {
      setAudioNote(String(err));
      setSwitchingDev(null);
    }
  };

  const handleBrightnessSlider = (nextVal: number) => {
    setBrightDraft(nextVal);
    if (brightTimerRef.current) window.clearTimeout(brightTimerRef.current);
    brightTimerRef.current = window.setTimeout(() => {
      api.setBrightness(nextVal).catch(() => {});
    }, 95);
  };

  const VolIcon = audio?.muted || volDraft === 0 ? VolumeX : volDraft < 45 ? Volume1 : Volume2;

  return (
    <div className="w-full h-full rounded-[20px] bg-[#0F1118]/[0.96] border border-white/[0.14] border-t-white/[0.26] flex flex-col overflow-hidden select-none">
      {/* Header Segmented Switcher */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-white/[0.07] flex items-center justify-between gap-2">
        <div className="flex-1 grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              setTab("wifi");
              loadWifi(false);
            }}
            className={`h-8 rounded-lg text-[12px] font-medium flex items-center justify-center gap-1.5 transition-all ${
              tab === "wifi"
                ? "bg-[#8AB4F8]/20 border border-[#8AB4F8]/38 text-white shadow-sm"
                : "text-[#9CA3AF] hover:text-white"
            }`}
          >
            <Wifi className="w-3.5 h-3.5 text-[#8AB4F8]" />
            <span>Mạng Wi-Fi</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("audio");
              loadAudio();
            }}
            className={`h-8 rounded-lg text-[12px] font-medium flex items-center justify-center gap-1.5 transition-all ${
              tab === "audio"
                ? "bg-[#E2C285]/20 border border-[#E2C285]/40 text-white shadow-sm"
                : "text-[#9CA3AF] hover:text-white"
            }`}
          >
            <VolIcon className="w-3.5 h-3.5 text-[#E2C285]" />
            <span>Âm thanh</span>
            {audio && (
              <span className="font-mono text-[10.5px] text-[#E2C285] tabular">
                {audio.muted ? "Tắt" : `${volDraft}%`}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => api.hideQuickFlyout().catch(() => {})}
          title="Đóng (ESC)"
          className="w-8 h-8 rounded-lg text-[#8B93A3] hover:text-white hover:bg-white/[0.08] flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* ================= TAB 1: WI-FI & NETWORK ================= */}
      {tab === "wifi" ? (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Active Connection Banner */}
          <div className="px-3.5 pt-3 pb-2">
            <div className="p-3 rounded-2xl bg-gradient-to-r from-[#8AB4F8]/[0.13] to-[#161923]/80 border border-[#8AB4F8]/28 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#8AB4F8]/18 border border-[#8AB4F8]/35 text-[#8AB4F8] flex items-center justify-center shrink-0">
                  {wifi?.connectedSsid ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4 text-[#9CA3AF]" />}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-white truncate">
                    {wifi?.connectedSsid || "Chưa kết nối Wi-Fi"}
                  </div>
                  <div className="text-[11px] text-[#9CA3AF] truncate font-mono tabular">
                    {wifi?.connectedSsid
                      ? `${wifi.connectedSignal}% · ${wifi.connectedBand || "Wi-Fi"}${
                          wifi.linkSpeedMbps ? ` · ${wifi.linkSpeedMbps} Mbps` : ""
                        }`
                      : wifi?.adapterDesc || "Chọn một mạng bên dưới để kết nối"}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => loadWifi(true)}
                disabled={wifiLoading}
                title="Quét lại danh sách Wi-Fi"
                className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.09] text-[#D1D5DB] flex items-center justify-center shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${wifiLoading ? "animate-spin text-[#8AB4F8]" : ""}`} />
              </button>
            </div>
          </div>

          {wifiNote && (
            <div className="mx-3.5 mb-2 px-3 py-1.5 rounded-xl bg-[#E2C285]/12 border border-[#E2C285]/30 text-[11.5px] text-[#FDE68A]">
              {wifiNote}
            </div>
          )}

          {/* Available Networks List */}
          <div className="px-4 pb-1.5 flex items-center justify-between text-[11px] text-[#6B7280]">
            <span>Mạng Wi-Fi khả dụng ({wifi?.networks.length ?? 0})</span>
            <span className="font-mono text-[10.5px]">{wifi?.interfaceName || "Wi-Fi"}</span>
          </div>

          <div className="flex-1 overflow-y-auto px-3 pb-2 space-y-1">
            {!wifi ? (
              <div className="py-10 flex items-center justify-center gap-2 text-[12px] text-[#8B93A3]">
                <Loader2 className="w-4 h-4 animate-spin text-[#8AB4F8]" /> Đang quét mạng Wi-Fi...
              </div>
            ) : wifi.networks.length === 0 ? (
              <div className="py-10 text-center text-[12px] text-[#8B93A3]">
                Không thấy mạng Wi-Fi nào gần đây. Bấm làm mới để quét lại.
              </div>
            ) : (
              wifi.networks.map((net) => {
                const isBusy = connectingSsid === net.ssid;
                const askingPwd = passwordTarget === net.ssid;
                return (
                  <div
                    key={net.ssid}
                    className={`rounded-xl border transition-colors ${
                      net.connected
                        ? "bg-[#8AB4F8]/[0.12] border-[#8AB4F8]/32"
                        : askingPwd
                        ? "bg-white/[0.06] border-[#E2C285]/35"
                        : "bg-white/[0.025] hover:bg-white/[0.065] border-white/[0.05]"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSelectWifi(net)}
                      className="w-full px-3 py-2.5 flex items-center justify-between gap-2.5 text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SignalBars percent={net.signal} connected={net.connected} />
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-[#F4F4F6] truncate flex items-center gap-1.5">
                            <span className="truncate">{net.ssid}</span>
                            {net.secured && <Lock className="w-3 h-3 text-[#8B93A3] shrink-0" />}
                          </div>
                          <div className="text-[10.5px] text-[#8B93A3] flex items-center gap-1.5">
                            <span>
                              {net.connected
                                ? "Đã kết nối · Bấm để ngắt"
                                : net.saved
                                ? "Đã lưu · Bấm để kết nối"
                                : net.secured
                                ? "Cần mật khẩu"
                                : "Mạng mở"}
                            </span>
                            {net.band && <span className="font-mono text-[#6B7280]">· {net.band}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center gap-1.5">
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8AB4F8]" />
                        ) : net.connected ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#8AB4F8]/22 text-[#BFDBFE] text-[10.5px] font-semibold">
                            Đang dùng
                          </span>
                        ) : (
                          <span className="font-mono text-[10.5px] text-[#8B93A3] tabular">
                            {net.signal}%
                          </span>
                        )}
                      </div>
                    </button>

                    {askingPwd && (
                      <div className="px-3 pb-2.5 pt-0.5 flex items-center gap-1.5">
                        <input
                          type="password"
                          autoFocus
                          value={passwordDraft}
                          onChange={(e) => setPasswordDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleConnectWithPassword(net.ssid);
                            if (e.key === "Escape") setPasswordTarget(null);
                          }}
                          placeholder="Nhập mật khẩu Wi-Fi..."
                          className="flex-1 h-8 px-2.5 rounded-lg bg-black/45 border border-white/[0.12] text-[12px] text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleConnectWithPassword(net.ssid)}
                          className="h-8 px-3 rounded-lg bg-[#8AB4F8] text-[#090B10] text-[11.5px] font-bold shrink-0"
                        >
                          Kết nối
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Quick Network Shortcuts */}
          <div className="px-3.5 py-2.5 border-t border-white/[0.07] bg-black/25 flex items-center justify-between text-[11.5px]">
            <button
              type="button"
              onClick={() => {
                api.hideQuickFlyout().catch(() => {});
                api.systemPower("bluetooth").catch(() => {});
              }}
              className="text-[#9CA3AF] hover:text-white flex items-center gap-1.5"
            >
              <Bluetooth className="w-3.5 h-3.5 text-[#8AB4F8]" /> Bluetooth
            </button>
            <button
              type="button"
              onClick={() => {
                api.hideQuickFlyout().catch(() => {});
                api.systemPower("wifi").catch(() => {});
              }}
              className="text-[#8AB4F8] hover:underline flex items-center gap-1"
            >
              Cài đặt Mạng <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
      ) : (
        /* ================= TAB 2: AUDIO, OUTPUT SWITCHER & BRIGHTNESS ================= */
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3.5">
            {/* Master Volume Card */}
            <div className="p-3.5 rounded-2xl bg-white/[0.035] border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-white">Âm lượng hệ thống</div>
                  <div className="text-[11px] text-[#8B93A3] truncate">
                    {audio?.defaultDeviceName || "Đang tải thiết bị phát..."}
                  </div>
                </div>
                <span className="font-mono text-[15px] font-bold text-[#E2C285] tabular shrink-0 ml-2">
                  {audio?.muted ? "0%" : `${volDraft}%`}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  title={audio?.muted ? "Bật lại tiếng" : "Tắt tiếng nhanh"}
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                    audio?.muted
                      ? "bg-[#F28B82]/16 border-[#F28B82]/35 text-[#F28B82]"
                      : "bg-[#8AB4F8]/16 border-[#8AB4F8]/32 text-[#8AB4F8] hover:bg-[#8AB4F8]/26"
                  }`}
                >
                  <VolIcon className="w-4 h-4" />
                </button>

                <input
                  type="range"
                  min={0}
                  max={100}
                  value={audio?.muted ? 0 : volDraft}
                  onChange={(e) => handleVolumeSlider(Number(e.target.value))}
                  className="flex-1 h-2 rounded-full accent-[#8AB4F8] cursor-pointer"
                />
              </div>

              {/* Quick Volume Presets */}
              <div className="grid grid-cols-5 gap-1.5">
                {[0, 25, 50, 75, 100].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => (v === 0 ? handleToggleMute() : handleVolumeSlider(v))}
                    className={`h-6 rounded-lg font-mono text-[10.5px] border transition-colors ${
                      (v === 0 && audio?.muted) || (!audio?.muted && Math.abs(volDraft - v) <= 2)
                        ? "bg-[#8AB4F8]/20 border-[#8AB4F8]/40 text-white font-semibold"
                        : "bg-white/[0.03] border-white/[0.06] text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]"
                    }`}
                  >
                    {v === 0 ? "Tắt" : `${v}%`}
                  </button>
                ))}
              </div>
            </div>

            {/* Hardware Screen Brightness (shown when WMI backlight is present) */}
            {brightDraft !== null && (
              <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-[#E2C285]/14 border border-[#E2C285]/30 text-[#E2C285] flex items-center justify-center shrink-0">
                  <Sun className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between text-[11.5px] mb-1">
                    <span className="text-[#D1D5DB] font-medium">Độ sáng màn hình</span>
                    <span className="font-mono text-[#E2C285] tabular">{brightDraft}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    value={brightDraft}
                    onChange={(e) => handleBrightnessSlider(Number(e.target.value))}
                    className="w-full h-1.5 rounded-full accent-[#E2C285] cursor-pointer"
                  />
                </div>
              </div>
            )}

            {/* Output Device Switcher */}
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-medium text-[#8B93A3]">
                Chọn thiết bị phát ({audio?.devices.length ?? 0})
              </div>

              {audioNote && (
                <div className="px-3 py-1.5 rounded-xl bg-[#F28B82]/14 border border-[#F28B82]/30 text-[11.5px] text-[#F28B82]">
                  {audioNote}
                </div>
              )}

              <div className="space-y-1">
                {(audio?.devices ?? []).map((dev) => {
                  const isHead =
                    dev.name.toLowerCase().includes("head") ||
                    dev.name.toLowerCase().includes("usb") ||
                    dev.name.toLowerCase().includes("bluetooth") ||
                    dev.name.toLowerCase().includes("buds") ||
                    dev.name.toLowerCase().includes("airpod");
                  const Icon = isHead ? Headphones : Speaker;
                  const busy = switchingDev === dev.id;
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleSwitchDevice(dev.id)}
                      className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2.5 text-left transition-colors ${
                        dev.isDefault
                          ? "bg-[#E2C285]/14 border-[#E2C285]/38 text-white"
                          : "bg-white/[0.025] hover:bg-white/[0.065] border-white/[0.06] text-[#D1D5DB]"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            dev.isDefault ? "text-[#E2C285]" : "text-[#8B93A3]"
                          }`}
                        />
                        <span className="text-[12px] font-medium truncate">{dev.name}</span>
                      </div>
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E2C285] shrink-0" />
                      ) : dev.isDefault ? (
                        <Check className="w-4 h-4 text-[#E2C285] shrink-0" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Footer Quick Audio Shortcuts */}
          <div className="px-3.5 py-2.5 border-t border-white/[0.07] bg-black/25 flex items-center justify-between text-[11.5px]">
            <button
              type="button"
              onClick={() => {
                api.hideQuickFlyout().catch(() => {});
                api.launchTarget("ms-settings:apps-volume").catch(() => {});
              }}
              className="text-[#9CA3AF] hover:text-white flex items-center gap-1.5"
            >
              <Sliders className="w-3.5 h-3.5 text-[#E2C285]" /> Bộ trộn ứng dụng
            </button>
            <button
              type="button"
              onClick={() => {
                api.hideQuickFlyout().catch(() => {});
                api.systemPower("sound").catch(() => {});
              }}
              className="text-[#8AB4F8] hover:underline flex items-center gap-1"
            >
              Cài đặt Âm thanh <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
