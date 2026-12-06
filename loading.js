/* Hotel OS — lightweight loading experience, reusable across pages.
 * Uses CSS custom properties from the existing design system.
 * No framework, no external dependencies, respects prefers-reduced-motion. */
(() => {
  'use strict';

  // Guard against non-browser environments (e.g., Node test runners)
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    window.HotelLoading = { createLoadingController: () => { throw new Error('HotelLoading requires a browser environment'); } };
    return;
  }

  const NS = 'hotel-loading';
  const styleId = `${NS}-styles`;

  // Inject shared styles once (defensive: test mocks may lack document.head)
  if (document.head && !document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      :root {
        --loading-accent: var(--wine, #82283a);
        --loading-wash: var(--cream, #f7f3ee);
        --loading-ink: var(--ink, #201b1a);
        --loading-muted: var(--muted, #706760);
        --loading-line: var(--line, #e8e0d8);
        --loading-paper: var(--paper, #fffdfa);
      }
      html[data-hotel-theme=graphite] {
        --loading-accent: var(--wine, #d6b58a);
        --loading-wash: var(--forest2, #2b2926);
        --loading-ink: var(--ink, #f5f1ea);
        --loading-muted: var(--muted, #c6bfb4);
        --loading-line: var(--line, #464039);
        --loading-paper: var(--paper, #20201f);
      }
      html[data-hotel-theme=pearl] {
        --loading-accent: var(--wine, #315f73);
        --loading-wash: var(--cream, #f4f6f7);
        --loading-ink: var(--ink, #263440);
        --loading-muted: var(--muted, #63717c);
        --loading-line: var(--line, #dce2e6);
        --loading-paper: var(--paper, #ffffff);
      }

      .${NS}-region {
        position: relative;
      }
      .${NS}-region[aria-busy="true"] {
        cursor: progress;
      }

      .${NS}-indicator {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 2.5rem;
        font-weight: 600;
        font-size: 0.875rem;
        color: var(--loading-ink);
      }
      .${NS}-indicator[aria-hidden="true"] {
        display: none;
      }

      .${NS}-bars {
        display: flex;
        align-items: flex-end;
        gap: 3px;
        width: 28px;
        flex: none;
        color: var(--loading-accent);
      }
      .${NS}-bars i {
        display: block;
        width: 4px;
        height: 16px;
        border-radius: 4px;
        background: currentColor;
        transform-origin: bottom;
        opacity: 0.6;
      }
      .${NS}-bars i:first-child { transform: scaleY(0.45); }
      .${NS}-bars i:nth-child(2) { transform: scaleY(0.7); }
      .${NS}-bars i:nth-child(3) { transform: scaleY(1); }

      @media (prefers-reduced-motion: no-preference) {
        .${NS}-region[data-phase="loading"] .${NS}-bars i {
          animation: ${NS}-pulse 1.1s ease-in-out infinite;
        }
        .${NS}-region[data-phase="loading"] .${NS}-bars i:nth-child(2) {
          animation-delay: 80ms;
        }
        .${NS}-region[data-phase="loading"] .${NS}-bars i:nth-child(3) {
          animation-delay: 160ms;
        }
        .${NS}-region[data-phase="loading"] .${NS}-spinner {
          animation: ${NS}-spin 0.9s linear infinite;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .${NS}-bars i,
        .${NS}-spinner {
          animation: none !important;
        }
      }

      @keyframes ${NS}-pulse {
        0%, 100% { transform: scaleY(0.4); opacity: 0.5; }
        50% { transform: scaleY(1); opacity: 1; }
      }
      @keyframes ${NS}-spin {
        to { transform: rotate(360deg); }
      }

      .${NS}-spinner {
        display: inline-block;
        width: 1.25rem;
        height: 1.25rem;
        border: 2px solid var(--loading-line);
        border-top-color: var(--loading-accent);
        border-radius: 50%;
        flex: none;
      }

      .${NS}-skeleton {
        display: grid;
        gap: 10px;
        margin-top: 12px;
      }
      .${NS}-skeleton[hidden] { display: none !important; }
      .${NS}-skeleton i {
        display: block;
        height: 14px;
        border-radius: 6px;
        background: var(--loading-wash);
      }
      .${NS}-skeleton i:first-child { width: 60%; }
      .${NS}-skeleton i:last-child { width: 38%; }

      @media (prefers-reduced-motion: no-preference) {
        .${NS}-skeleton i {
          animation: ${NS}-breathe 1.6s ease-in-out infinite;
        }
        .${NS}-skeleton i:nth-child(2) { animation-delay: 0.15s; }
        .${NS}-skeleton i:nth-child(3) { animation-delay: 0.3s; }
      }
      @keyframes ${NS}-breathe {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.4; }
      }

      .${NS}-status {
        margin: 0;
        line-height: 1.5;
        min-height: 1.4em;
        color: var(--loading-ink);
        font-weight: 600;
        font-size: 0.9375rem;
      }
      .${NS}-status.error {
        color: #842f2f;
      }
      .${NS}-status.success {
        color: var(--loading-accent);
      }

      .${NS}-guidance {
        margin-top: 0.75rem;
        color: var(--loading-muted);
        font-size: 0.8125rem;
        line-height: 1.5;
      }
      .${NS}-guidance[hidden] { display: none !important; }

      .${NS}-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin-top: 1rem;
      }
      .${NS}-actions[hidden] { display: none !important; }
      .${NS}-actions button {
        font: inherit;
        font-weight: 650;
        min-height: 2.5rem;
        border: 1px solid var(--loading-line);
        border-radius: 0.5rem;
        padding: 0.5rem 0.875rem;
        color: var(--loading-ink);
        background: var(--loading-paper);
        cursor: pointer;
      }
      .${NS}-actions button:not(:disabled):hover {
        border-color: var(--loading-accent);
      }
      .${NS}-actions button:focus-visible {
        outline: 3px solid var(--loading-accent);
        outline-offset: 3px;
      }
      .${NS}-actions button.primary {
        background: var(--loading-accent);
        border-color: var(--loading-accent);
        color: white;
      }
      .${NS}-actions button.primary:not(:disabled):hover {
        filter: brightness(0.95);
      }
      .${NS}-actions button:disabled,
      .${NS}-actions button[aria-disabled="true"] {
        opacity: 0.6;
        cursor: not-allowed;
      }
    `;
    document.head.appendChild(style);
  }

  /**
   * Creates a loading controller for a region.
   * @param {Object} options
   * @param {HTMLElement} options.region - The region element (will get aria-busy, data-phase)
   * @param {HTMLElement} options.statusEl - Element for status text (role=status, aria-live=polite)
   * @param {HTMLElement} [options.skeletonEl] - Skeleton placeholder (hidden when not loading)
   * @param {HTMLElement} [options.contentEl] - Main content (hidden during loading)
   * @param {HTMLElement} [options.guidanceEl] - Guidance text element
   * @param {HTMLElement} [options.actionsEl] - Actions container (retry buttons, etc.)
   * @param {string} [options.indicatorType='bars'] - 'bars' | 'spinner' | 'both'
   * @param {number} [options.skeletonDelay=180] - ms before showing skeleton
   * @param {number} [options.longWaitThreshold=1800] - ms before "still working" message
   */
  function createLoadingController({
    region,
    statusEl,
    skeletonEl,
    contentEl,
    guidanceEl,
    actionsEl,
    indicatorType = 'bars',
    skeletonDelay = 180,
    longWaitThreshold = 1800,
  }) {
    if (!region || !statusEl) {
      throw new Error(`${NS}: region and statusEl are required`);
    }

    // Build indicator
    let indicatorHtml = '';
    if (indicatorType === 'bars' || indicatorType === 'both') {
      indicatorHtml += `<span class="${NS}-bars" aria-hidden="true"><i></i><i></i><i></i></span>`;
    }
    if (indicatorType === 'spinner' || indicatorType === 'both') {
      indicatorHtml += `<span class="${NS}-spinner" aria-hidden="true"></span>`;
    }
    const indicator = document.createElement('span');
    indicator.className = `${NS}-indicator`;
    indicator.setAttribute('aria-hidden', 'true');
    indicator.innerHTML = indicatorHtml;

    // Insert indicator before status text if not already present
    if (!statusEl.querySelector(`.${NS}-indicator`)) {
      statusEl.prepend(indicator);
    }

    // Ensure ARIA on status
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    statusEl.setAttribute('aria-atomic', 'true');
    statusEl.classList.add(`${NS}-status`);

    // Ensure ARIA on region
    region.setAttribute('aria-busy', 'false');

    // Hide skeleton initially
    if (skeletonEl) {
      skeletonEl.setAttribute('aria-hidden', 'true');
      skeletonEl.hidden = true;
      skeletonEl.classList.add(`${NS}-skeleton`);
    }

    // Hide content initially if loading
    if (contentEl) {
      contentEl.hidden = false;
    }

    // Hide guidance initially
    if (guidanceEl) {
      guidanceEl.classList.add(`${NS}-guidance`);
    }

    // Setup actions
    if (actionsEl) {
      actionsEl.classList.add(`${NS}-actions`);
    }

    let phase = 'idle';
    let longWaitTimer = null;
    let skeletonTimer = null;
    let version = 0;

    function setPhase(nextPhase, statusText, options = {}) {
      phase = nextPhase;
      region.dataset.phase = nextPhase;
      region.setAttribute('aria-busy', nextPhase === 'loading');

      if (statusText !== undefined) {
        statusEl.textContent = statusText;
        statusEl.prepend(indicator);
      }
      statusEl.classList.remove('error', 'success');
      if (options.error) statusEl.classList.add('error');
      if (options.success) statusEl.classList.add('success');

      // Skeleton visibility
      if (skeletonEl) {
        if (nextPhase === 'loading') {
          clearTimeout(skeletonTimer);
          skeletonTimer = setTimeout(() => {
            skeletonEl.hidden = false;
            skeletonEl.setAttribute('aria-hidden', 'false');
          }, skeletonDelay);
        } else {
          clearTimeout(skeletonTimer);
          skeletonEl.hidden = true;
          skeletonEl.setAttribute('aria-hidden', 'true');
        }
      }

      // Content visibility
      if (contentEl) {
        contentEl.hidden = nextPhase === 'loading';
      }

      // Guidance
      if (guidanceEl) {
        if (options.guidance) {
          guidanceEl.textContent = options.guidance;
          guidanceEl.hidden = false;
        } else {
          guidanceEl.hidden = true;
        }
      }

      // Long wait message
      clearTimeout(longWaitTimer);
      if (nextPhase === 'loading' && longWaitThreshold > 0) {
        longWaitTimer = setTimeout(() => {
          if (phase === 'loading') {
            statusEl.textContent = 'Still working…';
            statusEl.prepend(indicator);
          }
        }, longWaitThreshold);
      }

      // Actions
      if (actionsEl && options.actions) {
        actionsEl.innerHTML = '';
        options.actions.forEach(({ label, primary = false, disabled = false, onClick }) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = label;
          btn.disabled = disabled;
          if (primary) btn.classList.add('primary');
          btn.addEventListener('click', onClick);
          actionsEl.appendChild(btn);
        });
        actionsEl.hidden = false;
      } else if (actionsEl) {
        actionsEl.hidden = true;
      }
    }

    return {
      start(statusText = 'Working…', opts = {}) {
        version++;
        setPhase('loading', statusText, opts);
      },
      success(statusText = 'Done', opts = {}) {
        version++;
        setPhase('ready', statusText, { success: true, ...opts });
      },
      error(statusText = 'Something went wrong', opts = {}) {
        version++;
        setPhase('error', statusText, { error: true, ...opts });
      },
      idle(statusText = 'Ready', opts = {}) {
        version++;
        setPhase('idle', statusText, opts);
      },
      getPhase() { return phase; },
      setGuidance(text) {
        if (guidanceEl) {
          guidanceEl.textContent = text;
          guidanceEl.hidden = false;
        }
      },
      setActions(actions) {
        if (actionsEl) {
          actionsEl.innerHTML = '';
          actions.forEach(({ label, primary = false, disabled = false, onClick }) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.disabled = disabled;
            if (primary) btn.classList.add('primary');
            btn.addEventListener('click', onClick);
            actionsEl.appendChild(btn);
          });
          actionsEl.hidden = false;
        }
      },
      clearActions() {
        if (actionsEl) {
          actionsEl.hidden = true;
          actionsEl.innerHTML = '';
        }
      },
      destroy() {
        clearTimeout(longWaitTimer);
        clearTimeout(skeletonTimer);
        region.removeAttribute('data-phase');
        region.setAttribute('aria-busy', 'false');
      },
    };
  }

  // Export
  window.HotelLoading = { createLoadingController };
})();