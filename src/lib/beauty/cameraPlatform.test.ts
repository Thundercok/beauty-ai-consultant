import test from "node:test";
import assert from "node:assert/strict";
import {
  NATIVE_PHOTO_ACCEPT,
  isIosMobilePlatform,
  resolveCameraCaptureStrategy,
} from "./cameraPlatform";

test("detects iPhone Safari, iPhone Chrome (CriOS), and iPadOS touch devices as iOS", () => {
  assert.equal(
    isIosMobilePlatform({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      maxTouchPoints: 5,
    }),
    true
  );

  assert.equal(
    isIosMobilePlatform({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      maxTouchPoints: 5,
    }),
    true
  );

  // iPadOS reports MacIntel with multi-touch
  assert.equal(
    isIosMobilePlatform({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
      platform: "MacIntel",
      maxTouchPoints: 5,
    }),
    true
  );
});

test("does not misclassify macOS desktop, Windows desktop, or Android as iOS", () => {
  assert.equal(
    isIosMobilePlatform({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      platform: "MacIntel",
      maxTouchPoints: 0,
    }),
    false
  );

  assert.equal(
    isIosMobilePlatform({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36",
      platform: "Linux armv81",
      maxTouchPoints: 5,
    }),
    false
  );
});

test("routes iPhone to native_photo_input even when getUserMedia exists so iOS never opens a video player", () => {
  assert.equal(
    resolveCameraCaptureStrategy({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      maxTouchPoints: 5,
      hasGetUserMedia: true,
    }),
    "native_photo_input"
  );
});

test("routes desktop and Android with getUserMedia to live_viewfinder, and falls back when unavailable", () => {
  assert.equal(
    resolveCameraCaptureStrategy({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
      platform: "Win32",
      maxTouchPoints: 0,
      hasGetUserMedia: true,
    }),
    "live_viewfinder"
  );

  assert.equal(
    resolveCameraCaptureStrategy({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
      platform: "Win32",
      maxTouchPoints: 0,
      hasGetUserMedia: false,
    }),
    "native_photo_input"
  );
});

test("native photo accept string restricts to still images only and never video MIME types", () => {
  assert.equal(NATIVE_PHOTO_ACCEPT.includes("video"), false);
  assert.equal(NATIVE_PHOTO_ACCEPT.includes("image/jpeg"), true);
  assert.equal(NATIVE_PHOTO_ACCEPT.includes("image/heic"), true);
});

test("camera start errors are described by their cause, not all as 'no camera'", async () => {
  const { describeCameraError, CAMERA_ERROR_MESSAGES_VI: M } = await import("./cameraPlatform");
  const domError = (name: string) => Object.assign(new Error(name), { name });
  // A camera held by a video call rejects with NotReadableError: the device exists.
  assert.equal(describeCameraError(domError("NotReadableError")), M.inUse);
  assert.notEqual(describeCameraError(domError("NotReadableError")), M.notFound);
  assert.equal(describeCameraError(domError("NotAllowedError")), M.permissionDenied);
  assert.equal(describeCameraError(domError("SecurityError")), M.permissionDenied);
  assert.equal(describeCameraError(domError("NotFoundError")), M.notFound);
  assert.equal(describeCameraError(domError("OverconstrainedError")), M.notFound);
  assert.equal(describeCameraError(new Error("weird")), M.generic);
  assert.equal(describeCameraError(undefined), M.generic);
  // Plain-HTTP pages (e.g. the dev server opened by LAN IP) hide navigator.mediaDevices.
  assert.equal(
    describeCameraError(null, { mediaDevicesMissing: true, isSecureContext: false }),
    M.insecureContext
  );
  assert.equal(describeCameraError(null, { mediaDevicesMissing: true }), M.unsupported);
});
