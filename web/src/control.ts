// Pure mapping helpers for coordinate control and screenshot assembly (Task 8).
// No DOM: unit-testable under node --test (compiled to .test-build).

export type ScreenPoint = { x: number; y: number };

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
