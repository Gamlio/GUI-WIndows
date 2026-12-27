export type ModuleId = "explorer" | "taskmgr" | "disk" | "perf";

export type BackdropMode = "mica" | "mica_alt" | "acrylic" | "solid";

export type HudWindowKind =
  | "island"
  | "pill"
  | "desktop_clock"
  | "spotlight"
  | "tray_overflow"
  | "lock_curtain"
  | "quick_flyout"
  | "calendar_flyout"
  | "perf_bento";

export interface DriveInfo {
  name: string;
  mountPoint: string;
  fileSystem: string;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usedPercent: number;
  isRemovable: boolean;
  kind: string;
}

export interface QuickAccessItem {
  label: string;
  path: string;
  icon: string;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modifiedTs: number;
  extension: string;
  category: string;
  isHidden: boolean;
}

export interface DirListing {
  path: string;
  parent: string | null;
  entries: FileEntry[];
  totalDirs: number;
  totalFiles: number;
  elapsedMs: number;
}

export interface FilePreview {
  path: string;
  name: string;
  size: number;
  modifiedTs: number;
  extension: string;
  kind: "text" | "image" | "binary" | "dir";
  textContent: string | null;
  imageDataUri: string | null;
  truncated: boolean;
  lineCount: number | null;
  blake3Hash: string | null;
}

export interface SearchHit {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  score: number;
}

export interface TelemetryPoint {
  ts: number;
  cpuPercent: number;
  memPercent: number;
  netRxKbs: number;
  netTxKbs: number;
}

export interface PortBinding {
  protocol: string;
  localPort: number;
  state: string;
  pid: number;
  processName: string;
}

export interface ProcessEntry {
  pid: number;
  parentPid: number | null;
  name: string;
  cpuUsage: number;
  memoryBytes: number;
  diskReadBytes: number;
  diskWrittenBytes: number;
  status: string;
  exePath: string;
  ports: number[];
}

export interface SystemSnapshot {
  hostName: string;
  osVersion: string;
  cpuBrand: string;
  cpuGlobal: number;
  cpuCores: number[];
  cpuFreqMhz: number;
  memTotal: number;
  memUsed: number;
  memAvailable: number;
  swapTotal: number;
  swapUsed: number;
  netRxKbs: number;
  netTxKbs: number;
  uptimeSecs: number;
  processCount: number;
  processes: ProcessEntry[];
  ports: PortBinding[];
  history: TelemetryPoint[];
}

export interface MiniTelemetry {
  cpuPercent: number;
  memUsedGb: number;
  memTotalGb: number;
  memPercent: number;
  netRxKbs: number;
  netTxKbs: number;
  activeWindow: string;
}

export interface FolderNode {
  name: string;
  path: string;
  size: number;
  fileCount: number;
  isDir: boolean;
  children: FolderNode[];
}

export interface FileStat {
  name: string;
  path: string;
  size: number;
  extension: string;
}

export interface DiskScanProgress {
  filesScanned: number;
  bytesScanned: number;
  elapsedMs: number;
  currentPath: string;
}

export interface DiskScanResult {
  root: FolderNode;
  largestFiles: FileStat[];
  totalSize: number;
  totalFiles: number;
  totalDirs: number;
  elapsedMs: number;
  cancelled: boolean;
}

export interface DuplicateGroup {
  hash: string;
  fileSize: number;
  wastedBytes: number;
  files: string[];
}

export interface DuplicateReport {
  groups: DuplicateGroup[];
  totalWastedBytes: number;
  scannedFiles: number;
  elapsedMs: number;
}

export interface CleanCategory {
  id: string;
  title: string;
  description: string;
  path: string;
  totalBytes: number;
  fileCount: number;
  samplePaths: string[];
}

export interface InstalledApp {
  name: string;
  path: string;
  category: string;
}

export interface OpenWindowItem {
  hwnd: number;
  title: string;
  processName: string;
  pid: number;
  isFocused: boolean;
  isMinimized: boolean;
}

export interface IslandConfig {
  showPinnedApps: boolean;
  hiddenPinnedNames: string[];
  showPerfButton: boolean;
  showTrayButton: boolean;
  showHideButton: boolean;
  showTelemetryPill: boolean;
  showClockSeconds: boolean;
}

export interface PinnedAppItem {
  name: string;
  lnkPath: string;
  targetPath: string;
  processKey: string;
  iconDataUri: string | null;
}

export interface BackgroundAppItem {
  name: string;
  exeName: string;
  exePath: string;
  ramMb: number;
  processCount: number;
  hwnd: number | null;
  isTrayOnly: boolean;
  iconDataUri: string | null;
}

export interface LockPublicState {
  displayName: string;
  authMode: "windows" | "custom";
  hasPin: boolean;
  pinLength: number;
  showOnStartup: boolean;
  idleMinutes: number;
}

export interface WifiNetworkItem {
  ssid: string;
  signal: number;
  auth: string;
  band: string;
  secured: boolean;
  saved: boolean;
  connected: boolean;
}

export interface WifiOverview {
  interfaceName: string;
  adapterDesc: string;
  connectedSsid: string;
  connectedSignal: number;
  connectedBand: string;
  linkSpeedMbps: string;
  networks: WifiNetworkItem[];
}

export interface AudioDeviceItem {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface AudioOverview {
  volumePercent: number;
  muted: boolean;
  defaultDeviceId: string;
  defaultDeviceName: string;
  devices: AudioDeviceItem[];
  brightness: number | null;
}

export interface ColorGradeParams {
  presetId: string;
  kelvin: number;
  gamma: number;
  contrast: number;
  blackLift: number;
  filmicSCurve: number;
  whiteCeiling: number;
  redGain: number;
  greenGain: number;
  blueGain: number;
}

export interface KeyboardRgbConfig {
  effect: number;
  color1: string;
  color2: string;
  brightness: number;
  speed: number;
  awake: boolean;
  boot: boolean;
  sleep: boolean;
  shutdown: boolean;
}

export interface TabLinkItem {
  title: string;
  url: string;
  enabled: boolean;
}

export interface ThermalPolicy {
  smartEnabled: boolean;
  balancedTempC: number;
  turboTempC: number;
  maxTempC: number;
  hysteresisC: number;
}

export interface TufScenario {
  id: string;
  name: string;
  subtitle: string;
  icon: string;
  hotkeySlot: number;
  asusMode: number;
  powerOverlay: number;
  cpuBoost: number;
  maxCpuPct: number;
  smartTurbine: boolean;
  refreshHz: number;
  brightness: number;
  overdrive: boolean;
  color: ColorGradeParams;
  eqPreset: string;
  kbEffect: number;
  kbColor1: string;
  kbColor2: string;
  syncKbRgb: boolean;
  autoOpenTabs: boolean;
  tabs: TabLinkItem[];
}

export interface TufPerfConfig {
  activeScenarioId: string;
  asusMode: number;
  powerOverlay: number;
  cpuBoost: number;
  maxCpuPct: number;
  batteryLimit: number;
  gpuEco: boolean;
  overdrive: boolean;
  thermalPolicy: ThermalPolicy;
  color: ColorGradeParams;
  keyboard: KeyboardRgbConfig;
  autoSwitchGames: boolean;
  restoreAfterGame: boolean;
  gameProcesses: string[];
  eqPreset: string;
  eqBandsDb: number[];
  scenarios: TufScenario[];
}

export interface TufTelemetry {
  acpiConnected: boolean;
  cpuTempC: number;
  gpuTempC: number;
  gpuPowerW: number;
  gpuClockMhz: number;
  gpuVramUsedMb: number;
  gpuVramTotalMb: number;
  cpuFanRpm: number;
  gpuFanRpm: number;
  batteryPercent: number;
  isCharging: boolean;
  refreshHz: number;
  supportedHz: number[];
  brightness: number;
  activeAsusMode: number;
  activeScenarioId: string;
  kbLiveHex: string;
  autoSwitchedGame: string | null;
}

export interface AppAudioSessionItem {
  pid: number;
  name: string;
  volumePercent: number;
  muted: boolean;
}

export interface AudioStudioSnapshot {
  masterVolume: number;
  masterMuted: boolean;
  balance: number;
  peakLeft: number;
  peakRight: number;
  micVolume: number;
  micMuted: boolean;
  defaultMicId: string;
  mics: AudioDeviceItem[];
  outputs: AudioDeviceItem[];
  sessions: AppAudioSessionItem[];
  eqApoInstalled: boolean;
}

export interface HudStatus {
  islandOpen: boolean;
  pillOpen: boolean;
  clockOpen: boolean;
  spotlightOpen: boolean;
  backdropMode: BackdropMode;
  autostartEnabled: boolean;
}
