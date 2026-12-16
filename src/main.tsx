import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (import.meta.env.PROD) {
  const swAvailable = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const hadController = Boolean(swAvailable && navigator.serviceWorker.controller);
  let swReloadScheduled = false;
  let activeRegistration: ServiceWorkerRegistration | undefined;

  const triggerSwUpdateCheck = () => {
    if (activeRegistration) {
      activeRegistration.update().catch(() => {
        // Ignore transient offline/network update failures
      });
    }
  };

  if (swAvailable) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloadScheduled) return;
      try {
        const inOnlineSession = Boolean(
          window.sessionStorage.getItem('last_donkey_online_session_v1')
        );
        const inActiveTable = Boolean(
          document.querySelector('[data-testid="card-table-viewport"]')
        );
        if (inOnlineSession || inActiveTable) return;
      } catch {
        // Ignore storage/DOM access errors
      }
      swReloadScheduled = true;
      window.location.reload();
    });
  }

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      activeRegistration = registration;
      triggerSwUpdateCheck();
    },
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        triggerSwUpdateCheck();
      }
    });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('lastdonkey:app-resume', triggerSwUpdateCheck);
  }
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      if (registrations.length === 0) return;
      return Promise.all(registrations.map((reg) => reg.unregister())).then(() => {
        if (typeof caches !== 'undefined') {
          return caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))));
        }
      });
    })
    .catch(() => {
      // Ignore cleanup errors in restricted webviews
    });
}

createRoot(document.getElementById('root')!).render(<App />);
