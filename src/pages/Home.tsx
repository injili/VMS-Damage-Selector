import { useState } from 'react'
import CreditsDialog from '../components/CreditsDialog'
import { VEHICLE_TYPES, type VehicleType } from '../data/vehicles'

type HomeProps = {
  initialSelectedId?: string | null
  onContinue: (vehicle: VehicleType) => void
}

export default function Home({ initialSelectedId = null, onContinue }: HomeProps) {
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId)
  const selected = VEHICLE_TYPES.find((v) => v.id === selectedId) ?? null
  const [showCredits, setShowCredits] = useState(false)

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-paper px-4 font-sans text-ink sm:px-10">
      {/* justify-evenly: equal space above the title, between sections, and below Continue. */}
      <div className="mx-auto flex min-h-0 w-full max-w-[1080px] flex-1 flex-col justify-evenly">
        <header className="shrink-0">
          {/* Hidden on short screens so the 3x3 grid always fits. */}
          <p
            className="mb-2 font-mono text-[10px] tracking-[0.2em] text-ink-soft uppercase sm:mb-3 sm:text-xs [@media(max-height:560px)]:hidden"
          >
            Step 01 / Vehicle type
          </p>
          <h1 className="text-[clamp(28px,min(6vw,7vh),64px)] leading-none font-semibold tracking-[-0.03em]">
            Vehicle Damages
          </h1>
          <p className="mt-2 max-w-[560px] font-mono text-xs leading-relaxed text-ink-soft sm:mt-4 sm:text-sm">
            Select the type of vehicle you are reporting damage for, then press
            Continue.
          </p>
        </header>

        <div className="flex shrink-0 items-center">
        <div
          role="radiogroup"
          aria-label="Vehicle type"
          className="grid w-full grid-cols-3 grid-rows-[repeat(3,minmax(clamp(60px,15vh,136px),auto))] gap-2 sm:gap-3"
        >
          {VEHICLE_TYPES.map((vehicle, index) => {
            const isSelected = vehicle.id === selectedId
            return (
              <button
                key={vehicle.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setSelectedId(vehicle.id)}
                className={[
                  'flex min-h-0 min-w-0 flex-col justify-between overflow-hidden rounded-[2px] border border-ink p-2 text-left min-[360px]:p-2.5 transition-[background-color,color,box-shadow] sm:p-4',
                  'hover:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-mint)_55%,transparent)]',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                  isSelected ? 'bg-ink text-paper' : 'bg-paper',
                ].join(' ')}
              >
                <div className="flex w-full items-start justify-between font-mono text-[10px] sm:text-xs">
                  <span className={isSelected ? 'text-mint' : 'text-ink-soft'}>
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span
                    aria-hidden="true"
                    className={[
                      'size-3 rounded-[1px] border sm:size-3.5',
                      isSelected ? 'border-mint bg-mint' : 'border-ink',
                    ].join(' ')}
                  />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[clamp(12px,min(2.4vw,3vh),24px)] leading-tight font-semibold tracking-[-0.02em] break-words min-[360px]:text-[clamp(13px,min(2.4vw,3vh),24px)]">
                    {vehicle.name}
                    {vehicle.alias && (
                      <span
                        className={`hidden sm:inline ${isSelected ? 'text-paper/50' : 'text-ink-soft/70'}`}
                      >
                        {' '}({vehicle.alias})
                      </span>
                    )}
                  </h2>
                  <p
                    className={[
                      'mt-1 font-mono text-[9px] leading-snug min-[400px]:text-[10px] sm:mt-1.5 sm:text-[12px] lg:text-[13px]',
                      'short:hidden',
                      isSelected ? 'text-paper/70' : 'text-ink-soft',
                    ].join(' ')}
                  >
                    {vehicle.description}
                  </p>
                </div>
              </button>
            )
          })}
        </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setShowCredits(true)}
            aria-haspopup="dialog"
            className="font-mono text-xs text-ink-soft transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
          >
            Credits
          </button>
          <div className="flex items-center gap-4">
            <span className="hidden font-mono text-xs text-ink-soft sm:inline" aria-live="polite">
              {selected ? `Selected: ${selected.name}` : 'No vehicle selected'}
            </span>
            <button
              type="button"
              disabled={!selected}
              onClick={() => selected && onContinue(selected)}
              className="inline-flex items-center gap-3 rounded-[2px] border border-ink bg-mint px-5 py-3 font-mono text-sm font-medium tracking-wide text-ink uppercase transition-colors hover:bg-ink hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:border-ink/20 disabled:bg-paper-deep disabled:text-ink/40 sm:px-7 sm:py-4"
            >
              Continue
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </div>
      {showCredits && <CreditsDialog onClose={() => setShowCredits(false)} />}
    </main>
  )
}
