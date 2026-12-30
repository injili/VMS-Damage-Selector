import { useEffect, useId, useRef } from 'react'
import { MODEL_CREDITS } from '../data/credits'
import { VEHICLE_TYPES } from '../data/vehicles'

type CreditsDialogProps = { onClose: () => void }

/** Who made each 3D model, with links to the model and its licence. */
export default function CreditsDialog({ onClose }: CreditsDialogProps) {
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)

  // Focus the close button while open, Escape closes, and focus goes back where it was afterwards.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [onClose])

  const rows = VEHICLE_TYPES.flatMap((vehicle) => {
    const credit = MODEL_CREDITS[vehicle.id as keyof typeof MODEL_CREDITS]
    return credit ? [{ vehicle, credit }] : []
  })

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-3 backdrop-blur-[2px] sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full w-full max-w-[920px] flex-col overflow-hidden rounded-[2px] border border-ink bg-paper shadow-[0_20px_60px_rgba(0,0,0,0.25)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-ink px-5 py-4 sm:px-6">
          <div>
            <p className="font-mono text-[10px] tracking-[0.2em] text-ink-soft uppercase sm:text-xs">3D models</p>
            <h2 id={titleId} className="mt-1 text-2xl leading-none font-semibold tracking-[-0.02em]">
              Credits
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close credits"
            className="grid size-9 shrink-0 place-items-center rounded-[2px] border border-ink font-mono text-lg leading-none transition-colors hover:bg-ink hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            ×
          </button>
        </header>

        <ul className="min-h-0 flex-1 divide-y divide-ink/15 overflow-y-auto px-5 sm:px-6">
          {rows.map(({ vehicle, credit }) => (
            // Phones: stacked. Wider: vehicle | model, author below. Widest: author and licence at the far right.
            <li
              key={vehicle.id}
              className="grid gap-y-0.5 py-3 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-x-4 md:grid-cols-[170px_minmax(0,1fr)_auto] md:items-baseline"
            >
              <span className="font-mono text-[11px] tracking-[0.12em] text-ink-soft uppercase">{vehicle.name}</span>
              <a
                href={credit.url}
                target="_blank"
                rel="noreferrer"
                className="justify-self-start font-semibold tracking-[-0.01em] underline decoration-ink/30 underline-offset-2 hover:decoration-ink"
              >
                {credit.title}
              </a>
              <p className="font-mono text-xs text-ink-soft sm:col-start-2 md:col-start-3 md:text-right md:whitespace-nowrap">
                by {credit.author} ·{' '}
                <a href={credit.licenseUrl} target="_blank" rel="noreferrer" className="underline decoration-ink/30 underline-offset-2 hover:decoration-ink">
                  {credit.license}
                </a>
              </p>
            </li>
          ))}
        </ul>

        <p className="shrink-0 border-t border-ink/15 px-5 py-3 font-mono text-[11px] leading-relaxed text-ink-soft sm:px-6">
          The models were adapted for this app: badges and number plates removed, paint split into panels, and
          lamps, windows and wheels given a shared look.
        </p>
      </div>
    </div>
  )
}
