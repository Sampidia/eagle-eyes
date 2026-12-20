import { initFirstRunExperience } from '../firstRunExperience.js';

/** Reveal welcome controls only after restoration and the loading transition. */
export function startApplicationChrome({
  loadingScreen,
  styleManager,
  dataManager,
  signal,
  initializeWelcome = initFirstRunExperience,
  initializeSettings,
}) {
  let disposed = false;
  let firstRun;
  let revealTimer;
  let resolveDelay;
  const minimumDelay = new Promise((resolve) => {
    resolveDelay = resolve;
  });
  const delayTimer = setTimeout(resolveDelay, 1000);
  const revealFirstRun = () => {
    if (disposed || signal.aborted || firstRun) return;
    const search = globalThis.window?.location?.search || '';
    const params =
      typeof URLSearchParams === 'function'
        ? new URLSearchParams(search)
        : null;
    if (params?.has('sponsor_gateway')) {
      void Promise.resolve()
        .then(async () => {
          await styleManager.setContextMode?.('off')?.catch?.(() => {});
          if (typeof styleManager.setMapStack === 'function') {
            await styleManager.setMapStack('photoreal').catch(() => {});
          }
          await styleManager.setNigeriaElectionMode?.(true);
          await dataManager?.setEnabled?.('cctv', true, { origin: 'user' })?.catch?.(() => {});
          styleManager._electionController?.focusActivePollingUnit?.();
        })
        .catch(() => {});
    } else {
      firstRun = initializeWelcome?.({ styleManager, dataManager });
    }
    clearTimeout(revealTimer);
    loadingScreen.removeEventListener('transitionend', revealFirstRun);
  };
  void Promise.all([styleManager.initialRestorePromise, minimumDelay])
    .catch(() => {
      /* Restoration reports its own outcome through the controls. */
    })
    .then(() => {
      if (disposed || signal.aborted) return;
      loadingScreen.classList.add('hidden');
      loadingScreen.addEventListener('transitionend', revealFirstRun, {
        once: true,
      });
      revealTimer = setTimeout(revealFirstRun, 900);
    });
  const keySetup = Promise.resolve(
    signal.aborted ? null : initializeSettings?.({ signal }),
  );
  // Own the pending initializer too; it must not reveal a dialog after abort.
  void keySetup.catch(() =>
    console.error('Provider settings initialization failed'),
  );
  return async () => {
    disposed = true;
    clearTimeout(delayTimer);
    clearTimeout(revealTimer);
    resolveDelay();
    loadingScreen.removeEventListener('transitionend', revealFirstRun);
    firstRun?.destroy();
    (await keySetup.catch(() => null))?.destroy();
  };
}
