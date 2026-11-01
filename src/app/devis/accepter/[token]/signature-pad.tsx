"use client";

import { Eraser } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { labelClass } from "@/components/ui/field";
import { cn } from "@/components/ui/cn";
import { SIGNATURE_MAX_BYTES } from "@/quotes/client-space-rules";

type Point = { x: number; y: number };

// Encre bleu nuit sur papier blanc, dans les deux modes : la signature ressemble à celle du devis imprimé.
const INK = "#1b2a4a";
// Tracé total minimal (px) : un simple toucher ne vaut pas signature.
const MIN_INK_LENGTH = 24;

function inkLength(strokes: Point[][]) {
  let length = 0;
  for (const stroke of strokes) {
    for (let i = 1; i < stroke.length; i++) length += Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y);
  }
  return length;
}

/** Dessine les traits (coordonnées en px CSS) lissés par des courbes passant au milieu des points. */
function paint(ctx: CanvasRenderingContext2D, strokes: Point[][], scale: number, width: number, height: number) {
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const stroke of strokes) {
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke[0].x, stroke[0].y, 1.2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(stroke[0].x, stroke[0].y);
    for (let i = 1; i < stroke.length - 1; i++) {
      const mid = { x: (stroke[i].x + stroke[i + 1].x) / 2, y: (stroke[i].y + stroke[i + 1].y) / 2 };
      ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, mid.x, mid.y);
    }
    const last = stroke[stroke.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
}

/** PNG transparent de la signature, recalculé à une résolution plus basse s'il dépasse la taille admise par le serveur. */
function exportPng(strokes: Point[][], width: number, height: number) {
  for (const scale of [2, 1.25, 0.8]) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    paint(ctx, strokes, scale, width, height);
    const url = canvas.toDataURL("image/png");
    if ((url.length - 22) * 0.75 <= SIGNATURE_MAX_BYTES) return url;
  }
  return "";
}

/**
 * Zone de signature au doigt, à la souris ou au stylet. La signature est transmise au formulaire dans un champ caché
 * (`name`), en PNG ; vide tant que le tracé est trop court. Les traits sont gardés : un changement de taille de l'écran
 * (rotation du téléphone) les redessine. `describedBy` remplace l'aide destinée au client (vitrine de l'entreprise).
 */
export function SignaturePad({
  name,
  disabled = false,
  invalid = false,
  onInkChange,
  describedBy,
}: {
  name: string;
  disabled?: boolean;
  invalid?: boolean;
  onInkChange?: (hasInk: boolean) => void;
  describedBy?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Point[][]>([]);
  const current = useRef<Point[] | null>(null);
  const size = useRef({ width: 0, height: 0, scale: 1 });
  const [value, setValue] = useState("");
  const [empty, setEmpty] = useState(true);

  const redraw = useCallback(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { width, height, scale } = size.current;
    paint(ctx, current.current ? [...strokes.current, current.current] : strokes.current, scale, width, height);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 3);
      size.current = { width: rect.width, height: rect.height, scale };
      canvas.width = Math.round(rect.width * scale);
      canvas.height = Math.round(rect.height * scale);
      redraw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redraw]);

  function point(e: React.PointerEvent<HTMLCanvasElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function publish() {
    const enough = inkLength(strokes.current) >= MIN_INK_LENGTH;
    const { width, height } = size.current;
    setValue(enough ? exportPng(strokes.current, width, height) : "");
    setEmpty(strokes.current.length === 0);
    onInkChange?.(enough);
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    current.current = [point(e)];
    setEmpty(false);
    redraw();
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!current.current) return;
    // Points intermédiaires du navigateur : un trait rapide reste fluide.
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const rect = e.currentTarget.getBoundingClientRect();
    if (events.length > 0) for (const ev of events) current.current.push({ x: ev.clientX - rect.left, y: ev.clientY - rect.top });
    else current.current.push(point(e));
    redraw();
  }

  function onPointerEnd() {
    if (!current.current) return;
    strokes.current = [...strokes.current, current.current];
    current.current = null;
    redraw();
    publish();
  }

  function clear() {
    strokes.current = [];
    current.current = null;
    redraw();
    publish();
  }

  return (
    <div className="min-w-0">
      <div className="flex items-end justify-between gap-3">
        <span id={`${name}-label`} className={labelClass}>
          Signature
        </span>
        <Button size="sm" variant="ghost" icon={<Eraser aria-hidden />} onClick={clear} disabled={disabled || empty} className="-mr-2">
          Effacer
        </Button>
      </div>
      <div
        className={cn(
          "relative mt-1.5 overflow-hidden rounded-control bg-white ring-1 ring-line-strong ring-inset",
          invalid && "ring-2 ring-danger",
          disabled && "opacity-60",
        )}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-labelledby={`${name}-label`}
          aria-describedby={describedBy ?? `${name}-hint`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          // Le doigt trace au lieu de faire défiler la page.
          className="relative z-10 block h-44 w-full cursor-crosshair touch-none lg:h-48"
        />
        {/* Ligne de signature, comme sur un document papier. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-5 bottom-10 flex items-end gap-2 border-b border-[#cdd0c8] pb-1 text-[#9a9fa6]">
          <span className="text-section leading-none">×</span>
          {empty && <span className="text-small">Signez ici avec le doigt ou la souris</span>}
        </div>
      </div>
      {!describedBy && (
        <p id={`${name}-hint`} className="mt-1.5 text-small text-muted">
          Votre signature est jointe à l&apos;acceptation, avec la date et l&apos;heure.
        </p>
      )}
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
