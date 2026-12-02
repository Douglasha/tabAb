// TabAb Slideshow — Options Page Controller

const els = {
  intervalSeconds: document.getElementById('intervalSeconds'),
  refreshMode: document.getElementById('refreshMode'),
  preRefreshLeadSeconds: document.getElementById('preRefreshLeadSeconds'),
  leadRow: document.getElementById('leadRow'),
  reloadSingleTab: document.getElementById('reloadSingleTab'),
  skipPinnedTabs: document.getElementById('skipPinnedTabs'),
  pauseOnInteraction: document.getElementById('pauseOnInteraction'),
  pauseOnManualTabSwitch: document.getElementById('pauseOnManualTabSwitch'),
  inactivityResumeSeconds: document.getElementById('inactivityResumeSeconds'),
  showPauseIndicator: document.getElementById('showPauseIndicator'),
  showCountdownBadge: document.getElementById('showCountdownBadge'),
  directClickToggle: document.getElementById('directClickToggle'),
  autoStartOnLaunch: document.getElementById('autoStartOnLaunch'),
  saveDefaultsBtn: document.getElementById('saveDefaultsBtn'),
  saveApplyAllBtn: document.getElementById('saveApplyAllBtn'),
  saveBanner: document.getElementById('saveBanner'),
  windowsGrid: document.getElementById('windowsGrid'),
  stopAllBtn: document.getElementById('stopAllBtn')
};

let bannerTimer = null;

function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (response) => resolve(response || { ok: false }));
  });
}

function showBanner(text) {
  els.saveBanner.textContent = text;
  els.saveBanner.classList.remove('hidden');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => {
    els.saveBanner.classList.add('hidden');
  }, 2400);
}

function syncLeadVisibility() {
  els.leadRow.classList.toggle('hidden', els.refreshMode.value !== 'before');
}

function readSettingsFromForm() {
  return {
    intervalSeconds: Number(els.intervalSeconds.value) || 15,
    refreshMode: els.refreshMode.value,
    preRefreshLeadSeconds: Number(els.preRefreshLeadSeconds.value) || 5,
    reloadSingleTab: els.reloadSingleTab.checked,
    skipPinnedTabs: els.skipPinnedTabs.checked,
    pauseOnInteraction: els.pauseOnInteraction.checked,
    pauseOnManualTabSwitch: els.pauseOnManualTabSwitch.checked,
    inactivityResumeSeconds: Number(els.inactivityResumeSeconds.value) || 30,
    showPauseIndicator: els.showPauseIndicator.checked,
    showCountdownBadge: els.showCountdownBadge.checked,
    directClickToggle: els.directClickToggle.checked,
    autoStartOnLaunch: els.autoStartOnLaunch.checked
  };
}

function fillForm(settings) {
  if (!settings) return;
  els.intervalSeconds.value = settings.intervalSeconds;
  els.refreshMode.value = settings.refreshMode;
  els.preRefreshLeadSeconds.value = settings.preRefreshLeadSeconds;
  els.reloadSingleTab.checked = Boolean(settings.reloadSingleTab);
  els.skipPinnedTabs.checked = Boolean(settings.skipPinnedTabs);
  els.pauseOnInteraction.checked = Boolean(settings.pauseOnInteraction);
  els.pauseOnManualTabSwitch.checked = Boolean(settings.pauseOnManualTabSwitch);
  els.inactivityResumeSeconds.value = settings.inactivityResumeSeconds;
  els.showPauseIndicator.checked = Boolean(settings.showPauseIndicator);
  els.showCountdownBadge.checked = Boolean(settings.showCountdownBadge);
  els.directClickToggle.checked = Boolean(settings.directClickToggle);
  els.autoStartOnLaunch.checked = Boolean(settings.autoStartOnLaunch);
  syncLeadVisibility();
}

async function loadSettings() {
  const res = await sendMessage({ type: 'GET_GLOBAL_SETTINGS' });
  if (res.ok && res.globalSettings) {
    fillForm(res.globalSettings);
  }
}

async function saveSettings(applyToAllWindows) {
  const settings = readSettingsFromForm();
  const res = await sendMessage({
    type: 'SAVE_GLOBAL_SETTINGS',
    settings,
    applyToAllWindows
  });
  if (res.ok) {
    fillForm(res.globalSettings);
    showBanner(
      applyToAllWindows
        ? 'Salvo e aplicado em todas as janelas!'
        : 'Padrões globais salvos!'
    );
    await refreshWindows();
  }
}

async function refreshWindows() {
  const res = await sendMessage({ type: 'GET_STATE' });
  if (!res.ok || !res.windows) return;

  const windows = res.windows;
  const activeCount = windows.filter((w) => w.state.active).length;
  els.stopAllBtn.classList.toggle('hidden', activeCount === 0);

  if (windows.length === 0) {
    els.windowsGrid.innerHTML = '<div class="empty">Nenhuma janela aberta encontrada.</div>';
    return;
  }

  els.windowsGrid.innerHTML = '';
  for (const w of windows) {
    const card = document.createElement('div');
    card.className = 'win-card';

    const dotClass = !w.state.active ? '' : w.isPaused ? 'paused' : 'on';
    const statusLabel = !w.state.active
      ? 'Parado'
      : w.isPaused
        ? `Pausado por interação (retoma em ${w.remainingPauseSeconds}s)`
        : `Ativo • ${w.state.intervalSeconds}s (próxima em ${w.remainingSwitchSeconds}s)`;

    const info = document.createElement('div');
    info.className = 'win-info';

    const title = document.createElement('div');
    title.className = 'win-title';

    const dot = document.createElement('span');
    dot.className = `dot ${dotClass}`;

    const label = document.createElement('span');
    label.textContent = `Janela #${w.index} (${w.tabCount} ${w.tabCount === 1 ? 'aba' : 'abas'})`;

    title.appendChild(dot);
    title.appendChild(label);

    const meta = document.createElement('div');
    meta.className = 'win-meta';
    meta.textContent = `${statusLabel} • Aba atual: ${w.activeTabTitle}`;

    info.appendChild(title);
    info.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'win-actions';

    if (w.isPaused) {
      const resumeBtn = document.createElement('button');
      resumeBtn.className = 'win-btn resume';
      resumeBtn.textContent = 'Retomar';
      resumeBtn.addEventListener('click', async () => {
        await sendMessage({ type: 'RESUME_WINDOW', windowId: w.windowId });
        await refreshWindows();
      });
      actions.appendChild(resumeBtn);
    }

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'win-btn';
    toggleBtn.textContent = w.state.active ? 'Parar' : 'Iniciar';
    toggleBtn.addEventListener('click', async () => {
      await sendMessage({ type: 'TOGGLE_WINDOW', windowId: w.windowId });
      await refreshWindows();
    });
    actions.appendChild(toggleBtn);

    card.appendChild(info);
    card.appendChild(actions);
    els.windowsGrid.appendChild(card);
  }
}

els.refreshMode.addEventListener('change', syncLeadVisibility);
els.saveDefaultsBtn.addEventListener('click', () => saveSettings(false));
els.saveApplyAllBtn.addEventListener('click', () => saveSettings(true));
els.stopAllBtn.addEventListener('click', async () => {
  await sendMessage({ type: 'STOP_ALL' });
  await refreshWindows();
});

loadSettings();
refreshWindows();
setInterval(refreshWindows, 1500);
