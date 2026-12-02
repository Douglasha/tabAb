// Ticker leve executado no Offscreen Document apenas enquanto houver
// pelo menos uma janela com slideshow ativo.
const TICK_INTERVAL_MS = 1000;

setInterval(() => {
  chrome.runtime.sendMessage({ type: 'TICK' }).catch(() => {
    // Ignora erro transitório caso o service worker esteja reiniciando.
  });
}, TICK_INTERVAL_MS);
