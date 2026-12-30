import { useEffect, useId, useState, type DragEvent } from 'react'
import * as THREE from 'three'
import { DAMAGE_TYPES, damageColor, type Damage, type DamageType } from '../data/damage'
import type { PanelHit } from '../three/VehicleModel'
import type { VehicleDefinition } from '../three/vehicle'
import { panelName } from '../three/vehicle'
import { PanelView } from './PanelView'

type DamageEditorProps = {
  def: VehicleDefinition
  panel: number
  /** Existing damage to edit; omitted when recording new damage. */
  damage?: Damage
  others: Damage[]
  onSave: (damage: Damage) => void
  onDelete?: (id: string) => void
  onClose: () => void
}

function XIcon({ color, className = 'size-4' }: { color: string; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
      <path d="M3 3l10 10M13 3L3 13" stroke="#121212" strokeWidth="5" strokeLinecap="square" />
      <path d="M3 3l10 10M13 3L3 13" stroke={color} strokeWidth="3" strokeLinecap="square" />
    </svg>
  )
}

export function DamageEditor({ def, panel, damage, others, onSave, onDelete, onClose }: DamageEditorProps) {
  const ids = useId()
  const [spot, setSpot] = useState<PanelHit | null>(() =>
    damage
      ? {
          panel: damage.panel,
          point: new THREE.Vector3(...damage.point),
          normal: new THREE.Vector3(...damage.normal),
        }
      : null,
  )
  const [type, setType] = useState<DamageType | null>(damage?.type ?? null)
  const [cost, setCost] = useState(damage?.cost ?? '')
  const [image, setImage] = useState(damage?.image ?? null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const costValid = cost.trim() !== '' && Number.isFinite(Number(cost)) && Number(cost) >= 0
  const canSave = Boolean(spot && type && costValid && image)

  const pickFile = (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return
    // Free the previous preview if it was picked in this session only.
    if (image && image.url !== damage?.image.url) URL.revokeObjectURL(image.url)
    setImage({ url: URL.createObjectURL(file), name: file.name })
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    pickFile(e.dataTransfer.files[0])
  }

  const save = () => {
    if (!spot || !type || !image || !costValid) return
    onSave({
      id: damage?.id ?? crypto.randomUUID(),
      panel,
      point: spot.point.toArray() as [number, number, number],
      normal: spot.normal.toArray() as [number, number, number],
      type,
      cost: cost.trim(),
      image,
    })
  }

  const label = 'mb-2 block font-mono text-[11px] tracking-[0.16em] text-ink-soft uppercase'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-3 backdrop-blur-[2px] sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        className="flex max-h-full w-full max-w-[1040px] flex-col overflow-hidden rounded-[2px] border border-ink bg-paper shadow-[0_20px_60px_rgba(0,0,0,0.25)] wide:h-[min(620px,100%)] wide:flex-row"
      >
        {/* Left: isolated panel */}
        <section className="relative h-[42vh] min-h-[240px] shrink-0 border-b border-ink bg-paper-deep/60 wide:h-auto wide:min-h-0 wide:w-[58%] wide:border-r wide:border-b-0 short:wide:w-1/2">
          <div className="pointer-events-none absolute top-4 left-4 z-10">
            <p className="font-mono text-[10px] tracking-[0.18em] text-ink-soft uppercase">Panel</p>
            <h2 id={`${ids}-title`} className="text-xl font-semibold tracking-[-0.02em]">
              {panelName(def, panel)}
            </h2>
          </div>
          <PanelView def={def} panel={panel} spot={spot} type={type} others={others} onSpot={setSpot} />
          <p className="pointer-events-none absolute right-4 bottom-3 left-4 flex items-center gap-2 font-mono text-[11px] text-ink-soft">
            <XIcon color={damageColor(type)} className="size-3.5" />
            {spot ? 'Spot marked. Click again to move it.' : 'Click on the panel to mark the exact spot.'}
          </p>
        </section>

        {/* Right: details */}
        <section className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5 sm:p-7 short:p-4">
          <p className="font-mono text-[10px] tracking-[0.18em] text-ink-soft uppercase">
            {damage ? 'Edit damage' : 'New damage'}
          </p>
          <h3 className="mb-6 text-2xl font-semibold tracking-[-0.02em] short:mb-3 short:text-xl">Damage details</h3>

          <fieldset className="mb-6 short:mb-4">
            <legend className={label}>Type of damage</legend>
            <div className="grid grid-cols-3 gap-2" role="radiogroup">
              {DAMAGE_TYPES.map((t) => {
                const active = type === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setType(t.id)}
                    className={[
                      'flex flex-col items-start gap-3 rounded-[2px] border border-ink p-3 text-left transition-[background-color,color,box-shadow]',
                      'hover:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-mint)_55%,transparent)]',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                      active ? 'bg-ink text-paper' : 'bg-paper',
                    ].join(' ')}
                  >
                    <XIcon color={t.color} />
                    <span className="text-base font-semibold">{t.label}</span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          <div className="mb-6 short:mb-4">
            <label htmlFor={`${ids}-cost`} className={label}>
              Repair cost
            </label>
            <input
              id={`${ids}-cost`}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="0.00"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              className="w-full rounded-[2px] border border-ink bg-paper px-3 py-3 font-mono text-base outline-none focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-mint)_55%,transparent)]"
            />
          </div>

          <div className="mb-6 short:mb-4">
            <span className={label}>Photo of the damage</span>
            <label
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={[
                'flex cursor-pointer items-center gap-4 rounded-[2px] border border-dashed border-ink p-3 transition-colors focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-mint)_55%,transparent)]',
                dragging ? 'bg-mint/25' : 'bg-paper hover:bg-paper-deep/60',
              ].join(' ')}
            >
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} />
              {image ? (
                <>
                  <img src={image.url} alt="" className="size-16 shrink-0 rounded-[2px] border border-ink object-cover" />
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-sm">{image.name}</span>
                    <span className="font-mono text-xs text-ink-soft">Click or drop to replace</span>
                  </span>
                </>
              ) : (
                <span className="py-4 font-mono text-sm text-ink-soft">Click to upload, or drop an image here</span>
              )}
            </label>
          </div>

          <div className="mt-auto flex flex-wrap items-center justify-end gap-3 border-t border-ink/15 pt-5">
            {damage && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(damage.id)}
                className="mr-auto font-mono text-xs tracking-wide text-ink-soft uppercase underline-offset-4 hover:text-ink hover:underline"
              >
                Delete
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-[2px] border border-ink bg-paper px-5 py-3 font-mono text-sm font-medium tracking-wide uppercase hover:bg-paper-deep"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick={save}
              className="rounded-[2px] border border-ink bg-mint px-6 py-3 font-mono text-sm font-medium tracking-wide text-ink uppercase transition-colors hover:bg-ink hover:text-mint disabled:cursor-not-allowed disabled:border-ink/20 disabled:bg-paper-deep disabled:text-ink/40"
            >
              Save
            </button>
          </div>
          {!canSave && (
            <p className="mt-3 text-right font-mono text-[11px] text-ink-soft">
              {[
                !spot && 'mark the spot',
                !type && 'pick a type',
                !costValid && 'enter the cost',
                !image && 'add a photo',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
