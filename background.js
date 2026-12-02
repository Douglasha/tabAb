// TabAb Slideshow — Background Service Worker (Manifest V3)
// Gerencia slideshows independentes por janela, atualização em segundo plano,
// pausa inteligente por interação do usuário e ícones por janela.

const OFFSCREEN_URL = 'offscreen.html';
const HEARTBEAT_ALARM = 'tabab-slideshow-heartbeat';

const DEFAULT_SETTINGS = {
  intervalSeconds: 15,
  refreshMode: 'before',          // 'off' | 'before' | 'after'
  preRefreshLeadSeconds: 5,
  pauseOnInteraction: true,
  pauseOnManualTabSwitch: true,
  inactivityResumeSeconds: 30,
  showPauseIndicator: true,
  skipPinnedTabs: false,
  reloadSingleTab: true,
  autoStartOnLaunch: false,
  directClickToggle: false,
  showCountdownBadge: true
};

const ICON_PATHS = {
  off: {
    16: 'icons/icon-off-16.png',
    32: 'icons/icon-off-32.png',
    48: 'icons/icon-off-48.png',
    128: 'icons/icon-off-128.png'
  },
  on: {
    16: 'icons/icon-on-16.png',
    32: 'icons/icon-on-32.png',
    48: 'icons/icon-on-48.png',
    128: 'icons/icon-on-128.png'
  },
  paused: {
    16: 'icons/icon-paused-16.png',
    32: 'icons/icon-paused-32.png',
    48: 'icons/icon-paused-48.png',
    128: 'icons/icon-paused-128.png'
  }
};

// Estado em memória sincronizado com chrome.storage.session / local
let globalSettings = { ...DEFAULT_SETTINGS };
let windowStates = {}; // { [windowId]: WindowState }
let initPromise = null;
let isTickRunning = false;
let creatingOffscreen = null;

// Rastreia trocas de aba feitas pela própria extensão para não confundir com troca manual
const internalSwitchTabs = new Map(); // windowId -> { tabId, at }

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeSettings(raw = {}) {
  const intervalSeconds = clampNumber(raw.intervalSeconds, 3, 3600, DEFAULT_SETTINGS.intervalSeconds);
  const preRefreshLeadSeconds = clampNumber(raw.preRefreshLeadSeconds, 2, 60, DEFAULT_SETTINGS.preRefreshLeadSeconds);
  const inactivityResumeSeconds = clampNumber(raw.inactivityResumeSeconds, 5, 600, DEFAULT_SETTINGS.inactivityResumeSeconds);
  const refreshMode = ['off', 'before', 'after'].includes(raw.refreshMode)
    ? raw.refreshMode
    : DEFAULT_SETTINGS.refreshMode;

  return {
    intervalSeconds,
    refreshMode,
    preRefreshLeadSeconds,
    pauseOnInteraction: typeof raw.pauseOnInteraction === 'boolean' ? raw.pauseOnInteraction : DEFAULT_SETTINGS.pauseOnInteraction,
    pauseOnManualTabSwitch: typeof raw.pauseOnManualTabSwitch === 'boolean' ? raw.pauseOnManualTabSwitch : DEFAULT_SETTINGS.pauseOnManualTabSwitch,
    inactivityResumeSeconds,
    showPauseIndicator: typeof raw.showPauseIndicator === 'boolean' ? raw.showPauseIndicator : DEFAULT_SETTINGS.showPauseIndicator,
    skipPinnedTabs: typeof raw.skipPinnedTabs === 'boolean' ? raw.skipPinnedTabs : DEFAULT_SETTINGS.skipPinnedTabs,
    reloadSingleTab: typeof raw.reloadSingleTab === 'boolean' ? raw.reloadSingleTab : DEFAULT_SETTINGS.reloadSingleTab,
    autoStartOnLaunch: typeof raw.autoStartOnLaunch === 'boolean' ? raw.autoStartOnLaunch : DEFAULT_SETTINGS.autoStartOnLaunch,
    directClickToggle: typeof raw.directClickToggle === 'boolean' ? raw.directClickToggle : DEFAULT_SETTINGS.directClickToggle,
    showCountdownBadge: typeof raw.showCountdownBadge === 'boolean' ? raw.showCountdownBadge : DEFAULT_SETTINGS.showCountdownBadge
  };
}

function buildDefaultWindowState(windowId, overrides = {}) {
  const base = {
    windowId,
    active: false,
    intervalSeconds: globalSettings.intervalSeconds,
    refreshMode: globalSettings.refreshMode,
    preRefreshLeadSeconds: globalSettings.preRefreshLeadSeconds,
    pauseOnInteraction: globalSettings.pauseOnInteraction,
    pauseOnManualTabSwitch: globalSettings.pauseOnManualTabSwitch,
    inactivityResumeSeconds: globalSettings.inactivityResumeSeconds,
    showPauseIndicator: globalSettings.showPauseIndicator,
    skipPinnedTabs: globalSettings.skipPinnedTabs,
    reloadSingleTab: globalSettings.reloadSingleTab,
    nextSwitchAt: 0,
    pausedUntil: 0,
    pausedReason: '',
    preRefreshedTabId: null,
    lastInteractionAt: 0
  };
  return { ...base, ...overrides, windowId };
}

async function ensureInitialized() {
  if (!initPromise) {
    initPromise = (async () => {
      const localData = await chrome.storage.local.get(['globalSettings']);
      if (localData.globalSettings) {
        globalSettings = sanitizeSettings(localData.globalSettings);
      } else {
        globalSettings = { ...DEFAULT_SETTINGS };
        await chrome.storage.local.set({ globalSettings });
      }

      const sessionData = await chrome.storage.session.get(['windowStates']);
      if (sessionData.windowStates && typeof sessionData.windowStates === 'object') {
        windowStates = sessionData.windowStates;
      } else {
        windowStates = {};
      }

      await applyPopupMode();
    })();
  }
  return initPromise;
}

async function persistWindowStates() {
  await chrome.storage.session.set({ windowStates });
}

async function persistGlobalSettings() {
  await chrome.storage.local.set({ globalSettings });
}

async function applyPopupMode() {
  const popup = globalSettings.directClickToggle ? '' : 'popup.html';
  try {
    await chrome.action.setPopup({ popup });
  } catch {
    // Ignora caso não suportado em contexto específico
  }
}

function isReloadableUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('file://');
}

function isInjectableUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

function formatBadgeCountdown(remainingMs) {
  const secs = Math.max(0, Math.ceil(remainingMs / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.ceil(secs / 60);
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h`;
}

function getWindowVisualState(state, now = Date.now()) {
  if (!state || !state.active) {
    return {
      mode: 'off',
      icon: ICON_PATHS.off,
      badgeText: '',
      badgeColor: '#475569',
      title: 'TabAb Slideshow — Parado nesta janela'
    };
  }

  if (state.pausedUntil && state.pausedUntil > now) {
    const remSec = Math.max(1, Math.ceil((state.pausedUntil - now) / 1000));
    return {
      mode: 'paused',
      icon: ICON_PATHS.paused,
      badgeText: '||',
      badgeColor: '#d97706',
      title: `TabAb Slideshow — Pausado por interação (retoma em ${remSec}s)`
    };
  }

  const remMs = Math.max(0, (state.nextSwitchAt || now) - now);
  const badgeText = globalSettings.showCountdownBadge ? formatBadgeCountdown(remMs) : 'ON';
  const remSec = Math.max(0, Math.ceil(remMs / 1000));
  return {
    mode: 'on',
    icon: ICON_PATHS.on,
    badgeText,
    badgeColor: '#059669',
    title: `TabAb Slideshow — Ativo (${state.intervalSeconds}s • próxima em ${remSec}s)`
  };
}

async function applyVisualStateToTab(tabId, visual) {
  try {
    await Promise.all([
      chrome.action.setIcon({ tabId, path: visual.icon }),
      chrome.action.setBadgeText({ tabId, text: visual.badgeText }),
      chrome.action.setBadgeBackgroundColor({ tabId, color: visual.badgeColor }),
      chrome.action.setTitle({ tabId, title: visual.title })
    ]);
  } catch {
    // Aba pode ter sido fechada entre a consulta e a atualização
  }
}

async function updateWindowVisuals(windowId, now = Date.now()) {
  const state = windowStates[String(windowId)];
  const visual = getWindowVisualState(state, now);
  try {
    const tabs = await chrome.tabs.query({ windowId });
    await Promise.all(tabs.map((t) => (t.id != null ? applyVisualStateToTab(t.id, visual) : Promise.resolve())));
  } catch {
    // Janela já fechada
  }
}

async function syncAllWindowsVisuals() {
  try {
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    const now = Date.now();
    await Promise.all(windows.map((w) => (w.id != null ? updateWindowVisuals(w.id, now) : Promise.resolve())));
  } catch {
    // Ignora erro transitório
  }
}

async function sendTabMessageSafe(tabId, payload) {
  if (tabId == null) return;
  try {
    await chrome.tabs.sendMessage(tabId, payload);
  } catch {
    // Aba sem content script (ex: chrome://, PDF ou ainda carregando)
  }
}

async function hidePausePillInWindow(windowId) {
  try {
    const tabs = await chrome.tabs.query({ windowId });
    await Promise.all(tabs.map((t) => sendTabMessageSafe(t.id, { type: 'HIDE_PAUSE_PILL' })));
  } catch {
    // Janela fechada
  }
}

async function showPausePillOnActiveTab(windowId, remainingSeconds, reason) {
  try {
    const [activeTab] = await chrome.tabs.query({ windowId, active: true });
    if (activeTab && activeTab.id != null) {
      await sendTabMessageSafe(activeTab.id, {
        type: 'SHOW_PAUSE_PILL',
        remainingSeconds,
        reason
      });
    }
  } catch {
    // Ignora
  }
}

async function injectContentScriptIntoWindow(windowId) {
  try {
    const tabs = await chrome.tabs.query({ windowId });
    await Promise.all(
      tabs
        .filter((t) => t.id != null && isInjectableUrl(t.url))
        .map((t) =>
          chrome.scripting
            .executeScript({
              target: { tabId: t.id, allFrames: true },
              files: ['content.js']
            })
            .catch(() => {})
        )
    );
  } catch {
    // Ignora erro de permissão ou janela fechada
  }
}

function hasAnyActiveWindow() {
  return Object.values(windowStates).some((s) => s && s.active);
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen) return;

  try {
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
      });
      if (contexts.length > 0) return;
    }

    if (creatingOffscreen) {
      await creatingOffscreen;
      return;
    }

    creatingOffscreen = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ['WORKERS'],
      justification: 'Executar temporizador de 1 segundo para alternância confiável de abas em slideshow.'
    });
    await creatingOffscreen;
  } catch (err) {
    // Caso já exista ou não seja suportado, o alarme de fallback mantém funcionando
    const msg = String(err || '');
    if (!msg.includes('Only a single offscreen document')) {
      console.warn('[TabAb] Offscreen indisponível, usando fallback de alarms:', msg);
    }
  } finally {
    creatingOffscreen = null;
  }
}

async function closeOffscreenDocumentIfOpen() {
  if (!chrome.offscreen) return;
  try {
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
      });
      if (contexts.length === 0) return;
    }
    await chrome.offscreen.closeDocument();
  } catch {
    // Já fechado
  }
}

async function syncTicker() {
  if (hasAnyActiveWindow()) {
    await ensureOffscreenDocument();
    await chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
  } else {
    await closeOffscreenDocumentIfOpen();
    await chrome.alarms.clear(HEARTBEAT_ALARM);
  }
}

async function getEligibleTabs(windowId, skipPinnedTabs) {
  const tabs = await chrome.tabs.query({ windowId });
  tabs.sort((a, b) => a.index - b.index);
  const eligible = skipPinnedTabs ? tabs.filter((t) => !t.pinned) : tabs;
  return { allTabs: tabs, eligibleTabs: eligible };
}

function pickNextTab(allTabs, eligibleTabs) {
  if (eligibleTabs.length === 0) return { currentTab: null, nextTab: null };
  const activeTab = allTabs.find((t) => t.active) || null;
  if (eligibleTabs.length === 1) {
    return { currentTab: activeTab, nextTab: eligibleTabs[0] };
  }
  const idx = activeTab ? eligibleTabs.findIndex((t) => t.id === activeTab.id) : -1;
  const nextIdx = idx === -1 ? 0 : (idx + 1) % eligibleTabs.length;
  return { currentTab: activeTab, nextTab: eligibleTabs[nextIdx] };
}

async function startWindowSlideshow(windowId, partialConfig = {}) {
  await ensureInitialized();
  const key = String(windowId);
  const existing = windowStates[key] || buildDefaultWindowState(windowId);
  const merged = {
    ...existing,
    ...partialConfig,
    windowId,
    active: true,
    pausedUntil: 0,
    pausedReason: '',
    preRefreshedTabId: null
  };

  merged.intervalSeconds = clampNumber(merged.intervalSeconds, 3, 3600, globalSettings.intervalSeconds);
  merged.preRefreshLeadSeconds = clampNumber(merged.preRefreshLeadSeconds, 2, 60, globalSettings.preRefreshLeadSeconds);
  merged.inactivityResumeSeconds = clampNumber(merged.inactivityResumeSeconds, 5, 600, globalSettings.inactivityResumeSeconds);
  merged.nextSwitchAt = Date.now() + merged.intervalSeconds * 1000;

  windowStates[key] = merged;
  await persistWindowStates();
  await syncTicker();
  await hidePausePillInWindow(windowId);
  await updateWindowVisuals(windowId);

  // Garante que abas já abertas antes da instalação recebam o detector de interação
  if (merged.pauseOnInteraction) {
    injectContentScriptIntoWindow(windowId);
  }

  return merged;
}

async function stopWindowSlideshow(windowId) {
  await ensureInitialized();
  const key = String(windowId);
  if (windowStates[key]) {
    windowStates[key] = {
      ...windowStates[key],
      active: false,
      pausedUntil: 0,
      pausedReason: '',
      preRefreshedTabId: null,
      nextSwitchAt: 0
    };
    await persistWindowStates();
  }
  await syncTicker();
  await hidePausePillInWindow(windowId);
  await updateWindowVisuals(windowId);
  return windowStates[key] || buildDefaultWindowState(windowId);
}

async function stopAllSlideshows() {
  await ensureInitialized();
  const keys = Object.keys(windowStates);
  for (const key of keys) {
    const winId = windowStates[key].windowId;
    windowStates[key] = {
      ...windowStates[key],
      active: false,
      pausedUntil: 0,
      pausedReason: '',
      preRefreshedTabId: null,
      nextSwitchAt: 0
    };
    await hidePausePillInWindow(winId);
    await updateWindowVisuals(winId);
  }
  await persistWindowStates();
  await syncTicker();
}

async function toggleWindowSlideshow(windowId) {
  await ensureInitialized();
  const state = windowStates[String(windowId)];
  if (state && state.active) {
    return stopWindowSlideshow(windowId);
  }
  return startWindowSlideshow(windowId);
}

async function resumeWindowImmediately(windowId) {
  await ensureInitialized();
  const key = String(windowId);
  const state = windowStates[key];
  if (!state || !state.active) return state || null;

  state.pausedUntil = 0;
  state.pausedReason = '';
  state.preRefreshedTabId = null;
  state.nextSwitchAt = Date.now() + state.intervalSeconds * 1000;

  await persistWindowStates();
  await hidePausePillInWindow(windowId);
  await updateWindowVisuals(windowId);
  return state;
}

async function pauseWindowByInteraction(windowId, reason = 'interaction', tabId = null) {
  await ensureInitialized();
  const key = String(windowId);
  const state = windowStates[key];
  if (!state || !state.active || !state.pauseOnInteraction) return;
  if (reason === 'manual_tab' && !state.pauseOnManualTabSwitch) return;

  const now = Date.now();
  const wasPaused = state.pausedUntil > now;
  state.pausedUntil = now + state.inactivityResumeSeconds * 1000;
  state.pausedReason = reason;
  state.lastInteractionAt = now;
  state.preRefreshedTabId = null;

  await persistWindowStates();

  if (!wasPaused) {
    await updateWindowVisuals(windowId, now);
  }

  if (state.showPauseIndicator) {
    if (tabId != null) {
      await sendTabMessageSafe(tabId, {
        type: 'SHOW_PAUSE_PILL',
        remainingSeconds: state.inactivityResumeSeconds,
        reason
      });
    } else {
      await showPausePillOnActiveTab(windowId, state.inactivityResumeSeconds, reason);
    }
  }
}

async function updateWindowConfig(windowId, partialConfig) {
  await ensureInitialized();
  const key = String(windowId);
  const existing = windowStates[key] || buildDefaultWindowState(windowId);
  const prevInterval = existing.intervalSeconds;

  const updated = {
    ...existing,
    ...partialConfig,
    windowId
  };

  updated.intervalSeconds = clampNumber(updated.intervalSeconds, 3, 3600, globalSettings.intervalSeconds);
  updated.preRefreshLeadSeconds = clampNumber(updated.preRefreshLeadSeconds, 2, 60, globalSettings.preRefreshLeadSeconds);
  updated.inactivityResumeSeconds = clampNumber(updated.inactivityResumeSeconds, 5, 600, globalSettings.inactivityResumeSeconds);
  if (!['off', 'before', 'after'].includes(updated.refreshMode)) {
    updated.refreshMode = globalSettings.refreshMode;
  }

  // Se o intervalo mudou enquanto ativo e não pausado, ajusta o próximo ciclo proporcionalmente
  if (updated.active && prevInterval !== updated.intervalSeconds) {
    const now = Date.now();
    const maxNext = now + updated.intervalSeconds * 1000;
    if (!updated.nextSwitchAt || updated.nextSwitchAt > maxNext) {
      updated.nextSwitchAt = maxNext;
    }
    updated.preRefreshedTabId = null;
  }

  if (!updated.pauseOnInteraction && updated.pausedUntil > 0) {
    updated.pausedUntil = 0;
    updated.pausedReason = '';
    await hidePausePillInWindow(windowId);
  } else if (!updated.showPauseIndicator) {
    await hidePausePillInWindow(windowId);
  }

  windowStates[key] = updated;
  await persistWindowStates();

  if (updated.active && updated.pauseOnInteraction) {
    injectContentScriptIntoWindow(windowId);
  }

  await updateWindowVisuals(windowId);
  return updated;
}

async function advanceWindowTab(state) {
  const { allTabs, eligibleTabs } = await getEligibleTabs(state.windowId, state.skipPinnedTabs);
  const now = Date.now();

  if (eligibleTabs.length === 0) {
    state.nextSwitchAt = now + state.intervalSeconds * 1000;
    state.preRefreshedTabId = null;
    return;
  }

  if (eligibleTabs.length === 1) {
    const onlyTab = eligibleTabs[0];
    if (state.refreshMode !== 'off' && state.reloadSingleTab && isReloadableUrl(onlyTab.url)) {
      chrome.tabs.reload(onlyTab.id).catch(() => {});
    }
    state.nextSwitchAt = now + state.intervalSeconds * 1000;
    state.preRefreshedTabId = null;
    return;
  }

  const { currentTab, nextTab } = pickNextTab(allTabs, eligibleTabs);
  if (!nextTab || nextTab.id == null) {
    state.nextSwitchAt = now + state.intervalSeconds * 1000;
    state.preRefreshedTabId = null;
    return;
  }

  // Marca que a próxima ativação de aba foi originada pela extensão
  internalSwitchTabs.set(state.windowId, { tabId: nextTab.id, at: now });

  try {
    await chrome.tabs.update(nextTab.id, { active: true });
  } catch {
    internalSwitchTabs.delete(state.windowId);
    state.nextSwitchAt = now + state.intervalSeconds * 1000;
    state.preRefreshedTabId = null;
    return;
  }

  // Se o modo for 'after', recarrega em segundo plano a aba que acabou de sair de foco
  if (
    state.refreshMode === 'after' &&
    currentTab &&
    currentTab.id != null &&
    currentTab.id !== nextTab.id &&
    isReloadableUrl(currentTab.url)
  ) {
    chrome.tabs.reload(currentTab.id).catch(() => {});
  }

  state.nextSwitchAt = Date.now() + state.intervalSeconds * 1000;
  state.preRefreshedTabId = null;
}

async function processTick() {
  if (isTickRunning) return;
  isTickRunning = true;

  try {
    await ensureInitialized();
    const now = Date.now();
    let changed = false;

    const entries = Object.entries(windowStates);
    for (const [key, state] of entries) {
      if (!state || !state.active) continue;

      // Verifica se a janela ainda existe
      let allTabs;
      let eligibleTabs;
      try {
        const res = await getEligibleTabs(state.windowId, state.skipPinnedTabs);
        allTabs = res.allTabs;
        eligibleTabs = res.eligibleTabs;
      } catch {
        delete windowStates[key];
        changed = true;
        continue;
      }

      // 1) Janela pausada por interação do usuário
      if (state.pausedUntil && state.pausedUntil > now) {
        const remSec = Math.max(1, Math.ceil((state.pausedUntil - now) / 1000));
        await updateWindowVisuals(state.windowId, now);
        if (state.showPauseIndicator) {
          await showPausePillOnActiveTab(state.windowId, remSec, state.pausedReason);
        }
        continue;
      }

      // 2) Pausa por interação acabou de expirar -> retoma automaticamente
      if (state.pausedUntil && state.pausedUntil <= now) {
        state.pausedUntil = 0;
        state.pausedReason = '';
        state.preRefreshedTabId = null;
        state.nextSwitchAt = now + state.intervalSeconds * 1000;
        changed = true;
        await hidePausePillInWindow(state.windowId);
        await updateWindowVisuals(state.windowId, now);
        continue;
      }

      // 3) Slideshow ativo normalmente
      if (!state.nextSwitchAt) {
        state.nextSwitchAt = now + state.intervalSeconds * 1000;
        changed = true;
      }

      const remainingMs = state.nextSwitchAt - now;

      // Pré-atualização em segundo plano antes de exibir a próxima aba
      if (state.refreshMode === 'before' && eligibleTabs.length >= 2) {
        const leadSec = Math.min(state.preRefreshLeadSeconds, Math.max(1, state.intervalSeconds - 1));
        const leadMs = leadSec * 1000;

        if (remainingMs > 0 && remainingMs <= leadMs) {
          const { currentTab, nextTab } = pickNextTab(allTabs, eligibleTabs);
          if (
            nextTab &&
            nextTab.id != null &&
            (!currentTab || nextTab.id !== currentTab.id) &&
            state.preRefreshedTabId !== nextTab.id &&
            isReloadableUrl(nextTab.url)
          ) {
            state.preRefreshedTabId = nextTab.id;
            changed = true;
            chrome.tabs.reload(nextTab.id).catch(() => {});
          }
        }
      }

      // Hora de alternar para a próxima aba
      if (remainingMs <= 0) {
        await advanceWindowTab(state);
        changed = true;
      }

      await updateWindowVisuals(state.windowId, Date.now());
    }

    if (changed) {
      await persistWindowStates();
      await syncTicker();
    }
  } finally {
    isTickRunning = false;
  }
}

async function getWindowsSnapshot() {
  await ensureInitialized();
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
  const now = Date.now();

  return windows.map((win, idx) => {
    const key = String(win.id);
    const state = windowStates[key] || buildDefaultWindowState(win.id);
    const activeTab = (win.tabs || []).find((t) => t.active);
    const isPaused = Boolean(state.active && state.pausedUntil && state.pausedUntil > now);
    const remainingSwitchSeconds = state.active && !isPaused
      ? Math.max(0, Math.ceil(((state.nextSwitchAt || now) - now) / 1000))
      : 0;
    const remainingPauseSeconds = isPaused
      ? Math.max(0, Math.ceil((state.pausedUntil - now) / 1000))
      : 0;

    return {
      windowId: win.id,
      index: idx + 1,
      focused: win.focused,
      tabCount: (win.tabs || []).length,
      activeTabTitle: activeTab ? activeTab.title || activeTab.url || 'Aba sem título' : 'Sem abas',
      state,
      isPaused,
      remainingSwitchSeconds,
      remainingPauseSeconds
    };
  });
}

function setupContextMenus() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'toggle-current-window',
      title: 'Iniciar / Parar slideshow nesta janela',
      contexts: ['action']
    });
    chrome.contextMenus.create({
      id: 'resume-current-window',
      title: 'Retomar agora (se pausado)',
      contexts: ['action']
    });
    chrome.contextMenus.create({
      id: 'stop-all-windows',
      title: 'Parar slideshow em todas as janelas',
      contexts: ['action']
    });
    chrome.contextMenus.create({
      id: 'open-options',
      title: 'Opções globais',
      contexts: ['action']
    });
  });
}

// ======================= EVENT LISTENERS =======================

chrome.runtime.onInstalled.addListener(async () => {
  await ensureInitialized();
  setupContextMenus();
  await syncAllWindowsVisuals();
  await syncTicker();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureInitialized();
  setupContextMenus();

  if (globalSettings.autoStartOnLaunch) {
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    for (const win of windows) {
      if (win.id != null) {
        await startWindowSlideshow(win.id);
      }
    }
  } else {
    await syncAllWindowsVisuals();
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === HEARTBEAT_ALARM) {
    await ensureInitialized();
    if (hasAnyActiveWindow()) {
      await ensureOffscreenDocument();
      await processTick();
    } else {
      await syncTicker();
    }
  }
});

// Clique direto no ícone (usado quando directClickToggle === true)
chrome.action.onClicked.addListener(async (tab) => {
  if (tab && tab.windowId != null) {
    await toggleWindowSlideshow(tab.windowId);
  }
});

// Menu de contexto no ícone fixado
chrome.contextMenus?.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'toggle-current-window' && tab?.windowId != null) {
    await toggleWindowSlideshow(tab.windowId);
  } else if (info.menuItemId === 'resume-current-window' && tab?.windowId != null) {
    await resumeWindowImmediately(tab.windowId);
  } else if (info.menuItemId === 'stop-all-windows') {
    await stopAllSlideshows();
  } else if (info.menuItemId === 'open-options') {
    chrome.runtime.openOptionsPage();
  }
});

// Atalhos de teclado (inclusive em modo tela cheia F11!)
chrome.commands?.onCommand.addListener(async (command) => {
  try {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    if (!win || win.id == null) return;
    if (command === 'toggle-slideshow') {
      await toggleWindowSlideshow(win.id);
    } else if (command === 'resume-slideshow') {
      await resumeWindowImmediately(win.id);
    }
  } catch {
    // Sem janela focada
  }
});

// Sincroniza o ícone por janela quando abas mudam e detecta troca manual de aba
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  await ensureInitialized();
  const state = windowStates[String(windowId)];

  const internal = internalSwitchTabs.get(windowId);
  const isInternal = Boolean(internal && internal.tabId === tabId && Date.now() - internal.at < 2500);
  if (isInternal) {
    internalSwitchTabs.delete(windowId);
  } else if (state && state.active && state.pauseOnInteraction && state.pauseOnManualTabSwitch) {
    await pauseWindowByInteraction(windowId, 'manual_tab', tabId);
  }

  const visual = getWindowVisualState(windowStates[String(windowId)]);
  await applyVisualStateToTab(tabId, visual);
});

chrome.tabs.onCreated.addListener(async (tab) => {
  if (tab.id == null || tab.windowId == null) return;
  await ensureInitialized();
  const visual = getWindowVisualState(windowStates[String(tab.windowId)]);
  await applyVisualStateToTab(tab.id, visual);
});

chrome.tabs.onAttached.addListener(async (tabId, { newWindowId }) => {
  await ensureInitialized();
  const visual = getWindowVisualState(windowStates[String(newWindowId)]);
  await applyVisualStateToTab(tabId, visual);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' || changeInfo.status === 'complete') {
    await ensureInitialized();
    const visual = getWindowVisualState(windowStates[String(tab.windowId)]);
    await applyVisualStateToTab(tabId, visual);
  }
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  await ensureInitialized();
  const key = String(windowId);
  if (windowStates[key]) {
    delete windowStates[key];
    await persistWindowStates();
    await syncTicker();
  }
});

// Mensagens de offscreen.js, content.js, popup.js e options.js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  (async () => {
    await ensureInitialized();

    switch (message.type) {
      case 'TICK': {
        await processTick();
        sendResponse({ ok: true });
        break;
      }

      case 'USER_INTERACTION': {
        const tab = sender.tab;
        if (tab && tab.active && tab.windowId != null) {
          await pauseWindowByInteraction(tab.windowId, 'interaction', tab.id);
        }
        sendResponse({ ok: true });
        break;
      }

      case 'RESUME_FROM_CONTENT': {
        const tab = sender.tab;
        if (tab && tab.windowId != null) {
          await resumeWindowImmediately(tab.windowId);
        }
        sendResponse({ ok: true });
        break;
      }

      case 'GET_STATE': {
        const windowId = message.windowId;
        const windows = await getWindowsSnapshot();
        const currentWindow = windows.find((w) => w.windowId === windowId) || windows.find((w) => w.focused) || windows[0] || null;
        sendResponse({
          ok: true,
          globalSettings,
          currentWindow,
          windows
        });
        break;
      }

      case 'START_WINDOW': {
        const state = await startWindowSlideshow(message.windowId, message.config || {});
        sendResponse({ ok: true, state });
        break;
      }

      case 'STOP_WINDOW': {
        const state = await stopWindowSlideshow(message.windowId);
        sendResponse({ ok: true, state });
        break;
      }

      case 'TOGGLE_WINDOW': {
        const state = await toggleWindowSlideshow(message.windowId);
        sendResponse({ ok: true, state });
        break;
      }

      case 'RESUME_WINDOW': {
        const state = await resumeWindowImmediately(message.windowId);
        sendResponse({ ok: true, state });
        break;
      }

      case 'NEXT_TAB_NOW': {
        const state = windowStates[String(message.windowId)];
        if (state && state.active) {
          state.pausedUntil = 0;
          state.pausedReason = '';
          await hidePausePillInWindow(state.windowId);
          await advanceWindowTab(state);
          await persistWindowStates();
          await updateWindowVisuals(state.windowId);
        }
        sendResponse({ ok: true });
        break;
      }

      case 'UPDATE_WINDOW_CONFIG': {
        const state = await updateWindowConfig(message.windowId, message.config || {});
        sendResponse({ ok: true, state });
        break;
      }

      case 'STOP_ALL': {
        await stopAllSlideshows();
        sendResponse({ ok: true });
        break;
      }

      case 'GET_GLOBAL_SETTINGS': {
        sendResponse({ ok: true, globalSettings });
        break;
      }

      case 'SAVE_GLOBAL_SETTINGS': {
        globalSettings = sanitizeSettings({ ...globalSettings, ...(message.settings || {}) });
        await persistGlobalSettings();
        await applyPopupMode();

        if (message.applyToAllWindows) {
          for (const key of Object.keys(windowStates)) {
            await updateWindowConfig(windowStates[key].windowId, {
              intervalSeconds: globalSettings.intervalSeconds,
              refreshMode: globalSettings.refreshMode,
              preRefreshLeadSeconds: globalSettings.preRefreshLeadSeconds,
              pauseOnInteraction: globalSettings.pauseOnInteraction,
              pauseOnManualTabSwitch: globalSettings.pauseOnManualTabSwitch,
              inactivityResumeSeconds: globalSettings.inactivityResumeSeconds,
              showPauseIndicator: globalSettings.showPauseIndicator,
              skipPinnedTabs: globalSettings.skipPinnedTabs,
              reloadSingleTab: globalSettings.reloadSingleTab
            });
          }
        } else {
          await syncAllWindowsVisuals();
        }

        sendResponse({ ok: true, globalSettings });
        break;
      }

      default:
        sendResponse({ ok: false, error: 'Unknown message type' });
    }
  })().catch((err) => {
    console.error('[TabAb] Erro ao processar mensagem:', message.type, err);
    sendResponse({ ok: false, error: String(err) });
  });

  return true; // Mantém canal aberto para sendResponse assíncrono
});
