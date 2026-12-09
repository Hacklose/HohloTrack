import { mapVideoTap, scrollDir } from '../../control';

/** Transparent canvas over the live video: taps → click, wheel → scroll frames. */
export function ControlOverlay({
  screenW,
  screenH,
  onPoint,
  onScroll,
}: {
  screenW: number;
  screenH: number;
  onPoint: (x: number, y: number) => void;
  onScroll: (dir: string, x: number, y: number) => void;
}) {
  const handleTap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = mapVideoTap(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, screenW, screenH);
    onPoint(p.x, p.y);
  };
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = mapVideoTap(rect.width / 2, rect.height / 2, rect.width, rect.height, screenW, screenH);
    onScroll(scrollDir(e.deltaY), p.x, p.y);
  };
  return (
    <canvas
      onPointerDown={handleTap}
      onWheel={handleWheel}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', touchAction: 'none' }}
    />
  );
}
