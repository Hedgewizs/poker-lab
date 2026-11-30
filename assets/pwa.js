(() => {
  if (!('serviceWorker' in navigator)) return;
  const worker = new URL('../sw.js', document.currentScript.src);
  const indicator = document.getElementById('offline-status');
  const showReady = () => {
    if (indicator && navigator.serviceWorker.controller) {
      if (indicator.dataset.ready) indicator.textContent = indicator.dataset.ready;
      indicator.hidden = false;
    }
  };
  navigator.serviceWorker.addEventListener('controllerchange', showReady);
  navigator.serviceWorker.register(worker).then(showReady).catch(() => {
    if (indicator?.dataset.unavailable) indicator.textContent = indicator.dataset.unavailable;
  });
})();
