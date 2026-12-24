(what) => {
  // Runs in a Browser pane's page for `browser_act.rs`; answers a JSON string.
  const MAX = 30000;
  const CONTROLS =
    'a[href],button,input,select,textarea,summary,[contenteditable=""],[contenteditable="true"],[onclick],' +
    '[role="button"],[role="link"],[role="checkbox"],[role="radio"],[role="switch"],[role="tab"],[role="menuitem"],' +
    '[role="option"],[role="combobox"],[role="textbox"],[role="slider"]';
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'HEAD']);
  const BLOCK = /^(block|flex|grid|table|table-row|list-item|flow-root)$/;
  const tidy = (s) => (s || '').replace(/\s+/g, ' ').trim();

  // Each control keeps its ref for as long as the page is open.
  if (!window.__dispatchRefs)
    Object.defineProperty(window, '__dispatchRefs', { value: { next: 1, of: new WeakMap(), by: new Map() } });
  const refs = window.__dispatchRefs;
  const refOf = (el) => {
    let r = refs.of.get(el);
    if (!r) {
      r = `e${refs.next++}`;
      refs.of.set(el, r);
      refs.by.set(r, new WeakRef(el));
    }
    return r;
  };
  const target = () => {
    const el = refs.by.get(what.ref)?.deref();
    if (!el || !el.isConnected) throw new Error(`no ${what.ref} on this page: read it again`);
    return el;
  };

  const nameOf = (el) => {
    const by = (el.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .map((id) => id && document.getElementById(id)?.textContent)
      .join(' ');
    return tidy(
      el.getAttribute('aria-label') ||
        by ||
        (el.labels && [...el.labels].map((l) => l.textContent).join(' ')) ||
        el.getAttribute('placeholder') ||
        (el.tagName === 'INPUT' ? '' : el.innerText) ||
        el.getAttribute('title') ||
        el.querySelector?.('img[alt]')?.alt ||
        el.getAttribute('name')
    ).slice(0, 120);
  };
  const kindOf = (el) => {
    const role = el.getAttribute('role');
    if (role) return role;
    if (el.tagName === 'A') return 'link';
    if (el.tagName === 'INPUT') return /^(button|submit|reset|image)$/.test(el.type) ? 'button' : `${el.type} field`;
    if (el.tagName === 'TEXTAREA' || el.isContentEditable) return 'text field';
    if (el.tagName === 'SELECT') return 'select';
    return 'button';
  };
  const stateOf = (el) => {
    const out = [];
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') out.push('disabled');
    if (el.checked || el.getAttribute('aria-checked') === 'true') out.push('checked');
    if (el.getAttribute('aria-selected') === 'true') out.push('selected');
    if (el.getAttribute('aria-expanded')) out.push(el.getAttribute('aria-expanded') === 'true' ? 'open' : 'closed');
    if (el.tagName === 'SELECT') {
      out.push(`is "${tidy(el.selectedOptions[0]?.label)}"`);
      out.push(`of ${[...el.options].slice(0, 20).map((o) => `"${tidy(o.label)}"`).join(', ')}`);
    } else if (/^(INPUT|TEXTAREA)$/.test(el.tagName) && !/^(checkbox|radio|button|submit|reset|image|file)$/.test(el.type)) {
      // A password is never read out.
      if (el.value) out.push(el.type === 'password' ? 'filled in' : `is "${tidy(el.value).slice(0, 200)}"`);
    }
    return out.length ? ` (${out.join('; ')})` : '';
  };

  const read = () => {
    const lines = [];
    let line = '';
    let size = 0;
    const flush = () => {
      const t = tidy(line);
      if (t) {
        lines.push(t);
        size += t.length + 1;
      }
      line = '';
    };
    const walk = (node) => {
      if (size > MAX) return;
      if (node.nodeType === 3) {
        line += node.data;
        return;
      }
      if (node.nodeType !== 1 || SKIP.has(node.tagName.toUpperCase())) return;
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || node.getAttribute('aria-hidden') === 'true') return;
      if (node.matches(CONTROLS)) {
        flush();
        line = `[${refOf(node)}] ${kindOf(node)} "${nameOf(node)}"${stateOf(node)}`;
        flush();
        return;
      }
      if (node.tagName === 'IFRAME') {
        flush();
        line = `[frame ${node.src || 'inline'}]`;
        flush();
        return;
      }
      const own = BLOCK.test(style.display) || node.tagName === 'BR';
      if (own) flush();
      const h = /^H([1-6])$/.exec(node.tagName);
      if (h) line += `${'#'.repeat(+h[1])} `;
      if (node.tagName === 'IMG' && node.alt) line += ` [image: ${tidy(node.alt)}] `;
      for (const c of (node.shadowRoot || node).childNodes) walk(c);
      if (style.display === 'table-cell') line += ' | ';
      if (own) flush();
    };
    if (document.body) walk(document.body);
    flush();
    const text = lines.join('\n');
    return text.length > MAX ? `${text.slice(0, MAX)}\n[the page goes on]` : text || '[an empty page]';
  };

  const click = (el) => {
    if (el.disabled) throw new Error(`${what.ref} is disabled`);
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerId: 1, isPrimary: true, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
    el.focus?.({ preventScroll: true });
    el.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mouseup', at));
    // There are no other tabs here, so a link meant for one opens in place.
    const a = el.closest('a[href]');
    if (a && a.target && a.target !== '_self') a.target = '_self';
    el.click();
  };

  const type = (el, text) => {
    if (el.disabled || el.readOnly) throw new Error(`${what.ref} cannot be typed in`);
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    el.focus();
    if (el.tagName === 'SELECT') {
      const o = [...el.options].find((o) => tidy(o.label) === tidy(text) || o.value === text);
      if (!o) throw new Error(`${what.ref} has no option "${text}"`);
      el.value = o.value;
    } else if (el.isContentEditable) {
      getSelection().selectAllChildren(el);
      document.execCommand('insertText', false, text);
    } else if ('value' in el) {
      if (el.type === 'file') throw new Error(`${what.ref} takes a file: your person must pick it`);
      // Past a framework's own `value` setter, so it hears the change.
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
    } else throw new Error(`${what.ref} cannot be typed in`);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (!what.submit) return;
    const key = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
    const go = el.dispatchEvent(new KeyboardEvent('keydown', key));
    el.dispatchEvent(new KeyboardEvent('keyup', key));
    if (go && el.form && el.tagName === 'INPUT') el.form.requestSubmit();
  };

  try {
    let text;
    if (what.do === 'read') text = read();
    else if (what.do === 'console') text = (window.__dispatchConsole || []).join('\n') || '[nothing logged]';
    else if (what.do === 'click') click(target());
    else if (what.do === 'type') type(target(), what.text);
    else if (what.do === 'scroll') window.scrollBy({ top: what.dy, behavior: 'instant' });
    else if (what.do === 'back') history.back();
    return JSON.stringify({ url: location.href, title: document.title, text });
  } catch (e) {
    return JSON.stringify({ error: String(e?.message ?? e) });
  }
}
