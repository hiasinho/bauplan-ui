// Progressive enhancements for BauplanUI display, code, scroller, and questionnaire components.
// Isolated IIFE, idempotent across repeated asset evaluation and Turbo visits.
(() => {
  const key = Symbol.for('bauplan_ui.display.v1');
  if (document[key]) return;
  document[key] = true;

  const copyTimers = new WeakMap();
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function extractCode(block) {
    const lineNodes = block.querySelectorAll('[data-bpu-code-line]');
    if (lineNodes.length) {
      return Array.from(lineNodes, el => el.textContent).join('\n');
    }
    const source = block.querySelector('[data-bpu-code-source] code') || block.querySelector('[data-bpu-code-source]');
    return source ? source.textContent : '';
  }

  async function writeClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // Fall through to legacy copy path for non-secure or file:// origins.
      }
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'bpu-sr';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    area.remove();
    return ok;
  }

  function resetCopyButton(btn) {
    const timer = copyTimers.get(btn);
    if (timer) {
      clearTimeout(timer);
      copyTimers.delete(btn);
    }
    delete btn.dataset.state;
    const label = btn.querySelector('[data-bpu-copy-label]');
    if (label) label.textContent = window.BauplanUI?.message?.(btn, 'copy') || 'Copy';
    const live = btn.closest('.bpu-code-tools')?.querySelector('[data-bpu-copy-live]');
    if (live) live.textContent = '';
  }

  function resetJump(scroller, jump) {
    scroller.dataset.bpuUnread = '0';
    const label = jump.querySelector('[data-bpu-scroller-label]');
    if (label) label.textContent = window.BauplanUI?.message?.(scroller, 'latest') || 'Latest';
    jump.setAttribute('aria-label', window.BauplanUI?.message?.(scroller, 'jump_latest') || 'Jump to latest messages');
    jump.hidden = true;
  }

  function syncScroller(scroller) {
    const viewport = scroller.querySelector('[data-bpu-scroller-viewport]');
    const jump = scroller.querySelector('[data-bpu-scroller-jump]');
    if (!viewport || !jump) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    const unread = parseInt(scroller.dataset.bpuUnread || '0', 10) || 0;
    const scrollable = viewport.scrollHeight > viewport.clientHeight + 8;
    if (distance <= 24) {
      if (unread || !jump.hidden) resetJump(scroller, jump);
    } else if (distance > 48 && scrollable) {
      jump.hidden = false;
    } else if (unread > 0) {
      jump.hidden = false;
    }
  }

  function initScrollers(root = document) {
    root.querySelectorAll('.bpu [data-bpu-scroller]').forEach(scroller => {
      const viewport = scroller.querySelector('[data-bpu-scroller-viewport]');
      if (!viewport) return;
      const unread = parseInt(scroller.dataset.bpuUnread || '0', 10) || 0;
      if (scroller.dataset.bpuStick === 'true' && unread === 0 && !scroller.dataset.bpuInit) {
        viewport.scrollTop = viewport.scrollHeight;
      }
      scroller.dataset.bpuInit = 'true';
      syncScroller(scroller);
    });
  }

  function updateQuestionnaireCounts(root) {
    const steps = Array.from(root.querySelectorAll('[data-bpu-q-step]'));
    const status = root.querySelector('[data-bpu-q-status]');
    if (!status || root.dataset.state === 'submitted') return;
    if (root.dataset.bpuMode === 'stepped') {
      const step = parseInt(root.dataset.bpuStep || '0', 10) || 0;
      status.textContent = window.BauplanUI?.message?.(root, 'step', {step: step + 1, total: steps.length}) || `Step ${step + 1} of ${steps.length}`;
      return;
    }
    const answered = steps.filter(fs =>
      fs.querySelector('input[type="radio"]:checked, input[type="checkbox"]:checked')
    ).length;
    status.textContent = window.BauplanUI?.message?.(root, 'answered', {count: answered, total: steps.length}) || `${answered} / ${steps.length} answered`;
  }

  function setQuestionnaireStep(root, nextIndex) {
    const steps = Array.from(root.querySelectorAll('[data-bpu-q-step]'));
    if (!steps.length) return;
    const index = Math.max(0, Math.min(nextIndex, steps.length - 1));
    root.dataset.bpuStep = String(index);
    steps.forEach((fs, idx) => { fs.hidden = idx !== index; });
    const prev = root.querySelector('[data-bpu-q-prev]');
    const next = root.querySelector('[data-bpu-q-next]');
    const submit = root.querySelector('[data-bpu-q-submit]');
    if (prev) prev.disabled = index === 0;
    if (next) next.hidden = index >= steps.length - 1;
    if (submit) submit.hidden = index < steps.length - 1;
    updateQuestionnaireCounts(root);
    const focusable = steps[index].querySelector('input:not(:disabled), button:not(:disabled)');
    if (focusable) focusable.focus();
  }

  document.addEventListener('click', event => {
    // Dismissible alert
    const dismiss = event.target.closest('.bpu [data-bpu-dismiss="alert"]');
    if (dismiss) {
      const alert = dismiss.closest('.bpu-alert');
      if (alert) {
        alert.hidden = true;
        alert.dispatchEvent(new CustomEvent('bauplan-ui:dismiss', {bubbles: true}));
      }
      return;
    }

    // Code block copy
    const copyBtn = event.target.closest('.bpu [data-bpu-copy="code"]');
    if (copyBtn) {
      const block = copyBtn.closest('.bpu-code-block');
      if (!block) return;
      const text = extractCode(block);
      writeClipboard(text).then(ok => {
        if (!ok) return;
        const prev = copyTimers.get(copyBtn);
        if (prev) clearTimeout(prev);
        copyBtn.dataset.state = 'copied';
        const label = copyBtn.querySelector('[data-bpu-copy-label]');
        if (label) label.textContent = window.BauplanUI?.message?.(copyBtn, 'copied') || 'Copied';
        const live = copyBtn.closest('.bpu-code-tools')?.querySelector('[data-bpu-copy-live]');
        if (live) live.textContent = window.BauplanUI?.message?.(copyBtn, 'copied_live') || 'Copied to clipboard';
        copyBtn.dispatchEvent(new CustomEvent('bauplan-ui:copy', {bubbles: true, detail: {length: text.length}}));
        copyTimers.set(copyBtn, setTimeout(() => resetCopyButton(copyBtn), 1800));
      });
      return;
    }

    // Message scroller jump-to-latest
    const jumpBtn = event.target.closest('.bpu [data-bpu-scroller-jump]');
    if (jumpBtn) {
      const scroller = jumpBtn.closest('[data-bpu-scroller]');
      const viewport = scroller?.querySelector('[data-bpu-scroller-viewport]');
      if (!scroller || !viewport) return;
      viewport.scrollTo({
        top: viewport.scrollHeight,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
      resetJump(scroller, jumpBtn);
      viewport.focus({preventScroll: true});
      return;
    }

    // Stepped questionnaire navigation
    const prevBtn = event.target.closest('.bpu [data-bpu-q-prev]');
    if (prevBtn) {
      const root = prevBtn.closest('[data-bpu-questionnaire]');
      if (root) setQuestionnaireStep(root, (parseInt(root.dataset.bpuStep || '0', 10) || 0) - 1);
      return;
    }
    const nextBtn = event.target.closest('.bpu [data-bpu-q-next]');
    if (nextBtn) {
      const root = nextBtn.closest('[data-bpu-questionnaire]');
      if (root) setQuestionnaireStep(root, (parseInt(root.dataset.bpuStep || '0', 10) || 0) + 1);
      return;
    }
  });

  document.addEventListener('change', event => {
    const root = event.target.closest?.('.bpu [data-bpu-questionnaire]');
    if (root) updateQuestionnaireCounts(root);
  });

  document.addEventListener('scroll', event => {
    const viewport = event.target;
    if (viewport instanceof Element && viewport.matches('.bpu [data-bpu-scroller-viewport]')) {
      const scroller = viewport.closest('[data-bpu-scroller]');
      if (scroller) syncScroller(scroller);
    }
  }, true);

  document.addEventListener('keydown', event => {
    const viewport = event.target instanceof Element ? event.target.closest('.bpu [data-bpu-scroller-viewport]') : null;
    if (!viewport || event.target !== viewport) return;
    if (event.key === 'End') {
      event.preventDefault();
      viewport.scrollTo({top: viewport.scrollHeight, behavior: prefersReducedMotion() ? 'auto' : 'smooth'});
    } else if (event.key === 'Home') {
      event.preventDefault();
      viewport.scrollTo({top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth'});
    }
  });

  document.addEventListener('turbo:before-cache', () => {
    document.querySelectorAll('.bpu [data-bpu-copy="code"]').forEach(resetCopyButton);
    document.querySelectorAll('.bpu [data-bpu-scroller]').forEach(el => { delete el.dataset.bpuInit; });
  });

  document.addEventListener('turbo:load', () => initScrollers());
  document.addEventListener('turbo:morph', () => initScrollers());

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initScrollers(), {once: true});
  } else {
    initScrollers();
  }
})();
