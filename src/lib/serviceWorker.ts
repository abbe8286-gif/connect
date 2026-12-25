type Listener = (updateReady: boolean) => void

let waiting: ServiceWorker | null = null
const listeners = new Set<Listener>()

function notify() {
  for (const listener of listeners) listener(waiting !== null)
}

function track(worker: ServiceWorker | null) {
  if (!worker) return
  const check = () => {
    // A new worker that installs while a page is controlled is an update, not the first install.
    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
      waiting = worker
      notify()
    }
  }
  check()
  worker.addEventListener('statechange', check)
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((registration) => {
        track(registration.waiting)
        registration.addEventListener('updatefound', () => track(registration.installing))
        // Check for a new release when the app returns to the foreground.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void registration.update()
        })
      })
      .catch(() => {
        // The app works without the service worker; installability is simply unavailable.
      })
    let reloading = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return
      reloading = true
      window.location.reload()
    })
  })
}

export function onUpdateReady(listener: Listener): () => void {
  listeners.add(listener)
  listener(waiting !== null)
  return () => listeners.delete(listener)
}

/** Activates the waiting worker; the controllerchange handler then reloads the page. */
export function applyUpdate() {
  waiting?.postMessage({ type: 'SKIP_WAITING' })
}
