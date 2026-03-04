import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Toaster } from "@/components/ui/sonner";
import {
  AlertCircle,
  CheckCircle,
  ChevronRight,
  Clipboard,
  Clock,
  Copy,
  Download,
  File,
  FileVideo,
  Globe,
  Loader2,
  Play,
  RotateCcw,
  Trash2,
  Zap,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

// ─── Types ───────────────────────────────────────────────────────────────────

interface ConversionResult {
  fileName: string;
  fileSize: number;
  dlink: string;
  thumbnail?: string;
  isVideo: boolean;
}

interface HistoryItem {
  id: string;
  inputUrl: string;
  fileName: string;
  fileSize: number;
  isVideo: boolean;
  timestamp: number;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const SUPPORTED_DOMAINS = [
  "mirrobox.com",
  "www.mirrobox.com",
  "nephobox.com",
  "www.nephobox.com",
  "freeterabox.com",
  "www.freeterabox.com",
  "1024tera.com",
  "www.1024tera.com",
  "1024terabox.com",
  "www.1024terabox.com",
  "4funbox.co",
  "www.4funbox.com",
  "terabox.app",
  "www.terabox.app",
  "terabox.com",
  "www.terabox.com",
  "terabox.fun",
  "www.terabox.fun",
  "momerybox.com",
  "www.momerybox.com",
  "teraboxapp.com",
  "www.teraboxapp.com",
  "tibibox.com",
  "www.tibibox.com",
];

const VIDEO_EXTENSIONS = [
  "mp4",
  "mkv",
  "avi",
  "mov",
  "webm",
  "flv",
  "m4v",
  "wmv",
  "ts",
  "3gp",
];

const HISTORY_KEY = "terabox_history";
const MAX_HISTORY = 10;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${Number.parseFloat((bytes / k ** i).toFixed(2))} ${sizes[i]}`;
}

function isVideoFile(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_EXTENSIONS.includes(ext);
}

function validateUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const hostname = u.hostname.replace(/^www\./, "");
    return SUPPORTED_DOMAINS.some((d) => d.replace(/^www\./, "") === hostname);
  } catch {
    return false;
  }
}

function getRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// ─── Resolver using teradl-api.dapuntaratya.com (two-step) ───────────────────

// Step 1 response: list of files in the share
interface TeradlFile {
  fs_id: number;
  file_name: string;
  size: number;
  is_dir: number;
  image?: string;
}

interface TeradlListResponse {
  status: string;
  uk: number;
  shareid: number;
  timestamp: number;
  sign: string;
  list: TeradlFile[];
}

// Step 2 response: direct download link for a single file
interface TeradlLinkResponse {
  status: string;
  download_link?: {
    url_1?: string;
    url_2?: string;
    url_3?: string;
  };
}

const TERADL_BASE = "https://teradl-api.dapuntaratya.com";

// Normalise any TeraBox mirror URL to 1024terabox.com
function normaliseTeraboxUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hostname = "1024terabox.com";
    return u.toString();
  } catch {
    return url;
  }
}

// CORS proxies for POST requests
const CORS_PROXIES = [
  (target: string) => `https://corsproxy.io/?url=${encodeURIComponent(target)}`,
  (target: string) => `https://thingproxy.freeboard.io/fetch/${target}`,
];

async function postJson<T>(
  endpoint: string,
  body: Record<string, unknown>,
): Promise<T | null> {
  // Try direct first, then each proxy
  const urls = [endpoint, ...CORS_PROXIES.map((p) => p(endpoint))];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        // allorigins-style wrapper
        if (typeof parsed.contents === "string") {
          return JSON.parse(parsed.contents) as T;
        }
        return parsed as unknown as T;
      } catch {
        // JSON parse failed, try next URL
      }
    } catch {
      // fetch failed, try next URL
    }
  }
  return null;
}

async function convertTeraboxLink(inputUrl: string): Promise<ConversionResult> {
  if (!validateUrl(inputUrl)) {
    throw new Error(
      "URL not recognised. Please paste a valid TeraBox share link.",
    );
  }

  const normalisedUrl = normaliseTeraboxUrl(inputUrl);

  // ── Step 1: get file list ──────────────────────────────────────────────────
  const listData = await postJson<TeradlListResponse>(
    `${TERADL_BASE}/generate_file`,
    { url: normalisedUrl },
  );

  if (!listData || listData.status !== "success" || !listData.list?.length) {
    throw new Error(
      "Could not retrieve file list. The link may be invalid or the API is temporarily unavailable.",
    );
  }

  // Pick the first non-directory file
  const fileEntry =
    listData.list.find((f) => f.is_dir === 0) ?? listData.list[0];

  // ── Step 2: get download link ──────────────────────────────────────────────
  const linkData = await postJson<TeradlLinkResponse>(
    `${TERADL_BASE}/generate_link`,
    {
      uk: listData.uk,
      shareid: listData.shareid,
      timestamp: listData.timestamp,
      sign: listData.sign,
      fs_id: fileEntry.fs_id,
    },
  );

  if (!linkData || linkData.status !== "success" || !linkData.download_link) {
    throw new Error(
      "Could not generate download link. Please try again in a moment.",
    );
  }

  const dlink =
    linkData.download_link.url_1 ||
    linkData.download_link.url_2 ||
    linkData.download_link.url_3;

  if (!dlink) {
    throw new Error("Download link was empty. Please try again.");
  }

  return {
    fileName: fileEntry.file_name || "download",
    fileSize: fileEntry.size ?? 0,
    dlink,
    thumbnail: fileEntry.image,
    isVideo: isVideoFile(fileEntry.file_name || ""),
  };
}

// ─── History helpers ──────────────────────────────────────────────────────────

function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as HistoryItem[]) : [];
  } catch {
    return [];
  }
}

function saveHistory(items: HistoryItem[]): void {
  localStorage.setItem(
    HISTORY_KEY,
    JSON.stringify(items.slice(0, MAX_HISTORY)),
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function ParticleOrb({ className }: { className?: string }) {
  return (
    <div
      className={`absolute rounded-full pointer-events-none blur-3xl ${className}`}
      style={{ mixBlendMode: "screen" }}
    />
  );
}

interface ResultCardProps {
  result: ConversionResult;
  onReset: () => void;
}

function ResultCard({ result, onReset }: ResultCardProps) {
  const [copied, setCopied] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(result.dlink);
    setCopied(true);
    toast.success("Download link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <motion.div
      data-ocid="converter.success_state"
      initial={{ opacity: 0, y: 20, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.97 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="relative card-glass rounded-2xl p-6 md:p-8 glow-cyan"
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div className="flex items-start gap-4">
          {result.isVideo ? (
            <div className="flex-shrink-0 w-12 h-12 rounded-xl bg-primary/20 flex items-center justify-center border border-primary/30">
              <FileVideo className="w-6 h-6 text-primary" />
            </div>
          ) : (
            <div className="flex-shrink-0 w-12 h-12 rounded-xl bg-accent/20 flex items-center justify-center border border-accent/30">
              <File className="w-6 h-6 text-accent" />
            </div>
          )}
          <div>
            <h3 className="font-display font-bold text-lg text-foreground break-all leading-snug">
              {result.fileName}
            </h3>
            {result.fileSize > 0 && (
              <p className="text-muted-foreground text-sm mt-1">
                {formatBytes(result.fileSize)}
              </p>
            )}
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onReset}
          className="flex-shrink-0 text-muted-foreground hover:text-foreground"
        >
          <RotateCcw className="w-4 h-4" />
        </Button>
      </div>

      {/* Thumbnail */}
      {result.thumbnail && !result.isVideo && (
        <div className="mb-6 rounded-xl overflow-hidden border border-border">
          <img
            src={result.thumbnail}
            alt={result.fileName}
            className="w-full h-48 object-cover"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
          />
        </div>
      )}

      {/* Video Player */}
      {result.isVideo && (
        <div className="mb-6 rounded-xl overflow-hidden border border-primary/20 bg-black/50 shadow-glow">
          {/* biome-ignore lint/a11y/useMediaCaption: captions not available for user-provided files */}
          <video
            ref={videoRef}
            src={result.dlink}
            controls
            preload="metadata"
            className="w-full max-h-[400px]"
            poster={result.thumbnail}
          >
            Your browser does not support the video tag.
          </video>
        </div>
      )}

      {/* Action buttons */}
      <div className="flex flex-col sm:flex-row gap-3">
        <a
          href={result.dlink}
          download={result.fileName}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1"
        >
          <Button
            data-ocid="result.download_button"
            className="w-full bg-primary text-primary-foreground hover:brightness-110 font-semibold gap-2 shadow-glow transition-all"
            size="lg"
          >
            <Download className="w-5 h-5" />
            Download File
          </Button>
        </a>
        <Button
          data-ocid="result.copy_button"
          variant="outline"
          size="lg"
          onClick={handleCopy}
          className="flex-1 sm:flex-none border-border hover:border-primary/50 gap-2 transition-all"
        >
          {copied ? (
            <CheckCircle className="w-5 h-5 text-green-400" />
          ) : (
            <Copy className="w-5 h-5" />
          )}
          {copied ? "Copied!" : "Copy Link"}
        </Button>
      </div>

      {/* Expiry notice */}
      <p className="mt-4 text-xs text-muted-foreground text-center bg-muted/50 rounded-lg px-3 py-2">
        ⏱ Download links expire after a few hours. Generate a new link if it
        stops working.
      </p>
    </motion.div>
  );
}

interface HistorySectionProps {
  history: HistoryItem[];
  onRefetch: (url: string) => void;
  onClear: () => void;
}

function HistorySection({ history, onRefetch, onClear }: HistorySectionProps) {
  if (history.length === 0) {
    return (
      <div
        data-ocid="history.empty_state"
        className="card-glass rounded-2xl p-8 text-center"
      >
        <Clock className="w-10 h-10 text-muted-foreground mx-auto mb-3 opacity-40" />
        <p className="text-muted-foreground text-sm">
          No conversion history yet. Paste a link above to get started.
        </p>
      </div>
    );
  }

  return (
    <div className="card-glass rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-border">
        <h3 className="font-display font-semibold text-foreground flex items-center gap-2">
          <Clock className="w-4 h-4 text-primary" />
          Recent Conversions
        </h3>
        <Button
          data-ocid="history.clear_button"
          variant="ghost"
          size="sm"
          onClick={onClear}
          className="text-destructive hover:text-destructive gap-1.5 text-xs"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear All
        </Button>
      </div>

      <ul data-ocid="history.list" className="divide-y divide-border">
        {history.map((item, idx) => (
          <motion.li
            key={item.id}
            data-ocid={`history.item.${idx + 1}`}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: idx * 0.05 }}
            className="flex items-center gap-3 px-5 py-3.5 hover:bg-muted/30 transition-colors group"
          >
            <div className="flex-shrink-0">
              {item.isVideo ? (
                <Play className="w-4 h-4 text-primary" />
              ) : (
                <File className="w-4 h-4 text-muted-foreground" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground truncate">
                {item.fileName}
              </p>
              <p className="text-xs text-muted-foreground">
                {item.fileSize > 0 ? `${formatBytes(item.fileSize)} · ` : ""}
                {getRelativeTime(item.timestamp)}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onRefetch(item.inputUrl)}
              className="opacity-0 group-hover:opacity-100 transition-opacity text-xs gap-1 text-primary hover:text-primary"
            >
              <RotateCcw className="w-3 h-3" />
              Re-fetch
            </Button>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [inputUrl, setInputUrl] = useState("");
  const [status, setStatus] = useState<
    "idle" | "loading" | "success" | "error"
  >("idle");
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [error, setError] = useState<string>("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load history on mount
  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  const handleConvert = useCallback(
    async (url?: string) => {
      const target = (url ?? inputUrl).trim();
      if (!target) {
        toast.error("Please paste a TeraBox link first.");
        inputRef.current?.focus();
        return;
      }

      setStatus("loading");
      setResult(null);
      setError("");

      try {
        const res = await convertTeraboxLink(target);
        setResult(res);
        setStatus("success");

        // Save to history
        const newItem: HistoryItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          inputUrl: target,
          fileName: res.fileName,
          fileSize: res.fileSize,
          isVideo: res.isVideo,
          timestamp: Date.now(),
        };
        setHistory((prev) => {
          const updated = [
            newItem,
            ...prev.filter((h) => h.inputUrl !== target),
          ].slice(0, MAX_HISTORY);
          saveHistory(updated);
          return updated;
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "An unexpected error occurred.";
        setError(msg);
        setStatus("error");
      }
    },
    [inputUrl],
  );

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setInputUrl(text);
      toast.success("Link pasted from clipboard!");
      // Auto-convert after paste
      if (text.trim()) {
        setTimeout(() => handleConvert(text.trim()), 100);
      }
    } catch {
      toast.error("Could not access clipboard. Please paste manually.");
    }
  };

  const handleReset = () => {
    setStatus("idle");
    setResult(null);
    setError("");
    setInputUrl("");
    inputRef.current?.focus();
  };

  const handleClearHistory = () => {
    setHistory([]);
    saveHistory([]);
    toast.success("History cleared.");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleConvert();
  };

  return (
    <div className="relative min-h-screen grid-bg overflow-x-hidden">
      {/* Atmospheric orbs */}
      <ParticleOrb className="w-[600px] h-[600px] -top-60 -left-40 bg-primary/10" />
      <ParticleOrb className="w-[400px] h-[400px] top-1/3 -right-32 bg-accent/8" />
      <ParticleOrb className="w-[300px] h-[300px] bottom-1/4 left-1/4 bg-primary/6" />

      <Toaster
        theme="dark"
        toastOptions={{
          classNames: {
            toast: "bg-card border-border text-foreground font-body",
          },
        }}
      />

      {/* Header */}
      <header className="relative z-10 border-b border-border/50 backdrop-blur-sm">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/assets/generated/terabox-logo-transparent.dim_120x120.png"
              alt="TeraBox Downloader"
              className="w-9 h-9 animate-float"
            />
            <span className="font-display font-bold text-lg text-gradient">
              TeraBox Downloader
            </span>
          </div>
          <Badge
            variant="outline"
            className="border-primary/30 text-primary text-xs font-mono"
          >
            Free Tool
          </Badge>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero Section */}
        <section className="container mx-auto px-4 pt-16 pb-12 text-center">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="inline-flex items-center gap-2 bg-primary/10 border border-primary/20 rounded-full px-4 py-1.5 mb-6 text-primary text-sm font-medium">
              <Zap className="w-3.5 h-3.5" />
              Fast & Free Converter
            </div>

            <h1 className="font-display font-extrabold text-4xl sm:text-5xl md:text-6xl lg:text-7xl mb-4 tracking-tight">
              <span className="text-gradient">TeraBox</span>
              <br />
              <span className="text-foreground">Link Converter</span>
            </h1>

            <p className="text-muted-foreground text-lg sm:text-xl max-w-2xl mx-auto mb-10 font-body leading-relaxed">
              Paste any TeraBox share link and get a{" "}
              <span className="text-primary font-semibold">
                direct download
              </span>{" "}
              or{" "}
              <span className="text-accent font-semibold">stream videos</span>{" "}
              instantly — no account needed.
            </p>

            {/* URL Input */}
            <div className="max-w-2xl mx-auto">
              <div className="relative flex gap-2 input-glow rounded-2xl p-1.5 bg-card border border-border transition-all">
                <div className="relative flex-1">
                  <Globe className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
                  <Input
                    ref={inputRef}
                    data-ocid="converter.search_input"
                    type="url"
                    placeholder="Paste TeraBox share link here..."
                    value={inputUrl}
                    onChange={(e) => setInputUrl(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="pl-12 pr-4 h-12 bg-transparent border-0 focus-visible:ring-0 text-foreground placeholder:text-muted-foreground/60 font-body text-base"
                  />
                </div>
                <Button
                  data-ocid="converter.paste_button"
                  variant="ghost"
                  size="sm"
                  onClick={handlePaste}
                  title="Paste from clipboard"
                  className="h-12 px-3 text-muted-foreground hover:text-primary transition-colors flex-shrink-0"
                >
                  <Clipboard className="w-5 h-5" />
                </Button>
                <Button
                  data-ocid="converter.submit_button"
                  onClick={() => handleConvert()}
                  disabled={status === "loading"}
                  size="lg"
                  className="h-12 px-6 bg-primary text-primary-foreground hover:brightness-110 font-semibold gap-2 shadow-glow rounded-xl transition-all flex-shrink-0 animate-pulse-glow"
                >
                  {status === "loading" ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Download className="w-5 h-5" />
                  )}
                  <span className="hidden sm:inline">
                    {status === "loading" ? "Converting..." : "Get Link"}
                  </span>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Supports terabox.com, freeterabox.com, mirrobox.com and{" "}
                <span className="text-primary">
                  {SUPPORTED_DOMAINS.length} more domains
                </span>
              </p>
            </div>
          </motion.div>
        </section>

        {/* Status area */}
        <section className="container mx-auto px-4 pb-12 max-w-2xl">
          <AnimatePresence mode="wait">
            {/* Loading */}
            {status === "loading" && (
              <motion.div
                data-ocid="converter.loading_state"
                key="loading"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.3 }}
                className="card-glass rounded-2xl p-8 text-center"
              >
                <div className="relative w-16 h-16 mx-auto mb-4">
                  <div className="absolute inset-0 rounded-full bg-primary/20 animate-ping" />
                  <div className="relative w-16 h-16 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center">
                    <Loader2 className="w-7 h-7 text-primary animate-spin" />
                  </div>
                </div>
                <p className="font-display font-semibold text-foreground text-lg">
                  Resolving link...
                </p>
                <p className="text-muted-foreground text-sm mt-1">
                  Fetching file list, then generating download link
                </p>
              </motion.div>
            )}

            {/* Error */}
            {status === "error" && (
              <motion.div
                data-ocid="converter.error_state"
                key="error"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.3 }}
                className="card-glass rounded-2xl p-6 border border-destructive/30"
              >
                <div className="flex items-start gap-4">
                  <div className="flex-shrink-0 w-10 h-10 rounded-full bg-destructive/20 flex items-center justify-center">
                    <AlertCircle className="w-5 h-5 text-destructive" />
                  </div>
                  <div className="flex-1">
                    <p className="font-semibold text-foreground mb-1">
                      Conversion Failed
                    </p>
                    <p className="text-sm text-muted-foreground">{error}</p>
                  </div>
                </div>
                <Button
                  onClick={handleReset}
                  variant="outline"
                  className="mt-4 w-full border-destructive/30 text-destructive hover:bg-destructive/10 gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  Try Again
                </Button>
              </motion.div>
            )}

            {/* Success */}
            {status === "success" && result && (
              <ResultCard key="result" result={result} onReset={handleReset} />
            )}
          </AnimatePresence>
        </section>

        {/* How It Works */}
        <section className="container mx-auto px-4 pb-16">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
          >
            <h2 className="font-display font-bold text-2xl text-center text-foreground mb-8">
              How It Works
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-3xl mx-auto">
              {[
                {
                  step: "01",
                  icon: <Clipboard className="w-6 h-6" />,
                  title: "Paste the Link",
                  desc: "Copy your TeraBox share URL and paste it into the input field above.",
                },
                {
                  step: "02",
                  icon: <Zap className="w-6 h-6" />,
                  title: "Convert",
                  desc: "We resolve the share link and extract the direct file URL in seconds.",
                },
                {
                  step: "03",
                  icon: <Download className="w-6 h-6" />,
                  title: "Download or Watch",
                  desc: "Get your direct download link or stream the video right in your browser.",
                },
              ].map((item, i) => (
                <motion.div
                  key={item.step}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.1, duration: 0.4 }}
                  className="card-glass rounded-2xl p-6 group hover:border-primary/30 transition-all hover:shadow-card-hover"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <span className="font-mono text-xs font-bold text-primary/60">
                      {item.step}
                    </span>
                    <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary group-hover:bg-primary/20 transition-colors">
                      {item.icon}
                    </div>
                    {i < 2 && (
                      <ChevronRight className="w-4 h-4 text-border hidden md:block ml-auto" />
                    )}
                  </div>
                  <h3 className="font-display font-semibold text-foreground mb-1">
                    {item.title}
                  </h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {item.desc}
                  </p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </section>

        {/* History Section */}
        <section className="container mx-auto px-4 pb-16">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
          >
            <h2 className="font-display font-bold text-2xl text-center text-foreground mb-6">
              Conversion History
            </h2>
            <div className="max-w-2xl mx-auto">
              <HistorySection
                history={history}
                onRefetch={(url) => {
                  setInputUrl(url);
                  handleConvert(url);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onClear={handleClearHistory}
              />
            </div>
          </motion.div>
        </section>

        {/* Supported Domains */}
        <section className="container mx-auto px-4 pb-20">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
          >
            <div className="max-w-4xl mx-auto card-glass rounded-2xl p-8">
              <h2 className="font-display font-bold text-xl text-center text-foreground mb-2 flex items-center justify-center gap-2">
                <Globe className="w-5 h-5 text-primary" />
                Supported Domains
              </h2>
              <p className="text-center text-muted-foreground text-sm mb-6">
                Works with all official and mirror domains
              </p>
              <div className="flex flex-wrap gap-2 justify-center">
                {SUPPORTED_DOMAINS.map((domain) => (
                  <Badge
                    key={domain}
                    variant="outline"
                    className="font-mono text-xs border-border text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-default"
                  >
                    {domain}
                  </Badge>
                ))}
              </div>
            </div>
          </motion.div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-border/50">
        <div className="container mx-auto px-4 py-6 text-center">
          <p className="text-sm text-muted-foreground">
            © {new Date().getFullYear()}. Built with ❤️ using{" "}
            <a
              href={`https://caffeine.ai?utm_source=caffeine-footer&utm_medium=referral&utm_content=${encodeURIComponent(window.location.hostname)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline"
            >
              caffeine.ai
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
