import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindLegalDialogs } from './legalDialogs.js';

function makeElement(tag = 'div', dataset = {}) {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  return {
    tagName: tag.toUpperCase(),
    id: '',
    hidden: false,
    textContent: '',
    dataset: { ...dataset },
    focused: false,
    offsetWidth: 100,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c),
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, event = {}) {
      const ev = {
        key: '',
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...event,
      };
      for (const fn of [...(listeners.get(type) || [])]) fn(ev);
      return ev;
    },
    focus() {
      this.focused = true;
    },
  };
}

function createFixture() {
  const docListeners = new Map();
  const triggers = ['about', 'terms', 'privacy', 'credits'].map((k) =>
    makeElement('button', { legalOpen: k }),
  );
  const tabs = ['about', 'terms', 'privacy', 'credits'].map((k) =>
    makeElement('button', { legalTab: k }),
  );
  const panels = ['about', 'terms', 'privacy', 'credits'].map((k) => {
    const p = makeElement('section', { legalPanel: k });
    p.hidden = true;
    return p;
  });
  const closeBtn = makeElement('button');
  const kicker = makeElement('span');
  const title = makeElement('h2');
  const backdrop = makeElement('div');
  backdrop.hidden = true;
  const dialog = makeElement('aside');
  dialog.id = 'legal-dialog';
  dialog.hidden = true;
  dialog.querySelector = (sel) => (sel === '[data-legal-close]' ? closeBtn : null);
  dialog.querySelectorAll = (sel) => {
    if (sel === '[data-legal-tab]') return tabs;
    if (sel === '[data-legal-panel]') return panels;
    return [];
  };
  const footer = makeElement('nav');
  footer.querySelectorAll = (sel) =>
    sel === '[data-legal-open]' ? triggers : [];

  const doc = {
    getElementById(id) {
      if (id === 'app-footer') return footer;
      if (id === 'legal-dialog') return dialog;
      if (id === 'legal-dialog-backdrop') return backdrop;
      if (id === 'legal-dialog-kicker') return kicker;
      if (id === 'legal-dialog-title') return title;
      return null;
    },
    querySelector: () => null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, event = {}) {
      const ev = {
        key: '',
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...event,
      };
      for (const fn of [...(docListeners.get(type) || [])]) fn(ev);
      return ev;
    },
  };

  return { doc, triggers, tabs, panels, closeBtn, kicker, title, backdrop, dialog };
}

test('footer buttons open their respective dialog sections and close on Escape', () => {
  const f = createFixture();
  const dispose = bindLegalDialogs({ document: f.doc });

  // Open Credits
  f.triggers[3].dispatch('click');
  assert.equal(f.dialog.hidden, false);
  assert.equal(f.backdrop.hidden, false);
  assert.equal(f.dialog.classList.contains('visible'), true);
  assert.equal(f.title.textContent, 'Credits & Data Attribution');
  assert.equal(f.panels[3].hidden, false);
  assert.equal(f.panels[0].hidden, true);
  assert.equal(f.closeBtn.focused, true);

  // Switch to Privacy tab inside dialog
  f.tabs[2].dispatch('click');
  assert.equal(f.title.textContent, 'Privacy Policy');
  assert.equal(f.panels[2].hidden, false);
  assert.equal(f.panels[3].hidden, true);

  // Close with Escape and restore focus to triggering footer button
  const esc = f.doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(f.dialog.hidden, true);
  assert.equal(f.backdrop.hidden, true);
  assert.equal(f.triggers[3].focused, true);

  dispose();
});

