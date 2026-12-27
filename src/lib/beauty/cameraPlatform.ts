export type CameraCaptureStrategy = "native_photo_input" | "live_viewfinder";

export interface CameraPlatformEnv {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  hasGetUserMedia?: boolean;
}

/**
 * Strict photo-only MIME list so iOS Safari/WKWebView always launches the native
 * Camera app in STILL PHOTO mode rather than video recording or a video player.
 */
export const NATIVE_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,image/*";

/**
 * Detects iPhone, iPad, iPod, and iPadOS (which reports "MacIntel" with touch points > 1).
 * On iOS WebKit browsers (Safari, Chrome iOS, in-app WebViews, PWAs), live MediaStream
 * `<video>` elements frequently get hijacked by iOS's native fullscreen AVPlayer UI.
 */
export function isIosMobilePlatform(env: CameraPlatformEnv): boolean {
  const ua = env.userAgent ?? "";
  const platform = env.platform ?? "";
  const maxTouchPoints = env.maxTouchPoints ?? 0;

  if (/iPhone|iPad|iPod/i.test(ua)) {
    return true;
  }

  // iPadOS 13+ desktop-class Safari reports MacIntel + touch points > 1
  if (platform === "MacIntel" && maxTouchPoints > 1) {
    return true;
  }

  return false;
}

/**
 * Chooses the most reliable, friction-free camera strategy for the current device:
 * - iPhone / iPad / iOS WebKit: always prefer the native still-photo camera input
 *   (`capture="user"` + photo-only `accept`) triggered synchronously in the tap handler.
 *   This guarantees iOS opens the real Photo Camera shutter and NEVER a fullscreen video player.
 * - Browsers without getUserMedia: fall back to native photo input.
 * - Desktop webcams & Android browsers with getUserMedia: open the inline live viewfinder.
 */
export function resolveCameraCaptureStrategy(env: CameraPlatformEnv): CameraCaptureStrategy {
  if (isIosMobilePlatform(env)) {
    return "native_photo_input";
  }
  if (!env.hasGetUserMedia) {
    return "native_photo_input";
  }
  return "live_viewfinder";
}

export function getRuntimeCameraPlatformEnv(): CameraPlatformEnv {
  if (typeof navigator === "undefined") {
    return { userAgent: "", platform: "", maxTouchPoints: 0, hasGetUserMedia: false };
  }
  return {
    userAgent: navigator.userAgent ?? "",
    platform: navigator.platform ?? "",
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    hasGetUserMedia: Boolean(
      navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function"
    ),
  };
}

/**
 * Applies every WebKit / Safari / Chromium inline playback guard BEFORE assigning `srcObject`
 * so a live camera preview `<video>` is never hijacked into fullscreen video player or PiP mode.
 */
export function applyInlineCameraVideoGuards(video: HTMLVideoElement): void {
  video.muted = true;
  video.defaultMuted = true;
  video.controls = false;
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "true");
  video.setAttribute("webkit-playsinline", "true");
  video.setAttribute("muted", "true");
  video.setAttribute("x-webkit-airplay", "deny");
  video.removeAttribute("controls");

  if ("disablePictureInPicture" in video) {
    video.disablePictureInPicture = true;
  }
  if ("disableRemotePlayback" in video) {
    (video as HTMLVideoElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
  }
}

/**
 * Safely triggers a hidden `<input type="file">` inside a direct user click gesture,
 * clearing its value first so taking a second consecutive photo on iOS always fires `onChange`.
 */
export function triggerNativePhotoInput(input: HTMLInputElement | null): boolean {
  if (!input) return false;
  input.value = "";
  input.click();
  return true;
}

export const CAMERA_ERROR_MESSAGES_VI = {
  insecureContext:
    "Camera chỉ mở được khi trang chạy qua HTTPS (hoặc localhost). Bạn vẫn có thể chụp bằng camera hệ thống hoặc tải ảnh lên.",
  unsupported:
    "Trình duyệt không hỗ trợ mở camera trực tiếp. Bạn có thể chụp bằng camera hệ thống hoặc tải ảnh lên.",
  permissionDenied:
    "Chưa được cấp quyền camera. Hãy cho phép quyền camera hoặc chọn ảnh từ thiết bị.",
  inUse:
    "Camera đang được ứng dụng khác sử dụng (ví dụ cuộc gọi video). Hãy đóng ứng dụng đó rồi thử lại, hoặc chọn ảnh có sẵn.",
  notFound:
    "Không tìm thấy camera trước khả dụng trên thiết bị này. Bạn vẫn có thể chọn ảnh có sẵn.",
  generic:
    "Không mở được camera. Hãy thử lại, chụp bằng camera hệ thống hoặc chọn ảnh có sẵn.",
} as const;

/**
 * Vietnamese message for a camera that could not start. `getUserMedia` rejects with a
 * DOMException whose `name` says why; a busy camera (NotReadableError) or a blocked
 * permission policy must not be reported as "no camera on this device".
 * `mediaDevicesMissing` covers the case where the API is absent: on plain-HTTP pages
 * browsers hide `navigator.mediaDevices` entirely, which is not a browser limitation.
 */
export function describeCameraError(
  err: unknown,
  env: { mediaDevicesMissing?: boolean; isSecureContext?: boolean } = {}
): string {
  if (env.mediaDevicesMissing) {
    return env.isSecureContext === false
      ? CAMERA_ERROR_MESSAGES_VI.insecureContext
      : CAMERA_ERROR_MESSAGES_VI.unsupported;
  }
  const name =
    err && typeof err === "object" && "name" in err && typeof (err as { name: unknown }).name === "string"
      ? (err as { name: string }).name
      : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return CAMERA_ERROR_MESSAGES_VI.permissionDenied;
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return CAMERA_ERROR_MESSAGES_VI.inUse;
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return CAMERA_ERROR_MESSAGES_VI.notFound;
    default:
      return CAMERA_ERROR_MESSAGES_VI.generic;
  }
}
