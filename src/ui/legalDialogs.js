/**
 * Controller for the bottom-left footer ("About", "Terms & Conditions",
 * "Privacy", "Credits") and its tabbed modal dialog.
 */

const SECTIONS = {
  about: {
    kicker: 'EAGLE EYES · PLATFORM OVERVIEW',
    title: 'About Eagle Eyes',
  },
  terms: {
    kicker: 'EAGLE EYES · TERMS OF USE',
    title: 'Terms & Conditions',
  },
  privacy: {
    kicker: 'EAGLE EYES · PRIVACY NOTICE',
    title: 'Privacy Policy',
  },
  credits: {
    kicker: 'EAGLE EYES · DATA & ENGINE ATTRIBUTION',
    title: 'Credits & Data Attribution',
  },
};

/**
 * Bind footer buttons, modal tabs, backdrop/close button, and Escape handling.
 * Returns a cleanup callback and registers it with `lifetime` when provided.
 */
export function bindLegalDialogs({
  document = globalThis.document,
  lifetime = null,
} = {}) {
  const footer = document?.getElementById?.('app-footer');
  const dialog = document?.getElementById?.('legal-dialog');
  const backdrop = document?.getElementById?.('legal-dialog-backdrop');
  if (!footer || !dialog || !backdrop) return () => {};

  const kicker = document.getElementById('legal-dialog-kicker');
  const title = document.getElementById('legal-dialog-title');
  const closeBtn = dialog.querySelector('[data-legal-close]');
  const triggers = [...footer.querySelectorAll('[data-legal-open]')];
  const tabs = [...dialog.querySelectorAll('[data-legal-tab]')];
  const panels = [...dialog.querySelectorAll('[data-legal-panel]')];

  let activeSection = 'about';
  let lastTrigger = null;
  let isOpen = false;
  const cleanups = [];

  const listen = (node, type, handler, options) => {
    if (!node?.addEventListener) return;
    node.addEventListener(type, handler, options);
    cleanups.push(() => node.removeEventListener(type, handler, options));
  };

  const selectSection = (sectionKey) => {
    const meta = SECTIONS[sectionKey] || SECTIONS.about;
    activeSection = SECTIONS[sectionKey] ? sectionKey : 'about';
    if (kicker) kicker.textContent = meta.kicker;
    if (title) title.textContent = meta.title;

    for (const tab of tabs) {
      const match = tab.dataset.legalTab === activeSection;
      tab.setAttribute('aria-selected', match ? 'true' : 'false');
      tab.classList.toggle('active', match);
    }
    for (const panel of panels) {
      const match = panel.dataset.legalPanel === activeSection;
      panel.hidden = !match;
    }
  };

  const open = (sectionKey, trigger = null) => {
    selectSection(sectionKey);
    lastTrigger = trigger;
    isOpen = true;
    backdrop.hidden = false;
    dialog.hidden = false;
    // Force layout before adding .visible so CSS transition animates smoothly.
    void dialog.offsetWidth;
    backdrop.classList.add('visible');
    dialog.classList.add('visible');
    for (const btn of triggers) {
      btn.setAttribute(
        'aria-expanded',
        btn.dataset.legalOpen === activeSection ? 'true' : 'false',
      );
    }
    closeBtn?.focus?.();
  };

  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    backdrop.classList.remove('visible');
    dialog.classList.remove('visible');
    backdrop.hidden = true;
    dialog.hidden = true;
    for (const btn of triggers) {
      btn.setAttribute('aria-expanded', 'false');
    }
    const target = lastTrigger;
    lastTrigger = null;
    target?.focus?.();
  };

  for (const btn of triggers) {
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-controls', dialog.id);
    btn.setAttribute('aria-expanded', 'false');
    listen(btn, 'click', () => {
      const key = btn.dataset.legalOpen;
      if (isOpen && activeSection === key) close();
      else open(key, btn);
    });
  }

  for (const tab of tabs) {
    listen(tab, 'click', () => {
      selectSection(tab.dataset.legalTab);
    });
  }

  listen(closeBtn, 'click', close);
  listen(backdrop, 'click', close);
  listen(document, 'keydown', (event) => {
    if (!isOpen || event.key !== 'Escape' || event.defaultPrevented) return;
    // If Cesium's "Data attribution" lightbox is open on top, let it handle Escape first.
    const lightboxOverlay = document.querySelector(
      '.cesium-credit-lightbox-overlay',
    );
    if (
      lightboxOverlay &&
      getComputedStyle(lightboxOverlay).display !== 'none'
    ) {
      return;
    }
    event.preventDefault();
    close();
  });

  const dispose = () => {
    close();
    for (const fn of cleanups.splice(0)) fn();
  };
  lifetime?.add?.(dispose);
  return dispose;
}

