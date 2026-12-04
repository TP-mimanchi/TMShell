import React, { useEffect, useRef, useState } from 'react'

interface ParticleDissolveProps {
  dissolving: boolean
  onComplete: () => void
  palette?: string[]
  durationMs?: number
  className?: string
  children: React.ReactNode
}

interface SandGrain {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  delay: number
  life: number
  color: string
  spin: number
}

const DEFAULT_PALETTE = [
  '#FFFFFF',
  '#F4F4F5',
  '#D4D4D8',
  '#A1A1AA',
  '#71717A',
  '#52525B',
  '#27272A',
]

export const ParticleDissolve: React.FC<ParticleDissolveProps> = ({
  dissolving,
  onComplete,
  palette = DEFAULT_PALETTE,
  durationMs = 820,
  className = '',
  children,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete

  const [sweepPct, setSweepPct] = useState(0)
  const [canvasBox, setCanvasBox] = useState<{
    w: number
    h: number
    padX: number
    padY: number
  } | null>(null)

  useEffect(() => {
    if (!dissolving) {
      setSweepPct(0)
      setCanvasBox(null)
      return
    }

    const wrap = wrapRef.current
    if (!wrap) {
      onCompleteRef.current()
      return
    }

    const rect = wrap.getBoundingClientRect()
    const w = Math.max(40, Math.round(rect.width))
    const h = Math.max(30, Math.round(rect.height))
    const padX = 110
    const padY = 64
    setCanvasBox({ w, h, padX, padY })

    let rafId = 0
    const startTime = performance.now()
    const count = Math.min(440, Math.max(200, Math.round((w * h) / 68)))
    const grains: SandGrain[] = []

    for (let i = 0; i < count; i++) {
      // Slightly favor edges for a crisp disintegrating silhouette
      let gx = Math.random() * w
      let gy = Math.random() * h
      if (i % 5 === 0) {
        const edge = i % 4
        if (edge === 0) gy = Math.random() * 8
        else if (edge === 1) gy = h - Math.random() * 8
        else if (edge === 2) gx = Math.random() * 10
        else gx = w - Math.random() * 10
      }

      const normX = gx / w
      const normY = 1 - gy / h
      const waveDelay = (normX * 0.45 + normY * 0.15 + Math.random() * 0.18) * (durationMs * 0.55)
      const life = durationMs * (0.42 + Math.random() * 0.36)

      grains.push({
        x: gx + padX,
        y: gy + padY,
        vx: 0.9 + Math.random() * 2.6,
        vy: -0.95 - Math.random() * 1.45,
        size: 1.3 + Math.random() * 2.4,
        delay: waveDelay,
        life,
        color: palette[Math.floor(Math.random() * palette.length)],
        spin: (Math.random() - 0.5) * 0.18,
      })
    }

    const step = (now: number) => {
      const elapsed = now - startTime
      const progress = Math.min(1, elapsed / durationMs)

      // Advance CSS dissolve mask slightly ahead of the drifting grains
      setSweepPct(Math.min(130, (elapsed / (durationMs * 0.62)) * 130))

      const canvas = canvasRef.current
      if (canvas) {
        const dpr = window.devicePixelRatio || 1
        const cw = w + padX * 2
        const ch = h + padY * 2
        if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
          canvas.width = Math.round(cw * dpr)
          canvas.height = Math.round(ch * dpr)
        }
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          ctx.clearRect(0, 0, cw, ch)

          for (let i = 0; i < grains.length; i++) {
            const g = grains[i]
            const age = elapsed - g.delay
            if (age <= 0) continue
            const t = age / g.life
            if (t >= 1) continue

            const easeOut = 1 - Math.pow(1 - t, 2)
            const px = g.x + g.vx * age * 0.055 + Math.sin(age * 0.014 + i) * 4 * easeOut
            const py = g.y + g.vy * age * 0.042 - easeOut * 10
            const alpha = Math.max(0, 1 - Math.pow(t, 1.35))
            const radius = Math.max(0.4, g.size * (1 - t * 0.55))

            ctx.globalAlpha = alpha
            ctx.fillStyle = g.color
            ctx.beginPath()
            ctx.arc(px, py, radius, 0, Math.PI * 2)
            ctx.fill()
          }
          ctx.globalAlpha = 1
        }
      }

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step)
      } else {
        onCompleteRef.current()
      }
    }

    rafId = window.requestAnimationFrame(step)
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [dissolving, durationMs, palette])

  const maskStyle: React.CSSProperties = dissolving
    ? {
        WebkitMaskImage: `linear-gradient(108deg, transparent ${Math.max(0, sweepPct - 24)}%, rgba(0,0,0,0.4) ${Math.max(0, sweepPct - 10)}%, black ${sweepPct}%)`,
        maskImage: `linear-gradient(108deg, transparent ${Math.max(0, sweepPct - 24)}%, rgba(0,0,0,0.4) ${Math.max(0, sweepPct - 10)}%, black ${sweepPct}%)`,
        pointerEvents: 'none',
      }
    : {}

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <div style={maskStyle}>{children}</div>
      {dissolving && canvasBox && (
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            left: -canvasBox.padX,
            top: -canvasBox.padY,
            width: canvasBox.w + canvasBox.padX * 2,
            height: canvasBox.h + canvasBox.padY * 2,
            pointerEvents: 'none',
            zIndex: 60,
          }}
        />
      )}
    </div>
  )
}
