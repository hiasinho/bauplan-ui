// Progressive enhancements for Timbre display, code, scroller, and questionnaire components.
// Isolated IIFE, idempotent across repeated asset evaluation and Turbo visits.
(() => {
  const key = Symbol.for('timbre.display.v1');
  if (document[key]) return;
  document[key] = true;

  const copyTimers = new WeakMap();
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function extractCode(block) {
    const lineNodes = block.querySelectorAll('[data-tmb-code-line]');
    if (lineNodes.length) {
      return Array.from(lineNodes, el => el.textContent).join('\n');
    }
    const source = block.querySelector('[data-tmb-code-source] code') || block.querySelector('[data-tmb-code-source]');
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
    area.className = 'tmb-sr';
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
    const label = btn.querySelector('[data-tmb-copy-label]');
    if (label) label.textContent = 'Copy';
    const live = btn.closest('.tmb-code-tools')?.querySelector('[data-tmb-copy-live]');
    if (live) live.textContent = '';
  }

  function syncScroller(scroller) {
    const viewport = scroller.querySelector('[data-tmb-scroller-viewport]');
    const jump = scroller.querySelector('[data-tmb-scroller-jump]');
    if (!viewport || !jump) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    const unread = parseInt(scroller.dataset.tmbUnread || '0', 10) || 0;
    const scrollable = viewport.scrollHeight > viewport.clientHeight + 8;
    if (distance <= 24) {
      scroller.dataset.tmbUnread = '0';
      const lbl = jump.querySelector('[data-tmb-scroller-label]');
      if (lbl) lbl.textContent = 'Latest';
      jump.hidden = true;
    } else if (distance > 48 && scrollable) {
      jump.hidden = false;
    } else if (unread > 0) {
      jump.hidden = false;
    }
  }

  function initScrollers(root = document) {
    root.querySelectorAll('.tmb [data-tmb-scroller]').forEach(scroller => {
      const viewport = scroller.querySelector('[data-tmb-scroller-viewport]');
      if (!viewport) return;
      const unread = parseInt(scroller.dataset.tmbUnread || '0', 10) || 0;
      if (scroller.dataset.tmbStick === 'true' && unread === 0 && !scroller.dataset.tmbInit) {
        viewport.scrollTop = viewport.scrollHeight;
      }
      scroller.dataset.tmbInit = 'true';
      syncScroller(scroller);
    });
  }

  function updateQuestionnaireCounts(root) {
    const steps = Array.from(root.querySelectorAll('[data-tmb-q-step]'));
    const status = root.querySelector('[data-tmb-q-status]');
    if (!status || root.dataset.state === 'submitted') return;
    if (root.dataset.tmbMode === 'stepped') {
      const step = parseInt(root.dataset.tmbStep || '0', 10) || 0;
      status.textContent = `Step ${step + 1} of ${steps.length}`;
      return;
    }
    const answered = steps.filter(fs =>
      fs.querySelector('input[type="radio"]:checked, input[type="checkbox"]:checked')
    ).length;
    status.textContent = `${answered} / ${steps.length} answered`;
  }

  function setQuestionnaireStep(root, nextIndex) {
    const steps = Array.from(root.querySelectorAll('[data-tmb-q-step]'));
    if (!steps.length) return;
    const index = Math.max(0, Math.min(nextIndex, steps.length - 1));
    root.dataset.tmbStep = String(index);
    steps.forEach((fs, idx) => { fs.hidden = idx !== index; });
    const prev = root.querySelector('[data-tmb-q-prev]');
    const next = root.querySelector('[data-tmb-q-next]');
    const submit = root.querySelector('[data-tmb-q-submit]');
    if (prev) prev.disabled = index === 0;
    if (next) next.hidden = index >= steps.length - 1;
    if (submit) submit.hidden = index < steps.length - 1;
    updateQuestionnaireCounts(root);
    const focusable = steps[index].querySelector('input:not(:disabled), button:not(:disabled)');
    if (focusable) focusable.focus();
  }

  document.addEventListener('click', event => {
    // Dismissible alert
    const dismiss = event.target.closest('.tmb [data-tmb-dismiss="alert"]');
    if (dismiss) {
      const alert = dismiss.closest('.tmb-alert');
      if (alert) {
        alert.hidden = true;
        alert.dispatchEvent(new CustomEvent('timbre:dismiss', {bubbles: true}));
      }
      return;
    }

    // Code block copy
    const copyBtn = event.target.closest('.tmb [data-tmb-copy="code"]');
    if (copyBtn) {
      const block = copyBtn.closest('.tmb-code-block');
      if (!block) return;
      const text = extractCode(block);
      writeClipboard(text).then(ok => {
        if (!ok) return;
        const prev = copyTimers.get(copyBtn);
        if (prev) clearTimeout(prev);
        copyBtn.dataset.state = 'copied';
        const label = copyBtn.querySelector('[data-tmb-copy-label]');
        if (label) label.textContent = 'Copied';
        const live = copyBtn.closest('.tmb-code-tools')?.querySelector('[data-tmb-copy-live]');
        if (live) live.textContent = 'Copied to clipboard';
        copyBtn.dispatchEvent(new CustomEvent('timbre:copy', {bubbles: true, detail: {length: text.length}}));
        copyTimers.set(copyBtn, setTimeout(() => resetCopyButton(copyBtn), 1800));
      });
      return;
    }

    // Message scroller jump-to-latest
    const jumpBtn = event.target.closest('.tmb [data-tmb-scroller-jump]');
    if (jumpBtn) {
      const scroller = jumpBtn.closest('[data-tmb-scroller]');
      const viewport = scroller?.querySelector('[data-tmb-scroller-viewport]');
      if (!scroller || !viewport) return;
      viewport.scrollTo({
        top: viewport.scrollHeight,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
      scroller.dataset.tmbUnread = '0';
      const lbl = jumpBtn.querySelector('[data-tmb-scroller-label]');
      if (lbl) lbl.textContent = 'Latest';
      jumpBtn.hidden = true;
      viewport.focus({preventScroll: true});
      return;
    }

    // Stepped questionnaire navigation
    const prevBtn = event.target.closest('.tmb [data-tmb-q-prev]');
    if (prevBtn) {
      const root = prevBtn.closest('[data-tmb-questionnaire]');
      if (root) setQuestionnaireStep(root, (parseInt(root.dataset.tmbStep || '0', 10) || 0) - 1);
      return;
    }
    const nextBtn = event.target.closest('.tmb [data-tmb-q-next]');
    if (nextBtn) {
      const root = nextBtn.closest('[data-tmb-questionnaire]');
      if (root) setQuestionnaireStep(root, (parseInt(root.dataset.tmbStep || '0', 10) || 0) + 1);
      return;
    }
  });

  document.addEventListener('change', event => {
    const root = event.target.closest?.('.tmb [data-tmb-questionnaire]');
    if (root) updateQuestionnaireCounts(root);
  });

  document.addEventListener('scroll', event => {
    const viewport = event.target;
    if (viewport instanceof Element && viewport.matches('.tmb [data-tmb-scroller-viewport]')) {
      const scroller = viewport.closest('[data-tmb-scroller]');
      if (scroller) syncScroller(scroller);
    }
  }, true);

  document.addEventListener('keydown', event => {
    const viewport = event.target instanceof Element ? event.target.closest('.tmb [data-tmb-scroller-viewport]') : null;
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
    document.querySelectorAll('.tmb [data-tmb-copy="code"]').forEach(resetCopyButton);
    document.querySelectorAll('.tmb [data-tmb-scroller]').forEach(el => { delete el.dataset.tmbInit; });
  });

  document.addEventListener('turbo:load', () => initScrollers());
  document.addEventListener('turbo:morph', () => initScrollers());

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initScrollers(), {once: true});
  } else {
    initScrollers();
  }
})();
