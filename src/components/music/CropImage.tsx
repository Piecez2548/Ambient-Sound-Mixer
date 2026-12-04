// Crop a picture to the window's shape before it becomes the player's background:
// drag to move it, zoom with the slider or the mouse wheel. The result is a JPEG sized for the
// screen (also keeps big photos from filling up the app's storage).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Modal } from '../Modal';
import { useText } from './common';

export function CropImage({ src, aspect, onDone, onCancel }: { src: string; aspect: number; onDone: (url: string) => void; onCancel: () => void }) {
  const x = useText();
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  // The frame: as wide as fits in the dialog, the window's shape.
  const fw = Math.min(680, window.innerWidth - 80);
  const fh = Math.round(fw / aspect);

  useEffect(() => {
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = src;
  }, [src]);

  // Smallest scale at which the picture still covers the frame, then the user's zoom on top.
  const base = img ? Math.max(fw / img.naturalWidth, fh / img.naturalHeight) : 1;
  const s = base * zoom;
  const w = img ? img.naturalWidth * s : 0;
  const h = img ? img.naturalHeight * s : 0;
  // Keep the frame covered: the picture can't be moved past its own edges.
  const clamp = (o: { x: number; y: number }) => ({
    x: Math.min((w - fw) / 2, Math.max(-(w - fw) / 2, o.x)),
    y: Math.min((h - fh) / 2, Math.max(-(h - fh) / 2, o.y)),
  });
  const pos = clamp(off);

  const onDown = (e: ReactPointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: pos.x, oy: pos.y };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (d) setOff(clamp({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y }));
  };

  const apply = () => {
    if (!img) return;
    // Output at screen size (sharp on high-DPI screens), at most 2560 wide.
    const outW = Math.min(2560, Math.round(window.innerWidth * (window.devicePixelRatio || 1)));
    const outH = Math.round(outW / aspect);
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d')!;
    // The frame's top-left corner, in the picture's own pixels.
    const left = (fw - w) / 2 + pos.x;
    const top = (fh - h) / 2 + pos.y;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -left / s, -top / s, fw / s, fh / s, 0, 0, outW, outH);
    onDone(c.toDataURL('image/jpeg', 0.88));
  };

  return (
    <Modal title={x.cropTitle} subtitle={x.cropHint} onClose={onCancel} wide>
      <div className="crop">
        <div
          className="crop-frame"
          style={{ width: fw, height: fh }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          onWheel={(e) => setZoom((z) => Math.min(4, Math.max(1, z * (e.deltaY < 0 ? 1.08 : 1 / 1.08))))}
        >
          {img && (
            <img
              src={src}
              alt=""
              draggable={false}
              style={{ width: w, height: h, left: (fw - w) / 2 + pos.x, top: (fh - h) / 2 + pos.y }}
            />
          )}
        </div>
        <label className="crop-zoom">
          <span>{x.cropZoom}</span>
          <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        <div className="modal-actions">
          <button className="pill-btn" onClick={onCancel}>
            {x.cancel}
          </button>
          <button className="pill-btn primary" onClick={apply} disabled={!img}>
            {x.cropApply}
          </button>
        </div>
      </div>
    </Modal>
  );
}
