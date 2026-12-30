import { lazy, Suspense, useEffect, useState } from 'react'
import { VEHICLE_TYPES } from './data/vehicles'
import Home from './pages/Home'

// The 3D page pulls in three.js, so it is only downloaded when needed.
const Inspect = lazy(() => import('./pages/Inspect'))

type Route = { page: 'home' } | { page: 'inspect'; vehicleId: string }

function readRoute(): Route {
  const match = window.location.hash.match(/^#\/inspect\/([\w-]+)$/)
  if (match && VEHICLE_TYPES.some((v) => v.id === match[1])) {
    return { page: 'inspect', vehicleId: match[1] }
  }
  return { page: 'home' }
}

function App() {
  const [route, setRoute] = useState<Route>(readRoute)
  const [lastVehicleId, setLastVehicleId] = useState<string | null>(null)

  useEffect(() => {
    const onHashChange = () => setRoute(readRoute())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  if (route.page === 'inspect') {
    const vehicle = VEHICLE_TYPES.find((v) => v.id === route.vehicleId)!
    return (
      <Suspense
        fallback={
          <main className="grid h-dvh place-items-center bg-paper font-mono text-sm text-ink-soft">
            Loading 3D model…
          </main>
        }
      >
        <Inspect
          vehicle={vehicle}
          onBack={() => {
            setLastVehicleId(vehicle.id)
            window.location.hash = '#/'
          }}
        />
      </Suspense>
    )
  }

  return (
    <Home
      initialSelectedId={lastVehicleId}
      onContinue={(vehicle) => {
        window.location.hash = `#/inspect/${vehicle.id}`
      }}
    />
  )
}

export default App
