import { listen } from "@tauri-apps/api/event";
import { ArrowRight, Eye, EyeOff, Moon, Power, Shield } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type { LockPublicState } from "../lib/types";

const WEEKDAYS_VI = [
  "CHỦ NHẬT",
  "THỨ HAI",
  "THỨ BA",
  "THỨ TƯ",
  "THỨ NĂM",
  "THỨ SÁU",
  "THỨ BẢY",
];

/**
 * Mẫu 4 — Ambient OLED Standby Curtain (Pixel-faithful to approved login_m4_curtain.png)
 * Verifies the user's real Windows account password directly via Win32 LogonUserW (default)
 * or custom local password/PIN. Never unlocks on empty input.
 */
export function LockCurtainWindow() {
  const [now, setNow] = useState(() => new Date());
  const [lockState, setLockState] = useState<LockPublicState>({
    displayName: "Chủ nhân",
    authMode: "windows",
    hasPin: false,
    pinLength: 0,
    showOnStartup: false,
    idleMinutes: 0,
  });
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [setupStep, setSetupStep] = useState<"create" | "confirm">("create");
  const [firstSecret, setFirstSecret] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [confirmShutdown, setConfirmShutdown] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const focusInput = useCallback(() => {
    setTimeout(() => inputRef.current?.focus(), 20);
  }, []);

  const triggerShake = useCallback((msg: string) => {
    setErrorMsg(msg);
    setShaking(true);
    setTimeout(() => setShaking(false), 380);
  }, []);

  const refreshState = useCallback(() => {
    api.getLockState().then(setLockState).catch(() => {});
  }, []);

  useEffect(() => {
    refreshState();
    focusInput();
    const tId = setInterval(() => setNow(new Date()), 1000);

    let unlisten: (() => void) | undefined;
    listen("lock_curtain-opened", () => {
      setSecret("");
      setShowSecret(false);
      setFirstSecret("");
      setSetupStep("create");
      setVerifying(false);
      setErrorMsg(null);
      setUnlocking(false);
      setConfirmShutdown(false);
      refreshState();
      focusInput();
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      clearInterval(tId);
      unlisten?.();
    };
  }, [focusInput, refreshState]);

  const needsCustomSetup = lockState.authMode === "custom" && !lockState.hasPin;

  const tryUnlock = useCallback(
    async (candidate: string) => {
      if (unlocking || verifying) return;

      if (needsCustomSetup) {
        const clean = candidate.trim();
        if (setupStep === "create") {
          if (clean.length < 4 || clean.length > 32) {
            triggerShake("Nhập mật khẩu 4–32 ký tự");
            focusInput();
            return;
          }
          setFirstSecret(clean);
          setSecret("");
          setSetupStep("confirm");
          setErrorMsg(null);
          focusInput();
          return;
        }
        if (clean !== firstSecret) {
          setSecret("");
          setFirstSecret("");
          setSetupStep("create");
          triggerShake("Mật khẩu xác nhận không khớp");
          focusInput();
          return;
        }
        setVerifying(true);
        try {
          const updated = await api.setLockPin(clean);
          setLockState(updated);
          const ok = await api.unlockCurtain(clean);
          if (ok) {
            setUnlocking(true);
            setSecret("");
            setFirstSecret("");
            setSetupStep("create");
            setErrorMsg(null);
          }
        } catch (err) {
          triggerShake(String(err));
        } finally {
          setVerifying(false);
        }
        return;
      }

      if (candidate.length === 0) {
        triggerShake("Nhập mật khẩu để mở khóa");
        focusInput();
        return;
      }

      setVerifying(true);
      try {
        const ok = await api.unlockCurtain(candidate);
        if (ok) {
          setUnlocking(true);
          setSecret("");
          setErrorMsg(null);
        } else {
          setSecret("");
          triggerShake(
            lockState.authMode === "windows"
              ? "Mật khẩu Windows không đúng"
              : "Mật khẩu không đúng"
          );
          focusInput();
        }
      } catch (err) {
        setSecret("");
        triggerShake(String(err));
        focusInput();
      } finally {
        setVerifying(false);
      }
    },
    [
      firstSecret,
      focusInput,
      lockState.authMode,
      needsCustomSetup,
      setupStep,
      triggerShake,
      unlocking,
      verifying,
    ]
  );

  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const dayNum = now.getDate();
  const monthNum = now.getMonth() + 1;
  const weekday = WEEKDAYS_VI[now.getDay()] ?? "";

  const placeholderText = needsCustomSetup
    ? setupStep === "create"
      ? "Tạo mật khẩu (4–32 ký tự)..."
      : "Nhập lại mật khẩu..."
    : lockState.authMode === "windows"
    ? "Mật khẩu Windows..."
    : "Nhập mật khẩu...";

  const btnLabel = verifying
    ? "Đang kiểm tra"
    : needsCustomSetup
    ? setupStep === "create"
      ? "Tiếp tục"
      : "Lưu & Mở"
    : "Mở khóa";

  return (
    <div
      onMouseDown={(e) => {
        if (e.target !== inputRef.current) focusInput();
      }}
      className={`relative w-screen h-screen overflow-hidden select-none bg-[#05070C] text-[#F4F4F6] transition-opacity duration-200 ${
        unlocking ? "opacity-0" : "opacity-100"
      }`}
    >
      {/* Ambient Deep OLED Background Glows (exact Mẫu 4 palette) */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 62% 54% at 26% 18%, rgba(88, 122, 196, 0.13), transparent 64%), radial-gradient(ellipse 52% 46% at 50% 47%, rgba(226, 194, 133, 0.08), transparent 58%), radial-gradient(ellipse 58% 48% at 78% 78%, rgba(226, 194, 133, 0.06), transparent 62%), linear-gradient(160deg, #05070C 0%, #090C14 52%, #06080E 100%)",
        }}
      />

      {/* Whisper-Thin Silk Waves */}
      <svg
        className="pointer-events-none absolute inset-0 w-full h-full opacity-35"
        viewBox="0 0 1600 900"
        preserveAspectRatio="none"
        fill="none"
      >
        <path
          d="M-120 640 C 340 495, 650 705, 1100 505 C 1340 398, 1495 340, 1720 385"
          stroke="url(#silkLockG1)"
          strokeWidth="1.2"
          opacity="0.7"
        />
        <path
          d="M-80 695 C 380 550, 700 755, 1160 555 C 1400 450, 1540 400, 1740 438"
          stroke="url(#silkLockG2)"
          strokeWidth="0.9"
          opacity="0.45"
        />
        <defs>
          <linearGradient id="silkLockG1" x1="0" y1="0" x2="1600" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#8AB4F8" stopOpacity="0" />
            <stop offset="46%" stopColor="#8AB4F8" stopOpacity="0.48" />
            <stop offset="76%" stopColor="#E2C285" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#E2C285" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="silkLockG2" x1="0" y1="0" x2="1600" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E2C285" stopOpacity="0" />
            <stop offset="52%" stopColor="#F4F4F6" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#8AB4F8" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>

      {/* Center Stage: Halo Ring Clock + Sleek Password Pill */}
      <div className="relative z-10 w-full h-full flex flex-col items-center justify-center gap-8 px-6 -mt-2">
        {/* Halo Ring */}
        <div className="relative w-[336px] h-[336px] flex flex-col items-center justify-center">
          <div
            className="pointer-events-none absolute -inset-10 rounded-full"
            style={{
              background:
                "radial-gradient(circle, rgba(226, 194, 133, 0.11) 28%, rgba(138, 180, 248, 0.06) 54%, transparent 72%)",
            }}
          />
          <div className="pointer-events-none absolute inset-0 rounded-full border border-[#E2C285]/30 animate-silk-breathe" />
          <div className="pointer-events-none absolute inset-[17px] rounded-full border border-dashed border-[#E2C285]/16 animate-silk-orbit" />

          {/* Ultra-Thin Editorial Clock matching Mẫu 4 */}
          <div
            className="text-[76px] leading-none text-[#F4F4F6] tabular tracking-[0.02em] flex items-center"
            style={{
              fontFamily: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
              fontWeight: 200,
            }}
          >
            <span>{hh}</span>
            <span className="mx-1.5 -mt-1.5 opacity-85">:</span>
            <span>{mm}</span>
          </div>

          <div className="mt-3 text-[12px] font-medium tracking-[0.13em] text-[#D8B97F]">
            {dayNum} THÁNG {monthNum} · {weekday}
          </div>

          <div className="mt-3 flex items-center gap-2 text-[13px] text-[#B8C0D0] font-normal">
            <span className="w-1.5 h-1.5 rounded-full bg-[#8AB4F8] shadow-[0_0_8px_#8AB4F8]" />
            <span>{lockState.displayName || "Chủ nhân"}</span>
          </div>
        </div>

        {/* Sleek Password Pill */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            tryUnlock(secret);
          }}
          className={`relative w-[436px] max-w-[92vw] h-[54px] rounded-full pl-5 pr-2 bg-[#0D1018]/[0.88] border border-white/[0.14] border-t-white/[0.24] shadow-[0_24px_64px_rgba(0,0,0,0.75)] backdrop-blur-2xl flex items-center justify-between gap-2 transition-colors ${
            shaking ? "animate-silk-shake border-[#F28B82]/60" : "focus-within:border-[#8AB4F8]/45"
          }`}
        >
          <input
            ref={inputRef}
            type={showSecret ? "text" : "password"}
            autoComplete="current-password"
            autoFocus
            value={secret}
            onChange={(e) => {
              setSecret(e.target.value);
              setErrorMsg(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSecret("");
                setErrorMsg(null);
              }
            }}
            placeholder={placeholderText}
            className="flex-1 min-w-0 bg-transparent text-[14px] tracking-[0.06em] text-[#F4F4F6] placeholder-[#6B7280] placeholder:tracking-normal outline-none select-text"
          />

          {secret.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                setShowSecret((v) => !v);
                focusInput();
              }}
              title={showSecret ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              className="w-8 h-8 rounded-full text-[#8B93A3] hover:text-white flex items-center justify-center shrink-0"
            >
              {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}

          <button
            type="submit"
            disabled={verifying}
            className="h-[38px] px-4 rounded-full bg-gradient-to-r from-[#8AB4F8] via-[#BFD0EC] to-[#E2C285] hover:brightness-110 disabled:opacity-65 text-[#090B10] text-[12.5px] font-bold flex items-center gap-1.5 shrink-0 transition-all"
          >
            {btnLabel} {!verifying && <ArrowRight className="w-3.5 h-3.5" />}
          </button>
        </form>

        {/* Minimal inline error feedback */}
        <div className="h-5 flex items-center justify-center">
          {errorMsg && <span className="text-[12px] text-[#F28B82] font-medium">{errorMsg}</span>}
        </div>
      </div>

      {/* Bottom Right Compact Power & OS Lock Pill */}
      <div className="absolute bottom-6 right-8 z-20 p-1.5 rounded-full bg-[#0D1018]/82 border border-white/[0.11] backdrop-blur-xl flex items-center gap-1">
        <button
          type="button"
          onClick={() => api.systemPower("lock").catch(() => {})}
          title="Khóa hệ thống Windows"
          className="h-8 px-3 rounded-full bg-white/[0.04] hover:bg-[#8AB4F8]/20 border border-white/[0.06] text-[11.5px] text-[#D1D5DB] hover:text-white flex items-center gap-1.5 transition-colors"
        >
          <Shield className="w-3.5 h-3.5 text-[#8AB4F8]" /> Khóa Win
        </button>
        <button
          type="button"
          onClick={() => api.systemPower("sleep").catch(() => {})}
          className="h-8 px-3 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.06] text-[11.5px] text-[#D1D5DB] hover:text-white flex items-center gap-1.5 transition-colors"
        >
          <Moon className="w-3.5 h-3.5 text-[#E2C285]" /> Ngủ
        </button>
        <button
          type="button"
          onClick={() => {
            if (!confirmShutdown) {
              setConfirmShutdown(true);
              setTimeout(() => setConfirmShutdown(false), 3500);
            } else {
              api.systemPower("shutdown").catch(() => {});
            }
          }}
          className="h-8 px-3 rounded-full bg-[#F28B82]/10 hover:bg-[#F28B82]/22 border border-[#F28B82]/25 text-[11.5px] text-[#F28B82] flex items-center gap-1.5 transition-colors"
        >
          <Power className="w-3.5 h-3.5" />
          {confirmShutdown ? "Xác nhận" : "Tắt máy"}
        </button>
      </div>
    </div>
  );
}
