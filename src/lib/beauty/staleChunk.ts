/**
 * After a redeploy the hashed chunk names change and the old files are gone (GitHub Pages
 * deletes them, the service worker drops them from its precache). A tab opened before the
 * deploy then fails to load a lazy tab ("Thử son", "Chuyên sâu", "Kiểm tra màu") with a
 * browser-specific English import error.
 */
const STALE_CHUNK_PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chromium
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /Unable to preload CSS/i, // Vite preload helper
  /Loading (?:CSS )?chunk [\w-]+ failed/i,
];

export function isStaleChunkError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return STALE_CHUNK_PATTERNS.some((re) => re.test(message));
}

export const STALE_CHUNK_RELOAD_KEY = "sac_tong_stale_chunk_reload_at";
export const STALE_CHUNK_MESSAGE_VI =
  "Ứng dụng vừa được cập nhật lên bản mới. Hãy tải lại trang để tiếp tục.";

interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Reload at most once per `windowMs`, so a chunk that is really missing (not just renamed)
 * shows the error screen instead of reloading forever. Records the attempt when it says yes.
 */
export function shouldReloadForStaleChunk(
  storage: MinimalStorage | null,
  nowMs: number,
  windowMs = 60_000
): boolean {
  if (!storage) return false;
  try {
    const last = Number(storage.getItem(STALE_CHUNK_RELOAD_KEY));
    if (Number.isFinite(last) && last > 0 && nowMs - last < windowMs) return false;
    storage.setItem(STALE_CHUNK_RELOAD_KEY, String(nowMs));
    return true;
  } catch {
    return false;
  }
}
