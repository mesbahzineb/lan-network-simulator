/* ========================================================================== */
/* NetLab Pro PWA Controller                                                  */
/* - Service Worker Registration + Offline Support + Safe Updates             */
/* - Microsoft Edge / Android Install Prompt + iOS Add-to-Home Guide          */
/* - IndexedDB Persistent Workspace Storage (Auto-Save + Export/Import)       */
/* - Touch Drag & Drop + Double-Tap + 2-Finger Pinch-to-Zoom & Pan            */
/* ========================================================================== */
(function initNetLabPWA() {
  const DB_NAME = 'NetLabProDB';
  const DB_VERSION = 1;
  const STORE_NAME = 'workspace';
  const STATE_KEY = 'active_project_v1';

  const viewState = {
    scale: 1,
    panX: 0,
    panY: 0,
    minScale: 0.45,
    maxScale: 2.2
  };

  let deferredInstallPrompt = null;
  let waitingServiceWorker = null;
  let dbInstance = null;
  let saveTimer = null;

  /* ---------------- 1. IndexedDB Storage Engine ---------------- */
  function openDatabase() {
    return new Promise(resolve => {
      if (!('indexedDB' in window)) { resolve(null); return; }
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = e => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = e => { dbInstance = e.target.result; resolve(dbInstance); };
        req.onerror = () => resolve(null);
      } catch (err) {
        resolve(null);
      }
    });
  }

  function idbPut(record) {
    return new Promise(resolve => {
      if (!dbInstance) { resolve(false); return; }
      try {
        const tx = dbInstance.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (err) {
        resolve(false);
      }
    });
  }

  function idbGet(id) {
    return new Promise(resolve => {
      if (!dbInstance) { resolve(null); return; }
      try {
        const tx = dbInstance.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (err) {
        resolve(null);
      }
    });
  }

  function collectProjectPayload() {
    if (typeof labState === 'undefined') return null;
    return {
      id: STATE_KEY,
      updatedAt: Date.now(),
      version: 1,
      lang: typeof currentLang !== 'undefined' ? currentLang : 'ar',
      mode: typeof currentSimMode !== 'undefined' ? currentSimMode : 'practice',
      practiceStep: typeof currentPracticeStepIdx !== 'undefined' ? currentPracticeStepIdx : 0,
      practiceSnapshot: typeof practiceSnapshot !== 'undefined' ? practiceSnapshot : null,
      devices: labState.devices || [],
      cables: labState.cables || [],
      usbCables: labState.usbCables || [],
      installedNetworkPrinters: labState.installedNetworkPrinters || {},
      sessionMetrics: labState.sessionMetrics || { pingSuccess: false, printJobSent: false, lanMessageSent: false },
      lanChatHistory: window.lanChatHistory || [],
      viewport: { scale: viewState.scale, panX: viewState.panX, panY: viewState.panY }
    };
  }

  async function persistWorkspaceNow(showToast = false) {
    const payload = collectProjectPayload();
    if (!payload) return;
    try {
      localStorage.setItem('netlab_pro_backup_v1', JSON.stringify(payload));
    } catch (e) {}
    await idbPut(payload);
    if (showToast && typeof showWin7Notice === 'function') {
      const msg = payload.lang === 'fr'
        ? '💾 Projet enregistré localement (fonctionne hors ligne).'
        : payload.lang === 'en'
        ? '💾 Project saved locally for offline use.'
        : '💾 تم حفظ المشروع محلياً (يعمل دون إنترنت).';
      showWin7Notice(msg);
    }
  }

  function scheduleWorkspaceSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => persistWorkspaceNow(false), 350);
  }
  window.pwaScheduleSave = scheduleWorkspaceSave;

  async function restoreWorkspaceIfAvailable() {
    await openDatabase();
    let saved = await idbGet(STATE_KEY);
    if (!saved) {
      try {
        const raw = localStorage.getItem('netlab_pro_backup_v1');
        if (raw) saved = JSON.parse(raw);
      } catch (e) {}
    }
    if (!saved || !Array.isArray(saved.devices) || saved.devices.length === 0) return false;

    labState.devices = saved.devices;
    labState.cables = saved.cables || [];
    labState.usbCables = saved.usbCables || [];
    labState.installedNetworkPrinters = saved.installedNetworkPrinters || {};
    labState.sessionMetrics = saved.sessionMetrics || { pingSuccess: false, printJobSent: false, lanMessageSent: false };
    window.lanChatHistory = saved.lanChatHistory || [];

    if (typeof currentPracticeStepIdx !== 'undefined' && Number.isInteger(saved.practiceStep)) {
      currentPracticeStepIdx = saved.practiceStep;
    }
    if (saved.viewport && typeof saved.viewport.scale === 'number') {
      viewState.scale = Math.max(viewState.minScale, Math.min(viewState.maxScale, saved.viewport.scale));
      viewState.panX = saved.viewport.panX || 0;
      viewState.panY = saved.viewport.panY || 0;
    }
    if (typeof renderLabTopology === 'function') renderLabTopology();
    if (typeof runSmartNetworkEngine === 'function') runSmartNetworkEngine();
    applyStageTransform();
    return true;
  }

  window.pwaSaveProject = () => persistWorkspaceNow(true);
  window.pwaExportProject = () => {
    const payload = collectProjectPayload();
    if (!payload) return;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lan-network-project-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /* ---------------- 2. Zoom, Pan & Exact SVG Cable Alignment ---------------- */
  function ensureZoomStage() {
    const area = document.getElementById('topology-area');
    if (!area) return null;
    let stage = document.getElementById('topology-zoom-stage');
    if (!stage) {
      stage = document.createElement('div');
      stage.id = 'topology-zoom-stage';
      const svg = document.getElementById('cables-svg-layer');
      const canvas = document.getElementById('devices-canvas');
      if (svg) stage.appendChild(svg);
      if (canvas) stage.appendChild(canvas);
      area.prepend(stage);
    }
    return stage;
  }

  function applyStageTransform() {
    const stage = ensureZoomStage();
    if (!stage) return;
    window.__pwaZoomScale = viewState.scale;
    stage.style.transform = `translate(${viewState.panX}px, ${viewState.panY}px) scale(${viewState.scale})`;
    const badge = document.getElementById('zoom-percent-badge');
    if (badge) badge.textContent = Math.round(viewState.scale * 100) + '%';
    if (typeof renderRealCablesSVG === 'function') renderRealCablesSVG();
  }

  window.pwaZoomStep = delta => {
    const next = Math.max(viewState.minScale, Math.min(viewState.maxScale, +(viewState.scale + delta).toFixed(2)));
    viewState.scale = next;
    applyStageTransform();
    scheduleWorkspaceSave();
  };

  window.pwaZoomReset = () => {
    const isNarrow = window.innerWidth < 820;
    viewState.scale = isNarrow ? 0.62 : 1;
    viewState.panX = 0;
    viewState.panY = 0;
    applyStageTransform();
    scheduleWorkspaceSave();
  };

  function patchTopologyAnchorsForZoom() {
    window.getTopologyAnchorCenter = function (selector, fallbackX, fallbackY) {
      const stage = document.getElementById('topology-zoom-stage') || document.getElementById('topology-area');
      const el = stage ? stage.querySelector(selector) : null;
      if (stage && el) {
        const sRect = stage.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const z = viewState.scale || 1;
          return {
            x: ((r.left - sRect.left) + (r.width / 2)) / z,
            y: ((r.top - sRect.top) + (r.height / 2)) / z
          };
        }
      }
      return { x: fallbackX, y: fallbackY };
    };
  }

  /* ---------------- 3. Touch Drag & Drop + Pinch-Zoom + Double Tap ---------------- */
  function setupTouchAndPinchEngine() {
    const area = document.getElementById('topology-area');
    if (!area) return;

    let touchMode = null; // 'drag-device' | 'pan' | 'pinch'
    let draggedDev = null;
    let startTouchX = 0, startTouchY = 0;
    let origDevX = 0, origDevY = 0;
    let origPanX = 0, origPanY = 0;
    let pinchStartDist = 0, pinchStartScale = 1;
    let lastTapTime = 0, lastTapDevId = null;

    function distBetween(t1, t2) {
      const dx = t1.clientX - t2.clientX;
      const dy = t1.clientY - t2.clientY;
      return Math.hypot(dx, dy);
    }

    area.addEventListener('touchstart', e => {
      if (e.target.closest('.mode-floating-panel, #exam-hud-bar, #topology-zoom-controls, .device-delete-btn, .pc-touch-open-btn')) return;

      if (e.touches.length === 2) {
        touchMode = 'pinch';
        draggedDev = null;
        pinchStartDist = distBetween(e.touches[0], e.touches[1]);
        pinchStartScale = viewState.scale;
        return;
      }

      if (e.touches.length === 1) {
        const touch = e.touches[0];
        const devEl = e.target.closest('.net-device');
        if (devEl && !labState.cableModeActive && !labState.printerLinkingMode) {
          const dev = (labState.devices || []).find(d => d.id === devEl.dataset.deviceId);
          if (dev) {
            touchMode = 'drag-device';
            draggedDev = dev;
            startTouchX = touch.clientX;
            startTouchY = touch.clientY;
            origDevX = dev.x;
            origDevY = dev.y;
            return;
          }
        }

        if (!devEl) {
          touchMode = 'pan';
          startTouchX = touch.clientX;
          startTouchY = touch.clientY;
          origPanX = viewState.panX;
          origPanY = viewState.panY;
        }
      }
    }, { passive: true });

    area.addEventListener('touchmove', e => {
      if (touchMode === 'pinch' && e.touches.length === 2) {
        e.preventDefault();
        const dist = distBetween(e.touches[0], e.touches[1]);
        if (pinchStartDist > 10) {
          const factor = dist / pinchStartDist;
          viewState.scale = Math.max(viewState.minScale, Math.min(viewState.maxScale, +(pinchStartScale * factor).toFixed(2)));
          applyStageTransform();
        }
        return;
      }

      if (touchMode === 'drag-device' && draggedDev && e.touches.length === 1) {
        const t = e.touches[0];
        const dx = (t.clientX - startTouchX) / (viewState.scale || 1);
        const dy = (t.clientY - startTouchY) / (viewState.scale || 1);
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          e.preventDefault();
          draggedDev.x = Math.max(10, origDevX + dx);
          draggedDev.y = Math.max(10, origDevY + dy);
          const node = document.getElementById(`dev-node-${draggedDev.id}`);
          if (node) {
            node.style.left = draggedDev.x + 'px';
            node.style.top = draggedDev.y + 'px';
          }
          if (typeof renderRealCablesSVG === 'function') renderRealCablesSVG();
        }
        return;
      }

      if (touchMode === 'pan' && e.touches.length === 1) {
        const t = e.touches[0];
        const dx = t.clientX - startTouchX;
        const dy = t.clientY - startTouchY;
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
          e.preventDefault();
          viewState.panX = origPanX + dx;
          viewState.panY = origPanY + dy;
          applyStageTransform();
        }
      }
    }, { passive: false });

    area.addEventListener('touchend', e => {
      if (touchMode === 'drag-device' && draggedDev && e.changedTouches.length === 1) {
        const t = e.changedTouches[0];
        const moved = Math.hypot(t.clientX - startTouchX, t.clientY - startTouchY);
        if (moved < 8 && draggedDev.type === 'pc' && !labState.cableModeActive && !labState.printerLinkingMode) {
          const now = Date.now();
          if (lastTapDevId === draggedDev.id && (now - lastTapTime) < 380) {
            lastTapTime = 0;
            lastTapDevId = null;
            if (typeof launchFWIN === 'function') launchFWIN(draggedDev.id);
          } else {
            lastTapTime = now;
            lastTapDevId = draggedDev.id;
          }
        } else if (moved >= 8) {
          scheduleWorkspaceSave();
        }
      } else if (touchMode === 'pan' || touchMode === 'pinch') {
        scheduleWorkspaceSave();
      }
      if (e.touches.length === 0) {
        touchMode = null;
        draggedDev = null;
      }
    });

    // دعم عجلة الفأرة مع Ctrl للتكبير والتصغير على الحواسيب
    area.addEventListener('wheel', e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      window.pwaZoomStep(e.deltaY < 0 ? 0.1 : -0.1);
    }, { passive: false });
  }

  /* إضافة زر فتح مباشر على كل حاسوب للأجهزة اللمسية + ربط الحفظ التلقائي */
  function patchTopologyRenderForPWA() {
    const origRender = window.renderLabTopology;
    if (typeof origRender === 'function') {
      window.renderLabTopology = function () {
        const res = origRender.apply(this, arguments);
        document.querySelectorAll('#devices-canvas .net-device').forEach(node => {
          const devId = node.dataset.deviceId;
          const dev = (labState.devices || []).find(d => d.id === devId);
          if (dev && dev.type === 'pc') {
            const pcBox = node.querySelector('.pc-box');
            if (pcBox && !node.querySelector('.pc-touch-open-btn')) {
              const openBtn = document.createElement('button');
              openBtn.type = 'button';
              openBtn.className = 'pc-touch-open-btn';
              const l = typeof currentLang !== 'undefined' ? currentLang : 'ar';
              openBtn.textContent = l === 'fr' ? '💻 Ouvrir' : l === 'en' ? '💻 Open' : '💻 فتح';
              openBtn.addEventListener('click', ev => {
                ev.preventDefault();
                ev.stopPropagation();
                if (typeof launchFWIN === 'function') launchFWIN(devId);
              });
              node.appendChild(openBtn);
            }
          }
        });
        scheduleWorkspaceSave();
        return res;
      };
    }

    ['saveFWINIPv4Settings', 'saveFWINIPv6Settings', 'saveAdvSharingSettings', 'savePrinterSharingSettings', 'commitFileSharingAction', 'saveOSSettings', 'saveWordContent', 'saveOfficeSim', 'deleteSelectedItemByContext', 'completePrinterInstallation', 'sendTestPrintJob', 'sendCurrentLanMessage', 'switchSimMode', 'resetPracticeLab', 'createItemFromCtx', 'renameSelectedItemByContext', 'restoreSingleItem', 'restoreAllItemsAction', 'emptyRecycleBinAction', 'deleteLabDevice'].forEach(fnName => {
      const orig = window[fnName];
      if (typeof orig === 'function') {
        window[fnName] = function () {
          const r = orig.apply(this, arguments);
          scheduleWorkspaceSave();
          return r;
        };
      }
    });
  }

  /* ---------------- 4. Service Worker + Install + Update + Offline Status ---------------- */
  function updateConnectionPill() {
    const pill = document.getElementById('pwa-offline-pill');
    if (!pill) return;
    const lang = typeof currentLang !== 'undefined' ? currentLang : 'ar';
    if (navigator.onLine) {
      pill.classList.remove('offline');
      pill.textContent = lang === 'fr' ? '🟢 Prêt hors ligne' : lang === 'en' ? '🟢 Offline Ready' : '🟢 جاهز دون إنترنت';
    } else {
      pill.classList.add('offline');
      pill.textContent = lang === 'fr' ? '✈️ Mode Hors Ligne' : lang === 'en' ? '✈️ Offline Mode' : '✈️ يعمل بدون إنترنت';
    }
  }

  function setupServiceWorkerAndInstall() {
    window.addEventListener('online', updateConnectionPill);
    window.addEventListener('offline', updateConnectionPill);
    updateConnectionPill();

    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const btn = document.getElementById('pwa-install-btn');
      if (btn) btn.style.display = 'inline-flex';
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      const btn = document.getElementById('pwa-install-btn');
      if (btn) btn.style.display = 'none';
      if (typeof showWin7Notice === 'function') {
        showWin7Notice('✅ تم تثبيت التطبيق بنجاح! يمكنك فتحه الآن من سطح المكتب أو قائمة ابدأ ويعمل دون إنترنت.');
      }
    });

    window.pwaTriggerInstall = async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        document.getElementById('pwa-install-btn').style.display = 'none';
      } else {
        const iosBanner = document.getElementById('pwa-ios-banner');
        if (iosBanner) iosBanner.style.display = 'flex';
      }
    };

    // كشف iPhone / iPad Safari لعرض إرشاد Add to Home Screen
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isIOS && !isStandalone) {
      const btn = document.getElementById('pwa-install-btn');
      if (btn) btn.style.display = 'inline-flex';
    }

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').then(reg => {
        if (reg.waiting) {
          waitingServiceWorker = reg.waiting;
          const b = document.getElementById('pwa-update-banner');
          if (b) b.style.display = 'flex';
        }
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              waitingServiceWorker = nw;
              const b = document.getElementById('pwa-update-banner');
              if (b) b.style.display = 'flex';
            }
          });
        });
      }).catch(() => {});

      navigator.serviceWorker.ready.then(async reg => {
        const pill = document.getElementById('pwa-offline-pill');
        if (pill && reg && reg.active) {
          pill.dataset.swState = reg.active.state || 'activated';
          if ('caches' in window) {
            try {
              const keys = await caches.keys();
              const latest = keys[keys.length - 1];
              if (latest) {
                const c = await caches.open(latest);
                const cachedReqs = await c.keys();
                pill.dataset.cacheName = latest;
                pill.dataset.cacheCount = String(cachedReqs.length);
                pill.title = `Service Worker: ${pill.dataset.swState} | Cache (${latest}): ${cachedReqs.length} files`;
              }
            } catch (e) {}
          }
        }
      }).catch(() => {});

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    }
  }

  window.pwaApplyUpdate = () => {
    if (waitingServiceWorker) {
      waitingServiceWorker.postMessage({ type: 'SKIP_WAITING' });
    }
  };

  /* ---------------- 5. Boot Sequence ---------------- */
  function hideSplashScreen() {
    const splash = document.getElementById('pwa-splash-screen');
    if (splash) splash.classList.add('hidden');
  }

  function translatePWAControls() {
    const lang = typeof currentLang !== 'undefined' ? currentLang : 'ar';
    const inst = document.getElementById('pwa-install-btn');
    const save = document.getElementById('pwa-save-btn');
    const exp = document.getElementById('pwa-export-btn');
    if (inst) inst.textContent = lang === 'fr' ? '⬇ Installer l’app' : lang === 'en' ? '⬇ Install App' : '⬇ تثبيت التطبيق';
    if (save) save.textContent = lang === 'fr' ? '💾 Enregistrer' : lang === 'en' ? '💾 Save' : '💾 حفظ';
    if (exp) exp.title = lang === 'fr' ? 'Exporter le projet (.json)' : lang === 'en' ? 'Export project (.json)' : 'تصدير المشروع (.json)';
    const updSpan = document.querySelector('#pwa-update-banner > span');
    const updBtn = document.querySelector('#pwa-update-banner .pwa-install-btn');
    const updLater = document.querySelector('#pwa-update-banner .mode-collapse-btn');
    if (updSpan) updSpan.textContent = lang === 'fr' ? '🔄 Une nouvelle version est disponible (données conservées).' : lang === 'en' ? '🔄 A new version is available (your data is preserved).' : '🔄 يتوفر إصدار جديد من المحاكي (مع الحفاظ على بياناتك).';
    if (updBtn) updBtn.textContent = lang === 'fr' ? 'Mettre à jour' : lang === 'en' ? 'Update Now' : 'تحديث الآن';
    if (updLater) updLater.textContent = lang === 'fr' ? 'Plus tard' : lang === 'en' ? 'Later' : 'لاحقاً';
    const iosSpan = document.querySelector('#pwa-ios-banner > span');
    const iosBtn = document.querySelector('#pwa-ios-banner .mode-collapse-btn');
    if (iosSpan) iosSpan.innerHTML = lang === 'fr' ? '📱 Sur iPhone/iPad : appuyez sur <b>Partager ⬆️</b> dans Safari puis <b>Sur l’écran d’accueil</b>.' : lang === 'en' ? '📱 On iPhone/iPad: tap <b>Share ⬆️</b> in Safari then <b>Add to Home Screen</b>.' : '📱 للتثبيت على iPhone/iPad: اضغط زر المشاركة <b>Share ⬆️</b> في Safari ثم اختر <b>Add to Home Screen</b>.';
    if (iosBtn) iosBtn.textContent = lang === 'fr' ? 'OK' : lang === 'en' ? 'OK' : 'حسناً';
    updateConnectionPill();
  }

  const origSetLang = window.setSimulatorLanguage;
  if (typeof origSetLang === 'function') {
    window.setSimulatorLanguage = function () {
      const r = origSetLang.apply(this, arguments);
      translatePWAControls();
      scheduleWorkspaceSave();
      return r;
    };
  }

  const origOnload = window.onload;
  window.onload = async () => {
    ensureZoomStage();
    patchTopologyAnchorsForZoom();
    patchTopologyRenderForPWA();
    setupTouchAndPinchEngine();
    setupServiceWorkerAndInstall();

    if (typeof origOnload === 'function') origOnload();

    const restored = await restoreWorkspaceIfAvailable();
    if (!restored && window.innerWidth < 820) {
      viewState.scale = 0.62;
      applyStageTransform();
    }

    const params = new URLSearchParams(location.search);
    const qMode = params.get('mode');
    if (qMode === 'exam' && typeof switchSimMode === 'function') {
      switchSimMode('exam');
    }

    translatePWAControls();
    setTimeout(hideSplashScreen, 450);
  };

  window.addEventListener('beforeunload', () => {
    const payload = collectProjectPayload();
    if (payload) {
      try { localStorage.setItem('netlab_pro_backup_v1', JSON.stringify(payload)); } catch (e) {}
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistWorkspaceNow(false);
  });
  window.addEventListener('pagehide', () => persistWorkspaceNow(false));
})();
