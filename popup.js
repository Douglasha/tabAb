// TabAb Slideshow — Popup Controller (por janela)

let currentWindowId = null;
let isEditingField = false;
let toastTimer = null;

const els = {
  brandIcon: document.getElementById('brandIcon'),
  windowMeta: document.getElementById('windowMeta'),
  openOptionsBtn: document.getElementById('openOptionsBtn'),
  statusCard: document.getElementById('statusCard'),
  statusLabel: document.getElementById('statusLabel'),
  statusDetail: document.getElementById('statusDetail'),
  toggleBtn: document.getElementById('toggleBtn'),
  resumeBtn: document.getElementById('resumeBtn'),
  nextTabBtn: document.getElementById('nextTabBtn'),
  intervalInput: document.getElementById('intervalInput'),
  presetChips: document.getElementById('presetChips'),
  refreshModeSelect: document.getElementById('refreshModeSelect'),
  leadTimeField: document.getElementById('leadTimeField'),
  leadTimeInput: document.getElementById('leadTimeInput'),
  pauseInteractionCheck: document.getElementById('pauseInteractionCheck'),
  resumeDelayField: document.getElementById('resumeDelayField'),
  resumeDelayInput: document.getElementById('resumeDelayInput'),
  skipPinnedCheck: document.getElementById('skipPinnedCheck'),
  multiWindowSection: document.getElementById('multiWindowSection'),
  windowsList: document.getElementById('windowsList'),
  stopAllBtn: document.getElementById('stopAllBtn'),
  savedToast: document.getElementById('savedToast')
};

function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (response) => {
      resolve(response || { ok: false });
    });
  });
}

function showSavedToast() {
  els.savedToast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.savedToast.classList.remove('visible');
  }, 1200);
}

function updatePresetHighlight(sec) {
  const chips = els.presetChips.querySelectorAll('.chip');
  chips.forEach((chip) => {
    chip.classList.toggle('selected', Number(chip.dataset.sec) === Number(sec));
  });
}

function syncConditionalFields() {
  const showLead = els.refreshModeSelect.value === 'before';
  els.leadTimeField.classList.toggle('hidden', !showLead);

  const showDelay = els.pauseInteractionCheck.checked;
  els.resumeDelayField.classList.toggle('hidden', !showDelay);
}

function readFormConfig() {
  return {
    intervalSeconds: Number(els.intervalInput.value) || 15,
    refreshMode: els.refreshModeSelect.value,
    preRefreshLeadSeconds: Number(els.leadTimeInput.value) || 5,
    pauseOnInteraction: els.pauseInteractionCheck.checked,
    inactivityResumeSeconds: Number(els.resumeDelayInput.value) || 30,
    skipPinnedTabs: els.skipPinnedCheck.checked
  };
}

function populateForm(state) {
  if (!state || isEditingField) return;
  els.intervalInput.value = state.intervalSeconds;
  els.refreshModeSelect.value = state.refreshMode;
  els.leadTimeInput.value = state.preRefreshLeadSeconds;
  els.pauseInteractionCheck.checked = Boolean(state.pauseOnInteraction);
  els.resumeDelayInput.value = state.inactivityResumeSeconds;
  els.skipPinnedCheck.checked = Boolean(state.skipPinnedTabs);

  updatePresetHighlight(state.intervalSeconds);
  syncConditionalFields();
}

function renderCurrentWindow(win) {
  if (!win) return;
  currentWindowId = win.windowId;

  const tabWord = win.tabCount === 1 ? 'aba' : 'abas';
  els.windowMeta.textContent = `Janela #${win.index} • ${win.tabCount} ${tabWord}`;

  const state = win.state;
  els.statusCard.classList.remove('is-active', 'is-paused');

  if (!state.active) {
    els.brandIcon.src = 'icons/icon-off-32.png';
    els.statusLabel.textContent = 'Parado nesta janela';
    els.statusDetail.textContent = 'Clique em iniciar para alternar automaticamente';
    els.toggleBtn.textContent = 'Iniciar Slideshow';
    els.toggleBtn.className = 'btn btn-primary';
    els.resumeBtn.classList.add('hidden');
    els.nextTabBtn.classList.add('hidden');
  } else if (win.isPaused) {
    els.brandIcon.src = 'icons/icon-paused-32.png';
    els.statusCard.classList.add('is-paused');
    els.statusLabel.textContent = 'Pausado por interação';
    const reasonText = state.pausedReason === 'manual_tab'
      ? 'Aba trocada manualmente'
      : 'Interação detectada no painel';
    els.statusDetail.textContent = `${reasonText} • retoma em ${win.remainingPauseSeconds}s`;
    els.toggleBtn.textContent = 'Parar';
    els.toggleBtn.className = 'btn btn-danger';
    els.resumeBtn.classList.remove('hidden');
    els.nextTabBtn.classList.remove('hidden');
  } else {
    els.brandIcon.src = 'icons/icon-on-32.png';
    els.statusCard.classList.add('is-active');
    els.statusLabel.textContent = `Ativo • próxima em ${win.remainingSwitchSeconds}s`;
    const refreshLabels = {
      before: 'pré-atualiza em 2º plano',
      after: 'atualiza ao sair',
      off: 'sem atualização'
    };
    els.statusDetail.textContent = `A cada ${state.intervalSeconds}s • ${refreshLabels[state.refreshMode] || ''}`;
    els.toggleBtn.textContent = 'Parar Slideshow';
    els.toggleBtn.className = 'btn btn-danger';
    els.resumeBtn.classList.add('hidden');
    els.nextTabBtn.classList.remove('hidden');
  }

  populateForm(state);
}

function renderMultiWindows(windows) {
  if (!windows || windows.length <= 1) {
    els.multiWindowSection.classList.add('hidden');
    return;
  }

  els.multiWindowSection.classList.remove('hidden');
  const activeCount = windows.filter((w) => w.state.active).length;
  els.stopAllBtn.classList.toggle('hidden', activeCount < 2);

  els.windowsList.innerHTML = '';
  for (const w of windows) {
    const item = document.createElement('div');
    item.className = `win-item${w.windowId === currentWindowId ? ' current' : ''}`;

    const dotClass = !w.state.active ? '' : w.isPaused ? 'paused' : 'on';
    const statusText = !w.state.active
      ? 'Parado'
      : w.isPaused
        ? `Pausado (${w.remainingPauseSeconds}s)`
        : `Ativo (${w.state.intervalSeconds}s)`;

    const left = document.createElement('div');
    left.className = 'win-item-left';

    const dot = document.createElement('span');
    dot.className = `win-dot ${dotClass}`;

    const textWrap = document.createElement('div');
    textWrap.className = 'win-text';

    const name = document.createElement('div');
    name.className = 'win-name';
    name.textContent = `Janela #${w.index}${w.windowId === currentWindowId ? ' (atual)' : ''} • ${w.tabCount} abas`;

    const sub = document.createElement('div');
    sub.className = 'win-sub';
    sub.textContent = `${statusText} — ${w.activeTabTitle}`;

    textWrap.appendChild(name);
    textWrap.appendChild(sub);
    left.appendChild(dot);
    left.appendChild(textWrap);

    const btn = document.createElement('button');
    btn.className = 'win-btn';
    btn.textContent = w.state.active ? 'Parar' : 'Iniciar';
    btn.addEventListener('click', async () => {
      await sendMessage({ type: 'TOGGLE_WINDOW', windowId: w.windowId });
      await refreshState();
    });

    item.appendChild(left);
    item.appendChild(btn);
    els.windowsList.appendChild(item);
  }
}

async function refreshState() {
  if (currentWindowId == null) {
    const win = await chrome.windows.getCurrent();
    currentWindowId = win.id;
  }

  const res = await sendMessage({ type: 'GET_STATE', windowId: currentWindowId });
  if (!res || !res.ok) return;

  renderCurrentWindow(res.currentWindow);
  renderMultiWindows(res.windows);
}

async function saveCurrentWindowConfig() {
  if (currentWindowId == null) return;
  syncConditionalFields();
  const config = readFormConfig();
  updatePresetHighlight(config.intervalSeconds);
  await sendMessage({
    type: 'UPDATE_WINDOW_CONFIG',
    windowId: currentWindowId,
    config
  });
  showSavedToast();
  await refreshState();
}

// Event Listeners
els.openOptionsBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

els.toggleBtn.addEventListener('click', async () => {
  if (currentWindowId == null) return;
  const config = readFormConfig();
  const res = await sendMessage({ type: 'GET_STATE', windowId: currentWindowId });
  const isActive = Boolean(res?.currentWindow?.state?.active);

  if (isActive) {
    await sendMessage({ type: 'STOP_WINDOW', windowId: currentWindowId });
  } else {
    await sendMessage({ type: 'START_WINDOW', windowId: currentWindowId, config });
  }
  await refreshState();
});

els.resumeBtn.addEventListener('click', async () => {
  if (currentWindowId == null) return;
  await sendMessage({ type: 'RESUME_WINDOW', windowId: currentWindowId });
  await refreshState();
});

els.nextTabBtn.addEventListener('click', async () => {
  if (currentWindowId == null) return;
  await sendMessage({ type: 'NEXT_TAB_NOW', windowId: currentWindowId });
  await refreshState();
});

els.stopAllBtn.addEventListener('click', async () => {
  await sendMessage({ type: 'STOP_ALL' });
  await refreshState();
});

els.presetChips.addEventListener('click', async (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  els.intervalInput.value = chip.dataset.sec;
  await saveCurrentWindowConfig();
});

const numberInputs = [els.intervalInput, els.leadTimeInput, els.resumeDelayInput];
for (const input of numberInputs) {
  input.addEventListener('focus', () => {
    isEditingField = true;
  });
  input.addEventListener('blur', async () => {
    isEditingField = false;
    await saveCurrentWindowConfig();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      input.blur();
    }
  });
}

els.refreshModeSelect.addEventListener('change', saveCurrentWindowConfig);
els.pauseInteractionCheck.addEventListener('change', saveCurrentWindowConfig);
els.skipPinnedCheck.addEventListener('change', saveCurrentWindowConfig);

// Inicialização + atualização de contagem em tempo real enquanto o popup estiver aberto
refreshState();
setInterval(refreshState, 1000);
