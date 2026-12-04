// Crop a picture to the window's shape before it becomes the player's background:
// drag to move it, zoom with the slider or the mouse wheel. The result is a JPEG sized for the
// screen (also keeps big photos from filling up the app's storage).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Modal } from '../Modal';
import { useText } from './common';

/**
 * Draw `src` (a rectangle of the picture) at outW × outH. A big photo is halved step by step
 * first: one big jump down skips pixels and looks rough; halving keeps the detail.
 */
function scaleDown(img: HTMLImageElement, src: { x: number; y: number; w: number; h: number }, outW: number, outH: number) {
  let canvas = document.createElement('canvas');
  let cw = Math.round(src.w);
  let ch = Math.round(src.h);
  canvas.width = cw;
  canvas.height = ch;
  let ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, src.x, src.y, src.w, src.h, 0, 0, cw, ch);
  while (cw / 2 >= outW && ch / 2 >= outH) {
    const next = document.createElement('canvas');
    next.width = Math.round(cw / 2);
    next.height = Math.round(ch / 2);
    const nctx = next.getContext('2d')!;
    nctx.imageSmoothingQuality = 'high';
    nctx.drawImage(canvas, 0, 0, next.width, next.height);
    canvas = next;
    cw = next.width;
    ch = next.height;
    ctx = nctx;
  }
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(canvas, 0, 0, cw, ch, 0, 0, outW, outH);
  return out;
}

/**
 * Sharpen (an unsharp mask): each pixel is pushed away from the average of its neighbours, which
 * crisps edges. `amount` 0–1; above about 0.7 it starts to look harsh.
 */
function sharpen(canvas: HTMLCanvasElement, amount: number) {
  const ctx = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  const image = ctx.getImageData(0, 0, w, h);
  const src = image.data;
  const out = new Uint8ClampedArray(src);
  const k = amount * 1.6;
  const row = w * 4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * row + x * 4;
      for (let c = 0; c < 3; c++) {
        const p = src[i + c];
        // 8 neighbours, the near ones counting double.
        const near = src[i - 4 + c] + src[i + 4 + c] + src[i - row + c] + src[i + row + c];
        const far = src[i - row - 4 + c] + src[i - row + 4 + c] + src[i + row - 4 + c] + src[i + row + 4 + c];
        const blur = (p * 4 + near * 2 + far) / 16;
        out[i + c] = p + (p - blur) * k;
      }
    }
  }
  image.data.set(out);
  ctx.putImageData(image, 0, 0);
}

/** "Your picture: 1200 × 675 of it is used — the screen is bigger, so it will be stretched." */
function sizeNote(img: HTMLImageElement, s: number, aspect: number, x: ReturnType<typeof useText>) {
  const dpr = window.devicePixelRatio || 1;
  const screenW = Math.round(Math.max(window.innerWidth, window.screen.width) * dpr);
  const usedW = Math.round(Math.min(img.naturalWidth, (Math.min(680, window.innerWidth - 80) / s)));
  const usedH = Math.round(usedW / aspect);
  return usedW < screenW * 0.75 ? x.cropSmall.replace('{w}', String(usedW)).replace('{h}', String(usedH)).replace('{s}', String(screenW)) : '';
}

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

  const [sharp, setSharp] = useState(0.5);
  const [busy, setBusy] = useState(false);

  const apply = () => {
    if (!img) return;
    setBusy(true);
    // Let the "working" state paint before the (brief) number crunching.
    window.setTimeout(() => {
      // Sized for the whole screen (the window may be made bigger later), sharp on high-DPI
      // screens, at most 4K wide.
      const dpr = window.devicePixelRatio || 1;
      const outW = Math.min(3840, Math.round(Math.max(window.innerWidth, window.screen.width) * dpr));
      const outH = Math.round(outW / aspect);
      // The frame's area, in the picture's own pixels.
      const left = (fw - w) / 2 + pos.x;
      const top = (fh - h) / 2 + pos.y;
      const src = { x: -left / s, y: -top / s, w: fw / s, h: fh / s };
      let c = scaleDown(img, src, outW, outH);
      if (sharp > 0) sharpen(c, sharp);
      // The app keeps the picture in its local storage (about 5 MB in all): stay well under that,
      // lowering the JPEG quality a little, then the size, if a busy 4K picture is too big.
      const LIMIT = 2_500_000;
      let url = '';
      for (const q of [0.93, 0.88, 0.82]) {
        url = c.toDataURL('image/jpeg', q);
        if (url.length <= LIMIT) break;
      }
      if (url.length > LIMIT && outW > 2560) {
        c = scaleDown(img, src, 2560, Math.round(2560 / aspect));
        if (sharp > 0) sharpen(c, sharp);
        url = c.toDataURL('image/jpeg', 0.88);
      }
      onDone(url);
    }, 30);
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
        <label className="crop-zoom" title={x.cropSharpNote}>
          <span>{x.cropSharp}</span>
          <input type="range" min={0} max={1} step={0.05} value={sharp} onChange={(e) => setSharp(Number(e.target.value))} />
          <small>{Math.round(sharp * 100)}%</small>
        </label>
        {img && <p className="crop-size">{sizeNote(img, s, aspect, x)}</p>}
        <div className="modal-actions">
          <button className="pill-btn" onClick={onCancel}>
            {x.cancel}
          </button>
          <button className="pill-btn primary" onClick={apply} disabled={!img || busy}>
            {busy ? x.cropWorking : x.cropApply}
          </button>
        </div>
      </div>
    </Modal>
  );
}
