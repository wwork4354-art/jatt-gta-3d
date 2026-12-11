export function initPWA() {
  function drawPwaIcon(size, isMaskable) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Full-bleed midnight-sky-to-sunset backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, size, size);
    bgGrad.addColorStop(0, '#070b14');
    bgGrad.addColorStop(0.55, '#0f172a');
    bgGrad.addColorStop(1, '#1e3a5f');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // Radial sky-amber halo
    const glow = ctx.createRadialGradient(
      size * 0.5,
      size * 0.42,
      size * 0.05,
      size * 0.5,
      size * 0.45,
      size * 0.52
    );
    glow.addColorStop(0, 'rgba(245, 158, 11, 0.42)');
    glow.addColorStop(0.55, 'rgba(56, 189, 248, 0.22)');
    glow.addColorStop(1, 'rgba(12, 16, 24, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    // Safe-zone transform (keep artwork inside central 72% for maskable icons)
    const safeScale = isMaskable ? 0.72 : 0.88;
    ctx.save();
    ctx.translate(size * 0.5, size * 0.5);
    ctx.scale(safeScale, safeScale);
    ctx.translate(-size * 0.5, -size * 0.5);

    // Outer sleek emblem ring
    const cx = size * 0.5;
    const ringR = size * 0.42;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.lineWidth = Math.max(3, size * 0.028);
    ctx.beginPath();
    ctx.arc(cx, size * 0.5, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Racing highway stripe curve across bottom half
    ctx.fillStyle = '#0b1220';
    ctx.beginPath();
    ctx.moveTo(size * 0.14, size * 0.76);
    ctx.lineTo(size * 0.86, size * 0.76);
    ctx.lineTo(size * 0.72, size * 0.54);
    ctx.lineTo(size * 0.28, size * 0.54);
    ctx.closePath();
    ctx.fill();

    // Glowing golden center dashes
    ctx.fillStyle = '#facc15';
    ctx.fillRect(size * 0.482, size * 0.56, size * 0.036, size * 0.06);
    ctx.fillRect(size * 0.476, size * 0.65, size * 0.048, size * 0.08);

    // Bold sports-car silhouette
    const carGrad = ctx.createLinearGradient(size * 0.24, size * 0.42, size * 0.76, size * 0.62);
    carGrad.addColorStop(0, '#fbbf24');
    carGrad.addColorStop(0.5, '#f59e0b');
    carGrad.addColorStop(1, '#ef4444');
    ctx.fillStyle = carGrad;
    ctx.beginPath();
    ctx.moveTo(size * 0.24, size * 0.56);
    ctx.lineTo(size * 0.31, size * 0.45);
    ctx.lineTo(size * 0.45, size * 0.41);
    ctx.lineTo(size * 0.64, size * 0.43);
    ctx.lineTo(size * 0.76, size * 0.51);
    ctx.lineTo(size * 0.77, size * 0.57);
    ctx.lineTo(size * 0.24, size * 0.57);
    ctx.closePath();
    ctx.fill();

    // Cockpit windshield glint
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath();
    ctx.moveTo(size * 0.36, size * 0.46);
    ctx.lineTo(size * 0.46, size * 0.428);
    ctx.lineTo(size * 0.61, size * 0.445);
    ctx.lineTo(size * 0.65, size * 0.49);
    ctx.lineTo(size * 0.35, size * 0.49);
    ctx.closePath();
    ctx.fill();

    // Neon wheels
    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.arc(size * 0.35, size * 0.58, size * 0.058, 0, Math.PI * 2);
    ctx.arc(size * 0.66, size * 0.58, size * 0.058, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(2, size * 0.015);
    ctx.beginPath();
    ctx.arc(size * 0.35, size * 0.58, size * 0.032, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(size * 0.66, size * 0.58, size * 0.032, 0, Math.PI * 2);
    ctx.stroke();

    // Top "SV" Monogram
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 ' + Math.round(size * 0.17) + 'px Oxanium, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SV', cx, size * 0.27);

    ctx.restore();
    return canvas.toDataURL('image/png');
  }

  const icon180 = drawPwaIcon(180, false);
  const icon192 = drawPwaIcon(192, false);
  const icon512 = drawPwaIcon(512, false);
  const icon512Maskable = drawPwaIcon(512, true);

  const appleIconEl = document.getElementById('appleTouchIcon');
  const faviconEl = document.getElementById('pwaFavicon');
  const guideIconEl = document.getElementById('installGuideIcon');
  if (appleIconEl && icon180) appleIconEl.setAttribute('href', icon180);
  if (faviconEl && icon192) faviconEl.setAttribute('href', icon192);
  if (guideIconEl && icon192) guideIconEl.setAttribute('src', icon192);

  // Dynamic inline Web App Manifest
  const manifestOrigin =
    window.location.origin && window.location.origin !== 'null'
      ? window.location.origin
      : '';
  const manifestData = {
    id: '/',
    name: 'Sunridge Velocity',
    short_name: 'Sunridge',
    description:
      '3D open-world action sandbox with Downtown city, International Airport, Military Base, Space Rocket Launchpad, and moving Train.',
    start_url: manifestOrigin ? manifestOrigin + '/' : '/',
    scope: manifestOrigin ? manifestOrigin + '/' : '/',
    display: 'standalone',
    orientation: 'landscape',
    theme_color: '#0c1018',
    background_color: '#0c1018',
    icons: [
      { src: icon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: icon512Maskable, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };

  const manifestLink = document.getElementById('pwaManifestLink');
  if (manifestLink && typeof Blob !== 'undefined') {
    try {
      const manifestBlob = new Blob([JSON.stringify(manifestData)], {
        type: 'application/manifest+json',
      });
      manifestLink.setAttribute('href', URL.createObjectURL(manifestBlob));
    } catch {
      manifestLink.setAttribute(
        'href',
        'data:application/manifest+json;charset=utf-8,' +
          encodeURIComponent(JSON.stringify(manifestData))
      );
    }
  }

  // Purge any stale v1 cache and update SW registration (/sw.js with Blob URL fallback)
  if ('caches' in window) {
    caches.delete('sunridge-velocity-pwa-v1').catch(() => {});
  }

  const swInlineCode = [
    "const CACHE_NAME = 'sunridge-velocity-pwa-v2';",
    "const CORE_ASSETS = ['/', '/index.html'];",
    "self.addEventListener('install', (e) => {",
    "  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(CORE_ASSETS).catch(() => {})).then(() => self.skipWaiting()));",
    '});',
    "self.addEventListener('activate', (e) => {",
    "  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));",
    '});',
    "self.addEventListener('fetch', (e) => {",
    "  if (e.request.method !== 'GET') return;",
    "  const u = new URL(e.request.url);",
    "  if (u.protocol !== 'http:' && u.protocol !== 'https:') return;",
    "  if (e.request.mode === 'navigate' || u.origin === self.location.origin) {",
    "    e.respondWith(fetch(e.request).then((r) => { if (r && r.ok) { const cp = r.clone(); caches.open(CACHE_NAME).then((ca) => ca.put(e.request, cp)); } return r; }).catch(() => caches.match(e.request)));",
    '    return;',
    '  }',
    "  e.respondWith(caches.match(e.request).then((c) => c || fetch(e.request).then((r) => { if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); caches.open(CACHE_NAME).then((ca) => ca.put(e.request, cp)); } return r; }).catch(() => c)));",
    '});',
  ].join('\n');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
      })
      .catch(() => {
        try {
          const swBlob = new Blob([swInlineCode], { type: 'application/javascript' });
          const swBlobUrl = URL.createObjectURL(swBlob);
          navigator.serviceWorker.register(swBlobUrl).catch(() => {});
        } catch {
          // Ignore unsupported registration protocols
        }
      });
  }

  // Install prompt & fallback guide state
  const installBtn = document.getElementById('installBtn');
  const installGuideOverlay = document.getElementById('installGuideOverlay');
  const closeInstallGuideBtn = document.getElementById('closeInstallGuideBtn');
  const step1Title = document.getElementById('installStep1Title');
  const step1Desc = document.getElementById('installStep1Desc');
  const step2Title = document.getElementById('installStep2Title');
  const step2Desc = document.getElementById('installStep2Desc');

  let deferredPrompt = null;
  const isStandalone =
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean(window.navigator.standalone);

  if (isStandalone && installBtn) {
    installBtn.classList.add('hidden');
  }

  const ua = (window.navigator.userAgent || '').toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  if (isIOS && step1Title && step1Desc && step2Title && step2Desc) {
    step1Title.textContent = '1. Tap Share in Safari';
    step1Desc.textContent =
      'Tap the Share icon (square with upward arrow) in the Safari toolbar.';
    step2Title.textContent = '2. Tap "Add to Home Screen"';
    step2Desc.textContent =
      'Scroll down the sheet and tap "Add to Home Screen", then tap Add.';
  } else if (step1Title && step1Desc && step2Title && step2Desc) {
    step1Title.textContent = 'Tap Share / Browser Menu (⋮)';
    step1Desc.textContent =
      'Tap the browser menu button (⋮ or Share icon) at the top or bottom of your browser.';
    step2Title.textContent = 'Tap "Add to Home Screen"';
    step2Desc.textContent =
      'Choose "Add to Home Screen" or "Install App" to install Sunridge Velocity.';
  }

  function setInstallGuideOpen(open) {
    if (!installGuideOverlay) return;
    installGuideOverlay.classList.toggle('open', open);
    if (open && document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (installBtn && !isStandalone) {
      installBtn.classList.remove('hidden');
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    setInstallGuideOpen(false);
    if (installBtn) installBtn.classList.add('hidden');
  });

  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (document.pointerLockElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
      if (deferredPrompt) {
        try {
          await deferredPrompt.prompt();
          const choice = await deferredPrompt.userChoice;
          if (choice && choice.outcome === 'accepted') {
            deferredPrompt = null;
            installBtn.classList.add('hidden');
          }
        } catch {
          setInstallGuideOpen(true);
        }
      } else {
        setInstallGuideOpen(true);
      }
    });
  }

  if (closeInstallGuideBtn) {
    closeInstallGuideBtn.addEventListener('click', () => setInstallGuideOpen(false));
  }
  if (installGuideOverlay) {
    installGuideOverlay.addEventListener('click', (e) => {
      if (e.target === installGuideOverlay) setInstallGuideOpen(false);
    });
  }
  window.addEventListener('keydown', (e) => {
    if (
      e.code === 'Escape' &&
      installGuideOverlay &&
      installGuideOverlay.classList.contains('open')
    ) {
      setInstallGuideOpen(false);
    }
  });
}
