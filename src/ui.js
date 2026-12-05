import { WORLD_LAYOUT } from './config.js';

const STYLE_ELEMENT_ID = 'continuum-hud-styles';

const HUD_STYLES = `
.cl-hud-root {
  position: fixed;
  inset: 0;
  z-index: 20;
  pointer-events: none;
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  color: #f4f1ea;
  -webkit-font-smoothing: antialiased;
}

.cl-hud-root.cl-hidden {
  display: none !important;
}

/* Top-Left Cinema Caption */
.cl-caption {
  position: absolute;
  top: 26px;
  left: 30px;
  max-width: min(440px, calc(100vw - 60px));
  padding: 14px 20px 15px 18px;
  border-radius: 14px;
  background: rgba(9, 13, 21, 0.44);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.11);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.28);
  transition: opacity 0.45s cubic-bezier(0.22, 1, 0.36, 1), transform 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}

.cl-caption::before {
  content: '';
  position: absolute;
  left: 0;
  top: 14px;
  bottom: 14px;
  width: 2px;
  border-radius: 2px;
  background: linear-gradient(180deg, rgba(242, 206, 148, 0.9), rgba(242, 206, 148, 0.15));
}

.cl-eyebrow {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: rgba(242, 209, 158, 0.88);
  margin-bottom: 5px;
}

.cl-eyebrow-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: rgba(242, 209, 158, 0.8);
}

.cl-act-tag {
  color: rgba(247, 224, 184, 0.94);
  font-weight: 600;
  letter-spacing: 0.18em;
}

.cl-mood-tag {
  color: rgba(235, 239, 248, 0.62);
  font-weight: 500;
  letter-spacing: 0.14em;
}

.cl-chapter-block {
  transition: opacity 0.36s ease, transform 0.36s ease;
}

.cl-chapter-block.cl-fading {
  opacity: 0;
  transform: translateY(4px);
}

.cl-chapter-title {
  font-family: 'Cormorant Garamond', 'Playfair Display', Georgia, 'Times New Roman', serif;
  font-size: 23px;
  font-weight: 500;
  line-height: 1.16;
  letter-spacing: 0.015em;
  color: #faf7f0;
  margin-bottom: 4px;
}

.cl-chapter-sub {
  font-size: 12px;
  font-weight: 400;
  line-height: 1.38;
  color: rgba(235, 238, 245, 0.72);
  letter-spacing: 0.01em;
}

/* Bottom-Center Glass Control Bar */
.cl-dock-wrap {
  position: absolute;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  pointer-events: auto;
  max-width: calc(100vw - 24px);
}

.cl-dock {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 999px;
  background: rgba(9, 13, 21, 0.56);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.38);
  overflow: hidden;
}

/* Hairline Tour Progress Bar */
.cl-progress-track {
  position: absolute;
  top: 0;
  left: 16px;
  right: 16px;
  height: 1.5px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
  transition: opacity 0.3s ease;
}

.cl-progress-track.cl-explore-hidden {
  opacity: 0;
}

.cl-progress-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, rgba(242, 206, 148, 0.55), rgba(255, 224, 173, 0.98));
  will-change: width;
}

.cl-divider {
  width: 1px;
  height: 18px;
  background: rgba(255, 255, 255, 0.12);
  margin: 0 3px;
  flex-shrink: 0;
}

.cl-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: rgba(240, 242, 247, 0.82);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.02em;
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease, transform 0.15s ease;
  white-space: nowrap;
}

.cl-btn:hover {
  background: rgba(255, 255, 255, 0.10);
  color: #ffffff;
}

.cl-btn:active {
  transform: scale(0.96);
}

.cl-btn.cl-active {
  background: rgba(242, 206, 148, 0.18);
  border-color: rgba(242, 206, 148, 0.42);
  color: #fae4bd;
}

.cl-btn-icon {
  width: 30px;
  padding: 0;
}

.cl-btn-chapter {
  width: 28px;
  height: 28px;
  padding: 0;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: rgba(235, 238, 245, 0.68);
}

.cl-btn-chapter.cl-active {
  background: rgba(242, 206, 148, 0.24);
  border-color: rgba(242, 206, 148, 0.56);
  color: #fff3da;
  font-weight: 600;
}

.cl-chapters {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.cl-kbd {
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.05em;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.09);
  color: rgba(240, 242, 247, 0.62);
}

.cl-svg {
  width: 14px;
  height: 14px;
  display: block;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (max-width: 720px) {
  .cl-caption {
    top: 14px;
    left: 14px;
    padding: 10px 14px;
  }
  .cl-chapter-title {
    font-size: 18px;
  }
  .cl-kbd {
    display: none;
  }
  .cl-dock {
    gap: 4px;
    padding: 6px 8px;
  }
}
`;

function injectStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = HUD_STYLES;
  document.head.appendChild(style);
}

function isCaptureModeFromQuery() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('qa') === '1' || params.get('export') === '1';
  } catch (_) {
    return false;
  }
}

function shouldStartHiddenFromQuery() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('qa') === '1' || params.get('export') === '1' || params.get('hud') === '0';
  } catch (_) {
    return false;
  }
}

const ICON_PLAY = `<svg class="cl-svg" viewBox="0 0 24 24"><polygon points="7 4 20 12 7 20 7 4" fill="currentColor" stroke="none"/></svg>`;
const ICON_PAUSE = `<svg class="cl-svg" viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/></svg>`;
const ICON_AUDIO_ON = `<svg class="cl-svg" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9.5 9.5 0 0 1 0 13"/></svg>`;
const ICON_AUDIO_OFF = `<svg class="cl-svg" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`;
const ICON_HIDE = `<svg class="cl-svg" viewBox="0 0 24 24"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg>`;

export function createUI({ container, director, audio, layout = WORLD_LAYOUT }) {
  // Hard continuity rule: ZERO DOM HUD, chapter text, or overlays when ?export=1 or ?qa=1 is active
  if (isCaptureModeFromQuery()) {
    if (director?.setHudVisible) {
      director.setHudVisible(false);
    }
    return {
      root: null,
      update() {},
      setVisible() {},
      isVisible: () => false,
      dispose() {}
    };
  }

  injectStyles();

  const mountTarget = container || (typeof document !== 'undefined' ? document.body : null);
  const chapters = director?.getChapters ? director.getChapters() : [];
  const worldTitle = (layout?.worldName || 'The Continuum Lagoon').toUpperCase();

  let visible = !shouldStartHiddenFromQuery();
  let lastChapterIdx = -1;
  let fadeTimer = null;

  const root = document.createElement('div');
  root.className = 'cl-hud-root' + (visible ? '' : ' cl-hidden');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'World Navigation Controls');

  // --- Top-Left Caption ---
  const caption = document.createElement('div');
  caption.className = 'cl-caption';

  const eyebrow = document.createElement('div');
  eyebrow.className = 'cl-eyebrow';
  const worldLabel = document.createElement('span');
  worldLabel.textContent = worldTitle;
  const dotA = document.createElement('span');
  dotA.className = 'cl-eyebrow-dot';
  const actTag = document.createElement('span');
  actTag.className = 'cl-act-tag';
  actTag.textContent = 'ACT I';
  const dotB = document.createElement('span');
  dotB.className = 'cl-eyebrow-dot';
  const moodTag = document.createElement('span');
  moodTag.className = 'cl-mood-tag';
  moodTag.textContent = layout?.defaultMood?.name || 'Golden Hour';
  eyebrow.append(worldLabel, dotA, actTag, dotB, moodTag);

  const chapterBlock = document.createElement('div');
  chapterBlock.className = 'cl-chapter-block';
  const chapterTitleEl = document.createElement('div');
  chapterTitleEl.className = 'cl-chapter-title';
  chapterTitleEl.textContent = layout?.worldName || 'The Continuum Lagoon';
  const chapterSubEl = document.createElement('div');
  chapterSubEl.className = 'cl-chapter-sub';
  chapterSubEl.textContent = layout?.worldSubtitle || '';
  chapterBlock.append(chapterTitleEl, chapterSubEl);

  caption.append(eyebrow, chapterBlock);

  // --- Bottom-Center Glass Control Dock ---
  const dockWrap = document.createElement('div');
  dockWrap.className = 'cl-dock-wrap';

  const dock = document.createElement('div');
  dock.className = 'cl-dock';

  const progressTrack = document.createElement('div');
  progressTrack.className = 'cl-progress-track';
  const progressFill = document.createElement('div');
  progressFill.className = 'cl-progress-fill';
  progressTrack.appendChild(progressFill);

  // Tour / Explore Toggle
  const modeBtn = document.createElement('button');
  modeBtn.type = 'button';
  modeBtn.className = 'cl-btn cl-active';
  modeBtn.title = 'Toggle Cinematic Tour / Interactive Explorer (Space)';
  const modeLabel = document.createElement('span');
  modeLabel.textContent = 'Tour';
  const modeKbd = document.createElement('span');
  modeKbd.className = 'cl-kbd';
  modeKbd.textContent = 'Space';
  modeBtn.append(modeLabel, modeKbd);
  modeBtn.addEventListener('click', () => {
    director?.toggleMode?.();
  });

  // Pause / Play Toggle
  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'cl-btn cl-btn-icon';
  pauseBtn.title = 'Pause / Resume Tour (P)';
  pauseBtn.innerHTML = ICON_PAUSE;
  pauseBtn.addEventListener('click', () => {
    director?.togglePause?.();
  });

  const divA = document.createElement('span');
  divA.className = 'cl-divider';

  // Continuous 6-Act Jump Pills (1–6)
  const chapterContainer = document.createElement('div');
  chapterContainer.className = 'cl-chapters';
  const chapterBtns = [];
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cl-btn cl-btn-chapter' + (i === 0 ? ' cl-active' : '');
    const displayNum = i + 1;
    btn.textContent = String(displayNum);
    const actPrefix = ch.actCode ? `${ch.actCode} · ` : '';
    const timeRange =
      Number.isFinite(ch.startTime) && Number.isFinite(ch.endTime)
        ? ` (${Math.round(ch.startTime)}s–${Math.round(ch.endTime)}s)`
        : '';
    btn.title = `${displayNum}: ${actPrefix}${ch.title}${timeRange}`;
    btn.setAttribute('aria-label', `Jump to ${actPrefix}${ch.title}`);
    btn.addEventListener('click', () => {
      director?.jumpToChapter?.(i);
    });
    chapterContainer.appendChild(btn);
    chapterBtns.push(btn);
  }

  const divB = document.createElement('span');
  divB.className = 'cl-divider';

  // Audio Toggle (M)
  const audioBtn = document.createElement('button');
  audioBtn.type = 'button';
  audioBtn.className = 'cl-btn cl-btn-icon';
  audioBtn.title = 'Toggle Ambient Soundscape (M)';
  audioBtn.innerHTML = ICON_AUDIO_OFF;
  audioBtn.addEventListener('click', () => {
    audio?.toggle?.();
  });

  // Hide HUD Toggle (H)
  const hideBtn = document.createElement('button');
  hideBtn.type = 'button';
  hideBtn.className = 'cl-btn cl-btn-icon';
  hideBtn.title = 'Hide / Show HUD (H)';
  hideBtn.innerHTML = ICON_HIDE;
  hideBtn.addEventListener('click', () => {
    if (director?.setHudVisible) {
      director.setHudVisible(!visible);
    } else {
      setVisible(!visible);
    }
  });

  dock.append(
    progressTrack,
    modeBtn,
    pauseBtn,
    divA,
    chapterContainer,
    divB,
    audioBtn,
    hideBtn
  );
  dockWrap.appendChild(dock);
  root.append(caption, dockWrap);

  if (mountTarget) {
    mountTarget.appendChild(root);
  }

  // --- Visibility & Sync Helpers ---

  function setVisible(nextVisible) {
    visible = Boolean(nextVisible);
    root.classList.toggle('cl-hidden', !visible);
  }

  function syncAudioIcon() {
    const isMuted = audio ? audio.isMuted() : true;
    audioBtn.innerHTML = isMuted ? ICON_AUDIO_OFF : ICON_AUDIO_ON;
    audioBtn.classList.toggle('cl-active', !isMuted);
    audioBtn.setAttribute('aria-pressed', String(!isMuted));
  }

  function applyChapterCaption(chapter, moodName, act) {
    if (!chapter) return;
    if (moodName) {
      moodTag.textContent = moodName;
    }
    const actCode = chapter.actCode || act?.code || '';
    if (actCode) {
      actTag.textContent = actCode;
      actTag.style.display = '';
      dotB.style.display = '';
    } else {
      actTag.style.display = 'none';
      dotB.style.display = 'none';
    }

    if (chapter.index === lastChapterIdx) return;
    const isFirst = lastChapterIdx === -1;
    lastChapterIdx = chapter.index;

    if (isFirst) {
      chapterTitleEl.textContent = chapter.title;
      chapterSubEl.textContent = chapter.subtitle || chapter.fullName || '';
      return;
    }

    if (fadeTimer) clearTimeout(fadeTimer);
    chapterBlock.classList.add('cl-fading');
    fadeTimer = setTimeout(() => {
      chapterTitleEl.textContent = chapter.title;
      chapterSubEl.textContent = chapter.subtitle || chapter.fullName || '';
      chapterBlock.classList.remove('cl-fading');
      fadeTimer = null;
    }, 180);
  }

  function update(state) {
    if (!state) return;

    // Mode pill
    const isTour = state.mode === 'tour';
    modeLabel.textContent = isTour ? 'Tour' : 'Explore';
    modeBtn.classList.toggle('cl-active', isTour);

    // Pause button visibility & icon
    pauseBtn.style.display = isTour ? 'inline-flex' : 'none';
    pauseBtn.innerHTML = state.paused ? ICON_PLAY : ICON_PAUSE;
    pauseBtn.classList.toggle('cl-active', Boolean(state.paused));

    // Hairline progress bar
    progressTrack.classList.toggle('cl-explore-hidden', !isTour);
    if (isTour && Number.isFinite(state.progress)) {
      progressFill.style.width = `${(state.progress * 100).toFixed(2)}%`;
    }

    // Active chapter pill highlight
    const activeIdx = state.chapterIndex ?? 0;
    for (let i = 0; i < chapterBtns.length; i++) {
      chapterBtns[i].classList.toggle('cl-active', i === activeIdx);
    }

    applyChapterCaption(state.chapter, state.moodName, state.act);
  }

  // --- Keyboard Shortcuts ---

  function onKeyDown(e) {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.code === 'Space') {
      e.preventDefault();
      director?.toggleMode?.();
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      if (director?.setHudVisible) {
        director.setHudVisible(!visible);
      } else {
        setVisible(!visible);
      }
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      audio?.toggle?.();
    } else if (e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      director?.togglePause?.();
    } else if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < chapters.length) {
        e.preventDefault();
        director?.jumpToChapter?.(idx);
      }
    } else if (e.key === '0' && chapters.length > 0) {
      e.preventDefault();
      director?.jumpToChapter?.(0);
    } else if (e.code && /^(Digit|Numpad)[0-6]$/.test(e.code)) {
      const raw = Number(e.code.slice(-1));
      const idx = raw === 0 ? 0 : raw - 1;
      if (idx >= 0 && idx < chapters.length) {
        e.preventDefault();
        director?.jumpToChapter?.(idx);
      }
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
  }

  // Wire subscriptions
  const unsubState = director?.onStateChange ? director.onStateChange(update) : null;
  const unsubHud = director?.onHudVisibilityChange ? director.onHudVisibilityChange(setVisible) : null;
  const unsubAudio = audio?.onChange ? audio.onChange(syncAudioIcon) : null;

  // Enforce initial query-param visibility into director state
  if (!visible && director?.setHudVisible) {
    director.setHudVisible(false);
  }

  syncAudioIcon();
  if (director?.getState) {
    update(director.getState());
  }

  function dispose() {
    if (fadeTimer) clearTimeout(fadeTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown);
    }
    if (unsubState) unsubState();
    if (unsubHud) unsubHud();
    if (unsubAudio) unsubAudio();
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  return {
    root,
    update,
    setVisible,
    isVisible: () => visible,
    dispose
  };
}
