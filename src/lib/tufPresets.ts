import type { ColorGradeParams } from "./types";

export interface DisplayColorPresetItem {
  id: string;
  name: string;
  desc: string;
  params: ColorGradeParams;
}

export const DISPLAY_COLOR_PRESETS: DisplayColorPresetItem[] = [
  {
    id: "cinema",
    name: "Xem phim Cinema",
    desc: "D65 ấm nhẹ · S-Curve 45% sâu vùng tối",
    params: {
      presetId: "cinema",
      kelvin: 6400,
      gamma: 0.96,
      contrast: 1.08,
      blackLift: 0,
      filmicSCurve: 0.45,
      whiteCeiling: 0.98,
      redGain: 1.01,
      greenGain: 1.0,
      blueGain: 0.98,
    },
  },
  {
    id: "anime",
    name: "Anime & HDR",
    desc: "Màu tươi nổi khối · Highlight sáng trong",
    params: {
      presetId: "anime",
      kelvin: 6700,
      gamma: 1.04,
      contrast: 1.12,
      blackLift: 0.01,
      filmicSCurve: 0.28,
      whiteCeiling: 1.0,
      redGain: 1.03,
      greenGain: 1.0,
      blueGain: 1.04,
    },
  },
  {
    id: "fps",
    name: "Game FPS Shadow",
    desc: "Nâng sáng vùng tối +14% thấy rõ góc tối",
    params: {
      presetId: "fps",
      kelvin: 6600,
      gamma: 1.16,
      contrast: 1.04,
      blackLift: 0.14,
      filmicSCurve: 0,
      whiteCeiling: 1.0,
      redGain: 1.02,
      greenGain: 1.02,
      blueGain: 1.0,
    },
  },
  {
    id: "rpg",
    name: "Game RPG",
    desc: "Tương phản sâu · Phong cảnh sắc nét",
    params: {
      presetId: "rpg",
      kelvin: 6500,
      gamma: 1.05,
      contrast: 1.1,
      blackLift: 0.02,
      filmicSCurve: 0.35,
      whiteCeiling: 1.0,
      redGain: 1.02,
      greenGain: 1.01,
      blueGain: 1.01,
    },
  },
  {
    id: "srgb",
    name: "Chuẩn sRGB 6500K",
    desc: "Trung tính tuyệt đối cho thiết kế & ảnh",
    params: {
      presetId: "srgb",
      kelvin: 6500,
      gamma: 1.0,
      contrast: 1.0,
      blackLift: 0,
      filmicSCurve: 0,
      whiteCeiling: 1.0,
      redGain: 1.0,
      greenGain: 1.0,
      blueGain: 1.0,
    },
  },
  {
    id: "coding",
    name: "Code dịu mắt",
    desc: "5900K · Chữ sắc nét giảm chói IDE",
    params: {
      presetId: "coding",
      kelvin: 5900,
      gamma: 0.99,
      contrast: 1.0,
      blackLift: 0,
      filmicSCurve: 0,
      whiteCeiling: 0.96,
      redGain: 1.0,
      greenGain: 1.0,
      blueGain: 0.98,
    },
  },
  {
    id: "research",
    name: "Nghiên cứu / PDF",
    desc: "4800K tông giấy ấm dịu mắt",
    params: {
      presetId: "research",
      kelvin: 4800,
      gamma: 0.98,
      contrast: 0.96,
      blackLift: 0,
      filmicSCurve: 0,
      whiteCeiling: 0.93,
      redGain: 1.0,
      greenGain: 0.99,
      blueGain: 0.96,
    },
  },
  {
    id: "manga",
    name: "Manga ban ngày",
    desc: "5300K giữ nét mực đen trắng sắc rõ",
    params: {
      presetId: "manga",
      kelvin: 5300,
      gamma: 0.98,
      contrast: 1.04,
      blackLift: 0,
      filmicSCurve: 0.1,
      whiteCeiling: 0.95,
      redGain: 1.0,
      greenGain: 1.0,
      blueGain: 0.98,
    },
  },
  {
    id: "night_book",
    name: "Truyện đêm 3400K",
    desc: "Cắt mạnh ánh sáng xanh phòng tối",
    params: {
      presetId: "night_book",
      kelvin: 3400,
      gamma: 0.95,
      contrast: 0.95,
      blackLift: 0,
      filmicSCurve: 0,
      whiteCeiling: 0.88,
      redGain: 1.0,
      greenGain: 0.97,
      blueGain: 0.92,
    },
  },
  {
    id: "matte",
    name: "Chống chói Matte",
    desc: "Hạ trần trắng 82% chống lóa nền trắng",
    params: {
      presetId: "matte",
      kelvin: 4300,
      gamma: 0.94,
      contrast: 0.92,
      blackLift: 0,
      filmicSCurve: 0,
      whiteCeiling: 0.82,
      redGain: 1.0,
      greenGain: 0.98,
      blueGain: 0.94,
    },
  },
];

export const KB_EFFECTS: { id: number; name: string; kind: "hw" | "dyn" }[] = [
  { id: 0, name: "Màu tĩnh", kind: "hw" },
  { id: 1, name: "Nhịp thở", kind: "hw" },
  { id: 2, name: "Vòng màu", kind: "hw" },
  { id: 10, name: "Chớp nháy", kind: "hw" },
  { id: 100, name: "Cầu vồng mượt", kind: "dyn" },
  { id: 101, name: "Pha 2 màu êm", kind: "dyn" },
  { id: 102, name: "Nhịp thở 2 màu", kind: "dyn" },
  { id: 103, name: "Nháy Gaming", kind: "dyn" },
  { id: 104, name: "Bản đồ nhiệt", kind: "dyn" },
  { id: 105, name: "Báo trạng thái Pin", kind: "dyn" },
  { id: 106, name: "Ánh nến đọc truyện", kind: "dyn" },
  { id: 107, name: "Nhảy theo Âm thanh", kind: "dyn" },
];

export const KB_SWATCHES = [
  "#8AB4F8",
  "#E2C285",
  "#F28B82",
  "#86EFAC",
  "#C084FC",
  "#38BDF8",
  "#FB923C",
  "#F472B6",
  "#FACC15",
  "#2DD4BF",
  "#EF4444",
  "#FFFFFF",
];

export const EQ_FREQS = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];

export const EQ_PRESETS: { id: string; name: string; bands: number[] }[] = [
  { id: "flat", name: "Cân bằng", bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: "cinema", name: "Xem phim", bands: [4, 3.5, 2, 0.5, -0.5, 0, 1.5, 2.5, 3, 2] },
  { id: "fps", name: "FPS Bước chân", bands: [-2, -1.5, 0, 1.5, 2.5, 3.5, 4.5, 4, 2.5, 1] },
  { id: "music", name: "Nghe nhạc", bands: [3.5, 2.5, 1, 0, -0.5, 0.5, 2, 3, 3.5, 2.5] },
  { id: "voice", name: "Giọng nói", bands: [-2, -1, 0, 2, 3.5, 3.5, 2, 0.5, -1, -1.5] },
  { id: "night", name: "Đêm êm tai", bands: [-3, -2, -0.5, 0.5, 1, 0.5, -1, -2, -3, -3.5] },
  { id: "bass", name: "Tăng Bass", bands: [6, 5, 3.5, 1.5, 0, 0, 0.5, 1, 1.5, 1] },
];

export const ASUS_MODES = [
  { id: 2, name: "Im lặng", short: "Silent" },
  { id: 0, name: "Cân bằng", short: "Balanced" },
  { id: 1, name: "Turbo", short: "Turbo" },
  { id: 3, name: "Max Boost", short: "Max" },
];

export const CPU_BOOST_MODES = [
  { id: 0, name: "Tắt Boost (Mát nhất)" },
  { id: 3, name: "Tiết kiệm thông minh" },
  { id: 4, name: "Cân bằng hiệu năng" },
  { id: 2, name: "Tối đa (Aggressive)" },
];
