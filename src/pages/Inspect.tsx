import { OrbitControls } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useRef, useState } from 'react'
import { DamageEditor } from '../components/DamageEditor'
import { DAMAGE_TYPES, damageColor, UNSET_COLOR, type Damage } from '../data/damage'
import type { VehicleType } from '../data/vehicles'
import { DamageMarker } from '../three/DamageMarker'
import { VEHICLE_MODELS } from '../three/models'
import { panelName } from '../three/vehicle'
import { VehicleModel } from '../three/VehicleModel'
import { Stage } from '../three/Stage'

type InspectProps = {
  vehicle: VehicleType
  onBack: () => void
}

type EditorState = { panel: number; damageId?: string }

/** Camera direction and target, before scaling to the vehicle's size. */
const CAMERA = { position: [4.5, 1.65, 4.3] as const, target: [0, 0.55, 0] as const }

/**
 * How far to back the camera off for the view's shape: the framing is set for a wide view,
 * so in narrow (portrait) views the camera moves back until the car's length fits across.
 */
/** Farthest zoom-out, at the default framing. */
const MAX_DISTANCE = 11

const fitFor = (aspect: number) => Math.min(2.6, Math.max(1, 1.45 / aspect))

/** Places the camera for the framing (set again when the 3D area changes shape). */
function Framing({ view, fit }: { view: number; fit: number }) {
  const camera = useThree((s) => s.camera)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const [px, py, pz] = CAMERA.position, [, ty] = CAMERA.target
    camera.position.set(px * view * fit, ty * view + (py - ty) * view * fit, pz * view * fit)
    invalidate()
  }, [camera, view, fit, invalidate])
  return null
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="inline-flex items-center gap-2 rounded-[2px] border border-ink bg-paper px-4 py-2.5 font-mono text-xs font-medium tracking-wide uppercase hover:bg-ink hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      <span aria-hidden="true">←</span> Vehicle type
    </button>
  )
}

export default function Inspect({ vehicle, onBack }: InspectProps) {
  const [damages, setDamages] = useState<Damage[]>([])
  const [hover, setHover] = useState<number | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [modelReady, setModelReady] = useState(false)
  const [fit, setFit] = useState(1)
  const stageRef = useRef<HTMLElement>(null)

  // The 3D area's shape decides the framing: measured here so the camera distance and the
  // zoom-out limit change together.
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setFit(fitFor(width / Math.max(1, height)))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const model = VEHICLE_MODELS[vehicle.id]

  if (!model) {
    return (
      <main className="flex h-dvh flex-col items-start justify-center gap-6 bg-paper px-6 font-sans text-ink sm:px-10">
        <div className="mx-auto w-full max-w-[1080px]">
          <p className="mb-3 font-mono text-xs tracking-[0.2em] text-ink-soft uppercase">Step 02 / {vehicle.name}</p>
          <h1 className="mb-4 text-[clamp(28px,5vw,48px)] leading-none font-semibold tracking-[-0.03em]">
            {vehicle.name} model coming soon
          </h1>
          <p className="mb-8 max-w-[520px] font-mono text-sm text-ink-soft">
            The 3D model for this vehicle type is not ready yet. Every other vehicle type is available now.
          </p>
          <BackButton onBack={onBack} />
        </div>
      </main>
    )
  }

  /** Larger vehicles are framed from further back. */
  const view = model.viewScale ?? 1
  const editing = editor?.damageId ? damages.find((d) => d.id === editor.damageId) : undefined

  const openEditor = (state: EditorState) => {
    document.body.style.cursor = 'auto'
    setEditor(state)
  }

  const saveDamage = (damage: Damage) => {
    setDamages((list) => {
      const exists = list.some((d) => d.id === damage.id)
      return exists ? list.map((d) => (d.id === damage.id ? damage : d)) : [...list, damage]
    })
    setEditor(null)
  }

  const deleteDamage = (id: string) => {
    setDamages((list) => list.filter((d) => d.id !== id))
    setEditor(null)
  }

  const total = damages.reduce((sum, d) => sum + Number(d.cost || 0), 0)

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-paper px-4 font-sans text-ink sm:px-10">
      <div className="mx-auto flex min-h-0 w-full max-w-[1080px] flex-1 flex-col py-4 sm:py-8 short:py-2">
        <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-3 short:items-center">
          <div>
            <p className="mb-2 font-mono text-[10px] tracking-[0.2em] text-ink-soft uppercase sm:text-xs short:hidden">
              Step 02 / {vehicle.name}
            </p>
            <h1 className="text-[clamp(26px,min(5vw,6vh),52px)] leading-none font-semibold tracking-[-0.03em]">
              Mark the damage
            </h1>
            <p className="mt-2 max-w-[560px] font-mono text-xs leading-relaxed text-ink-soft sm:text-sm short:hidden">
              Click a panel to record damage on it. Drag to rotate, scroll to zoom.
            </p>
          </div>
          <BackButton onBack={onBack} />
        </header>

        <section
          ref={stageRef}
          aria-label={`3D ${vehicle.name.toLowerCase()}`}
          className="relative my-4 min-h-0 flex-1 overflow-hidden rounded-[2px] border border-ink sm:my-6 short:my-2"
        >
          <div className="pointer-events-none absolute top-3 left-3 z-10 font-mono text-[11px] tracking-wide sm:top-4 sm:left-4">
            <span className="rounded-[2px] border border-ink bg-paper px-2 py-1">
              {hover !== null ? panelName(model, hover) : 'Hover a panel'}
            </span>
          </div>

          <Canvas
            className="absolute! inset-0"
            frameloop="demand"
            dpr={[1, 1.75]}
            gl={{ antialias: true, alpha: true }}
            camera={{ position: [4.5 * view, 1.65 * view, 4.3 * view], fov: 30, near: 0.1, far: 80 }}
          >
            <Framing view={view} fit={fit} />
            <Stage />
            <Suspense fallback={null}>
              <VehicleModel
                def={model}
                onReady={() => setModelReady(true)}
                hover={editor ? null : hover}
                onPanelHover={setHover}
                onPanelClick={(hit) => openEditor({ panel: hit.panel })}
              />
              {damages.map((d) => (
                <DamageMarker
                  key={d.id}
                  point={d.point}
                  normal={d.normal}
                  color={damageColor(d.type)}
                  size={0.14}
                  onClick={() => openEditor({ panel: d.panel, damageId: d.id })}
                />
              ))}
            </Suspense>
            <OrbitControls
              target={[CAMERA.target[0], CAMERA.target[1] * view, CAMERA.target[2]]}
              enablePan={false}
              enableDamping
              minDistance={4 * view}
              maxDistance={MAX_DISTANCE * view * fit}
              minPolarAngle={0.15}
              maxPolarAngle={Math.PI / 2 - 0.08}
            />
          </Canvas>

          {!modelReady && (
            <p className="pointer-events-none absolute inset-0 z-10 grid place-items-center font-mono text-xs text-ink-soft">
              Loading the {vehicle.name.toLowerCase()}…
            </p>
          )}
        </section>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 font-mono text-xs text-ink-soft">
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {[{ label: 'Unset', color: UNSET_COLOR }, ...DAMAGE_TYPES].map((t) => (
              <li key={t.label} className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2.5 rounded-[1px] border border-ink" style={{ background: t.color }} />
                {t.label}
              </li>
            ))}
          </ul>
          <span aria-live="polite">
            {damages.length} damage{damages.length === 1 ? '' : 's'} recorded
            {damages.length > 0 && <> · Total {total.toFixed(2)}</>}
          </span>
        </footer>
      </div>

      {editor && (
        <DamageEditor
          def={model}
          key={editor.damageId ?? `new-${editor.panel}`}
          panel={editor.panel}
          damage={editing}
          others={damages.filter((d) => d.panel === editor.panel && d.id !== editor.damageId)}
          onSave={saveDamage}
          onDelete={deleteDamage}
          onClose={() => setEditor(null)}
        />
      )}
    </main>
  )
}
