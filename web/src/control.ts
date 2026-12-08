// Pure mapping helpers for coordinate control and screenshot assembly (Task 8).
// No DOM: unit-testable under node --test (compiled to .test-build).

export type ScreenPoint = { x: number; y: number };

/** `{"type":"click","x","y"}` — a mapped tap on the live video. */
export function clickJson(x: number, y: number): string {
  return JSON.stringify({ type: 'click', x: Math.round(x), y: Math.round(y) });
}

/** `{"type":"scroll","x","y","dir"}` — a wheel gesture at a screen point. */
export function scrollJson(x: number, y: number, dir: string): string {
  return JSON.stringify({ type: 'scroll', x: Math.round(x), y: Math.round(y), dir });
}

/** `{"type":"global","action":"back"|"home"|"recents"}` — hardware-style keys. */
export function globalJson(action: string): string {
  return JSON.stringify({ type: 'global', action });
}

/** `{"type":"type","text"}` — text entry onto the focused field. */
export function typeJson(text: string): string {
  return JSON.stringify({ type: 'type', text });
}

/** `{"type":"screenshot"}` — ask the device for an on-demand capture. */
export function screenshotJson(): string {
  return JSON.stringify({ type: 'screenshot' });
}

/** `{"type":"screenshot","live":bool}` — start/stop the autonomous screen stream. */
export function autoFrameJson(enabled: boolean): string {
  return JSON.stringify({ type: 'screenshot', live: enabled });
}

/** `{"type":"fileGet","id"}` — ask the device to upload a MediaStore file for download. */
export function fileGetJson(id: string): string {
  return JSON.stringify({ type: 'fileGet', id });
}

/** `{"type":"session","id","mode"}` — join the session the panel just created. */
export function sessionJoinJson(id: string, mode: string): string {
  return JSON.stringify({ type: 'session', id, mode });
}

/**
 * Map a CSS tap on the letterboxed <video> (box size = videoW x videoH) to device
 * screen pixels. The device image is "contained" in the box, so the visible
 * content rect is (scale * screenW) x (scale * screenH), centred in the box.
 */
export function mapVideoTap(
  xCss: number,
  yCss: number,
  videoW: number,
  videoH: number,
  screenW: number,
  screenH: number,
): ScreenPoint {
  const scale = Math.min(videoW / screenW, videoH / screenH);
  const offsetX = (videoW - screenW * scale) / 2;
  const offsetY = (videoH - screenH * scale) / 2;
  const x = Math.min(screenW - 1, Math.max(0, (xCss - offsetX) / scale));
  const y = Math.min(screenH - 1, Math.max(0, (yCss - offsetY) / scale));
  return { x: Math.round(x), y: Math.round(y) };
}

/** Join screenshot chunk payloads ({"seq","total","data"}) in seq order. */
export function assembleScreenshot(...payloads: string[]): string {
  const parsed = payloads.map((p) => {
    try {
      return JSON.parse(p) as { seq?: number; data?: string };
    } catch {
      return null;
    }
  });
  const parts = parsed
    .map((item, index) =>
      item && typeof item.data === 'string'
        ? { seq: typeof item.seq === 'number' ? item.seq : index, data: item.data }
        : null,
    )
    .filter((v): v is { seq: number; data: string } => v !== null);
  parts.sort((a, b) => a.seq - b.seq);
  return parts.map((p) => p.data).join('');
}

/** Map a wheel delta to the device's scroll direction. */
export function scrollDir(deltaY: number): 'up' | 'down' {
  return deltaY < 0 ? 'up' : 'down';
}
