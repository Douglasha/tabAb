// TabAb Slideshow — Detector de Interação do Usuário (all_frames: true)
// Detecta interações reais (isTrusted) inclusive dentro de iframes (Power BI, Grafana, Looker, etc.)
// e exibe um indicador discreto no frame principal quando o slideshow está pausado.

(() => {
  if (window.__tabAbSlideshowInitialized) return;
  window.__tabAbSlideshowInitialized = true;

  const IS_TOP_FRAME = window === window.top;
  const THROTTLE_MS = 900;
  const MOVE_THRESHOLD_PX = 10;

  let lastSentAt = 0;
  let lastPointerX = null;
  let lastPointerY = null;
  let pillHost = null;
  let pillTextEl = null;

  function isEventInsidePill(event) {
    if (!pillHost) return false;
    if (event.target === pillHost) return true;
    if (typeof event.composedPath === 'function') {
      return event.composedPath().includes(pillHost);
    }
    return false;
  }

  function notifyInteraction(kind) {
    if (document.visibilityState !== 'visible') return;

    const now = Date.now();
    if (now - lastSentAt < THROTTLE_MS) return;
    lastSentAt = now;

    try {
      chrome.runtime.sendMessage({ type: 'USER_INTERACTION', kind }).catch(() => {});
    } catch {
      // Contexto da extensão pode ter sido recarregado
    }
  }

  function onDirectInteraction(event) {
    if (!event.isTrusted) return;
    if (isEventInsidePill(event)) return;
    notifyInteraction(event.type);
  }

  function onPointerMove(event) {
    if (!event.isTrusted) return;
    if (isEventInsidePill(event)) return;

    const x = event.clientX;
    const y = event.clientY;
    if (lastPointerX === null || lastPointerY === null) {
      lastPointerX = x;
      lastPointerY = y;
      return;
    }

    const dx = x - lastPointerX;
    const dy = y - lastPointerY;
    if (dx * dx + dy * dy >= MOVE_THRESHOLD_PX * MOVE_THRESHOLD_PX) {
      lastPointerX = x;
      lastPointerY = y;
      notifyInteraction('mousemove');
    }
  }

  // Listeners passivos com capture=true para captar interações antes que o site dê stopPropagation
  const directEvents = ['pointerdown', 'mousedown', 'click', 'keydown', 'input', 'wheel', 'touchstart'];
  for (const evt of directEvents) {
    window.addEventListener(evt, onDirectInteraction, { capture: true, passive: true });
  }
  window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });

  // ==================== Indicador Discreto (Somente Top Frame) ====================

  function ensurePill() {
    if (!IS_TOP_FRAME) return null;
    if (pillHost && document.documentElement.contains(pillHost)) return pillHost;

    pillHost = document.createElement('div');
    pillHost.id = 'tabab-slideshow-pause-pill';
    pillHost.style.all = 'initial';
    pillHost.style.position = 'fixed';
    pillHost.style.right = '16px';
    pillHost.style.bottom = '16px';
    pillHost.style.zIndex = '2147483647';
    pillHost.style.pointerEvents = 'auto';

    const shadow = pillHost.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        .pill {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 8px 12px 8px 14px;
          border-radius: 999px;
          background: rgba(15, 23, 42, 0.92);
          color: #f8fafc;
          border: 1px solid rgba(245, 158, 11, 0.55);
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 12px;
          line-height: 1.2;
          backdrop-filter: blur(8px);
          user-select: none;
          animation: fadeIn 0.18s ease-out;
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #f59e0b;
          box-shadow: 0 0 8px rgba(245, 158, 11, 0.8);
          flex-shrink: 0;
        }
        .text {
          white-space: nowrap;
          font-weight: 500;
        }
        .btn {
          appearance: none;
          border: none;
          border-radius: 999px;
          padding: 4px 10px;
          background: #10b981;
          color: #052e16;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s ease, transform 0.1s ease;
        }
        .btn:hover {
          background: #34d399;
        }
        .btn:active {
          transform: scale(0.96);
        }
      </style>
      <div class="pill" role="status" aria-live="polite">
        <span class="dot"></span>
        <span class="text">Slideshow pausado</span>
        <button class="btn" type="button" title="Retomar alternância imediatamente">Retomar</button>
      </div>
    `;

    pillTextEl = shadow.querySelector('.text');
    const resumeBtn = shadow.querySelector('.btn');
    resumeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hidePill();
      try {
        chrome.runtime.sendMessage({ type: 'RESUME_FROM_CONTENT' }).catch(() => {});
      } catch {
        // Ignora
      }
    });

    (document.body || document.documentElement).appendChild(pillHost);
    return pillHost;
  }

  function showPill(remainingSeconds) {
    if (!IS_TOP_FRAME) return;
    ensurePill();
    if (pillTextEl) {
      pillTextEl.textContent = `Slideshow pausado • retoma em ${remainingSeconds}s`;
    }
  }

  function hidePill() {
    if (!IS_TOP_FRAME) return;
    if (pillHost) {
      pillHost.remove();
      pillHost = null;
      pillTextEl = null;
    }
  }

  if (IS_TOP_FRAME) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!message || !message.type) return;
      if (message.type === 'SHOW_PAUSE_PILL') {
        showPill(message.remainingSeconds ?? 0);
      } else if (message.type === 'HIDE_PAUSE_PILL') {
        hidePill();
      }
    });
  }
})();
