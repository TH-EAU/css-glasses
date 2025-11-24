// content.js — CSS Glasses (MV3) — build autonome avec CSS injecté
// Affiche le box-model (margin/border/padding/content) + panneau des règles,
// avec mode survol, épinglage, et surbrillance claire pour les pins.

// ---------- Garde anti double-injection + réponse au PING ----------
(() => {
  if (window.__CSS_GLASSES_LOADED__) {
    try {
      chrome.runtime.onMessage.addListener((m, _s, sendResponse) => {
        if (m?.type === "CSS_GLASSES_PING") sendResponse({ ok: true });
      });
    } catch {}
    return;
  }
  window.__CSS_GLASSES_LOADED__ = true;
})();

(() => {
  "use strict";

  // ---------- Style autonome (plus besoin de content.css) ----------
  function ensureStyle() {
    if (document.getElementById("cssg-style")) return;
    const css = `
      .css-glasses-root { all: initial; }

      .cssg-overlay {
        position: absolute;
        pointer-events: none;
        z-index: 2147483647;
        box-sizing: border-box;
        top: 0px;
      }
      .cssg-layer { position: absolute; box-sizing: content-box; }

      /* Palette type DevTools */
      .cssg-margin  { background: rgba(255,170,  0, 0.05); outline: 2px dashed #8a2be2; }
      .cssg-border  { background: rgba(255,255,  0, 0.05); }
      .cssg-padding { background: rgba( 80,200,120, 0.05); }
      .cssg-content { background: rgba(  0,120,255, 0.05); }

      /* Pinned: surbrillance + halo */
      .cssg-overlay--pinned { z-index: 2147483647; }
      .cssg-overlay--pinned .cssg-margin {
        outline: 2px solid #8a2be2;
        box-shadow:
          0 0 0 2px rgba(138,43,226,0.6) inset,
          0 0 0 2px rgba(138,43,226,0.6);
        animation: cssgPulse 1.6s ease-in-out infinite;
      }
      .cssg-overlay--pinned .cssg-content {
        background: rgba(0,120,255,0.18);
      }
      @keyframes cssgPulse {
        0%   { box-shadow: 0 0 0 2px rgba(138,43,226,0.7), 0 0 0 2px rgba(138,43,226,0.7) inset; }
        50%  { box-shadow: 0 0 0 8px rgba(138,43,226,0.0), 0 0 0 2px rgba(138,43,226,0.7) inset; }
        100% { box-shadow: 0 0 0 2px rgba(138,43,226,0.7), 0 0 0 2px rgba(138,43,226,0.7) inset; }
      }

      /* Badge */
      .cssg-badge {
        position: fixed; pointer-events: none;
        top: 8px; left: 8px;
        padding: 6px 10px;
        background: rgba(30, 30, 46, 0.9); color: #fff;
        border-radius: 6px; font-size: 12px;
        box-shadow: 0 4px 14px rgba(0,0,0,0.3);
        white-space: pre-wrap; line-height: 1.35;
        max-width: min(560px, calc(100vw - 16px));
        z-index: 2147483647;
        font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
      }

      /* Panneau règles */
      .cssg-rules {
        position: fixed; right: 8px; top: 8px;
        width: min(420px, 45vw); max-height: 70vh; overflow: auto;
        background: rgba(255,255,255,0.96); color: #111;
        border: 1px solid rgba(0,0,0,0.15); border-radius: 8px;
        font-size: 12px; padding: 8px 10px;
        z-index: 2147483647;
        box-shadow: 0 10px 24px rgba(0,0,0,0.2);
        font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
      }
      .cssg-rules h3 { margin: 0 0 6px; font-size: 12px; font-weight: 700; }
      .cssg-rule { border-top: 1px dashed #ccc; padding: 6px 0; }
      .cssg-rule .meta { color: #666; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
      .cssg-decl { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }

      /* Aide */
      .cssg-help {
        position: fixed; bottom: 8px; right: 8px;
        background: rgba(0,0,0,0.75); color: #fff;
        padding: 6px 8px; border-radius: 6px; font-size: 11px;
        z-index: 2147483647; pointer-events: none;
        font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
      }
      .cssg-help kbd {
        background: #333; border-radius: 4px; padding: 1px 4px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
    `;
    const style = document.createElement("style");
    style.id = "cssg-style";
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  ensureStyle();

  // ---------- État ----------
  const STATE = {
    enabled: false,
    pickMode: false,
    pinned: new Set(), // Set<Overlay>
    hoverOverlay: null,
    rulesPanel: null,
    help: null,
    badge: null,
    lastTarget: null,
  };

  // ---------- Utils ----------
  const rectOf = (el) => el.getBoundingClientRect();
  const scX = () => window.scrollX || document.documentElement.scrollLeft || 0;
  const scY = () => window.scrollY || document.documentElement.scrollTop || 0;

  function mk(tag, cls, html) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html) el.innerHTML = html;
    return el;
  }
  function styleBox(node, left, top, width, height) {
    Object.assign(node.style, {
      left: left + "px",
      top: top + "px",
      width: Math.max(0, width) + "px",
      height: Math.max(0, height) + "px",
    });
  }
  function boxValues(s, prop, suffix = "") {
    const t = parseFloat(s.getPropertyValue(`${prop}-top${suffix}`)) || 0;
    const r = parseFloat(s.getPropertyValue(`${prop}-right${suffix}`)) || 0;
    const b = parseFloat(s.getPropertyValue(`${prop}-bottom${suffix}`)) || 0;
    const l = parseFloat(s.getPropertyValue(`${prop}-left${suffix}`)) || 0;
    return { top: t, right: r, bottom: b, left: l };
  }
  function selectorFor(el) {
    if (!(el instanceof Element)) return "";
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 4) {
      let part = cur.nodeName.toLowerCase();
      if (cur.id) { part += `#${cur.id}`; parts.push(part); break; }
      const cls = (cur.className || "").toString().trim().split(/\s+/).filter(Boolean);
      if (cls.length) part += "." + cls.slice(0, 2).join(".");
      parts.push(part);
      cur = cur.parentElement;
    }
    return parts.reverse().join(" > ");
  }
  function escapeHtml(s = "") {
    return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // ---------- Overlay ----------
  class Overlay {
    constructor(target, permanent = false) {
      this.target = target;
      this.permanent = permanent;

      this.container = document.createElement("div");
      this.container.className = "cssg-overlay css-glasses-root" + (permanent ? " cssg-overlay--pinned" : "");
      this.container.style.position = "fixed";
      this.container.style.pointerEvents = "none";
      this.container.style.zIndex = permanent ? "2147483647" : "2147483647";

      this.layerMargin  = mk("div", "cssg-layer cssg-margin");
      this.layerBorder  = mk("div", "cssg-layer cssg-border");
      this.layerPadding = mk("div", "cssg-layer cssg-padding");
      this.layerContent = mk("div", "cssg-layer cssg-content");

      this.container.append(this.layerMargin, this.layerBorder, this.layerPadding, this.layerContent);

      // IMPORTANT : ajouter au body (pas <html>) pour éviter certains resets CSS globaux
      (document.body || document.documentElement).appendChild(this.container);

      this.ro = new ResizeObserver(() => this.update());
      this.mo = new MutationObserver(() => this.update());
      try { this.ro.observe(this.target); } catch {}
      try { this.mo.observe(document.documentElement, { attributes: true, childList: true, subtree: true }); } catch {}

      this.onScroll = this.update.bind(this);
      window.addEventListener("scroll", this.onScroll, { passive: true });
      window.addEventListener("resize", this.onScroll, { passive: true });

      this.update();
    }
    remove() {
      this.ro?.disconnect();
      this.mo?.disconnect();
      window.removeEventListener("scroll", this.onScroll);
      window.removeEventListener("resize", this.onScroll);
      this.container?.remove();
    }
    update() {
      const el = this.target;
      if (!el?.isConnected) { this.remove(); return; }

      const s = getComputedStyle(el);
      const r = rectOf(el);
      const x = r.left;
      const y = r.top;

      const m = boxValues(s, "margin");
      const b = boxValues(s, "border", "Width");
      const p = boxValues(s, "padding");

      const contentX = x + b.left + p.left;
      const contentY = y + b.top  + p.top;
      const contentW = Math.max(0, r.width  - b.left - b.right - p.left - p.right);
      const contentH = Math.max(0, r.height - b.top  - b.bottom - p.top  - p.bottom);

      styleBox(this.layerMargin,  x - m.left, y - m.top, r.width + m.left + m.right, r.height + m.top + m.bottom);
      styleBox(this.layerBorder,  x, y, r.width, r.height);
      styleBox(this.layerPadding, x + b.left, y + b.top, r.width - b.left - b.right, r.height - b.top - b.bottom);
      styleBox(this.layerContent, contentX, contentY, contentW, contentH);
    }
  }

  // ---------- Règles CSS ----------
  async function buildRulesFor(el) {
    const list = [];

    if (el.getAttribute && el.getAttribute("style")) {
      list.push({
        type: "inline",
        selector: "element.style",
        specificity: "(1,0,0)",
        declarations: styleTextToEntries(el.getAttribute("style")),
        origin: window.location.origin
      });
    }

    for (const sheet of Array.from(document.styleSheets)) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; } // cross-origin
      if (!rules) continue;

      for (const rule of Array.from(rules)) {
        if (rule.type === CSSRule.STYLE_RULE) {
          try {
            if (el.matches(rule.selectorText)) {
              list.push({
                type: "rule",
                selector: rule.selectorText,
                specificity: specificityOf(rule.selectorText),
                declarations: cssStyleDeclToEntries(rule.style),
                origin: sheet.href || "inline <style>",
              });
            }
          } catch {}
        } else if (rule.type === CSSRule.MEDIA_RULE) {
          for (const sub of Array.from(rule.cssRules || [])) {
            if (sub.type === CSSRule.STYLE_RULE && el.matches(sub.selectorText)) {
              list.push({
                type: "rule",
                selector: `@media ${rule.conditionText} { ${sub.selectorText} }`,
                specificity: specificityOf(sub.selectorText),
                declarations: cssStyleDeclToEntries(sub.style),
                origin: sheet.href || "inline <style>",
              });
            }
          }
        }
      }
    }

    const comp = getComputedStyle(el);
    list.push({
      type: "computed",
      selector: "::computed",
      specificity: "",
      declarations: pickComputed(comp, [
        "display","position","z-index","box-sizing","width","height",
        "margin-top","margin-right","margin-bottom","margin-left",
        "border-top-width","border-right-width","border-bottom-width","border-left-width",
        "padding-top","padding-right","padding-bottom","padding-left",
        "font-family","font-size","font-weight","line-height","color","background-color",
        "gap","column-gap","row-gap","flex","flex-direction","align-items","justify-content",
        "grid-template-columns","grid-template-rows"
      ]),
      origin: "computed"
    });

    list.sort((a, b) => {
      const order = (x) => x.type === "computed" ? 3 : (x.type === "inline" ? 2 : 1);
      return order(a) - order(b);
    });

    return list;
  }
  function styleTextToEntries(text) {
    return text.split(";").map(l => l.trim()).filter(Boolean).map(line => {
      const [prop, ...rest] = line.split(":");
      return { property: prop.trim(), value: rest.join(":").trim() };
    });
  }
  function cssStyleDeclToEntries(style) {
    return Array.from(style)
      .filter(p => style.getPropertyValue(p))
      .map(p => ({ property: p, value: style.getPropertyValue(p) }));
  }
  function pickComputed(style, props) {
    return props.map(p => ({ property: p, value: style.getPropertyValue(p) }))
                .filter(x => x.value && x.value !== "normal" && x.value !== "0px");
  }
  function specificityOf(sel) {
    const s = (sel || "").replace(/["'][^"']*["']/g, "");
    const a = (s.match(/#[\w-]+/g) || []).length;
    const b = (s.match(/(\.[\w-]+|\[[^\]]+\]|:[\w-]+(?!-child|\(.*\)))/g) || []).length;
    const c = (s.match(/\b[a-zA-Z][\w-]*\b/g) || []).length;
    return `(${a},${b},${c})`;
  }

  // ---------- UI ----------
  function ensureBadge() {
    if (STATE.badge) return STATE.badge;
    const b = mk("div", "cssg-badge css-glasses-root");
    document.documentElement.appendChild(b);
    STATE.badge = b;
    return b;
  }
  function ensureRulesPanel() {
    if (STATE.rulesPanel) return STATE.rulesPanel;
    const p = mk("div", "cssg-rules css-glasses-root");
    p.innerHTML = "<h3>Règles CSS</h3>";
    document.documentElement.appendChild(p);
    STATE.rulesPanel = p;
    return p;
  }
  function ensureHelp() {
    if (STATE.help) return STATE.help;
    const h = mk("div", "cssg-help css-glasses-root");
    h.innerHTML = `
      <div><strong>CSS Glasses</strong></div>
      <div><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>X</kbd> : activer/désactiver</div>
      <div><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> : mode sélection</div>
      <div><kbd>Échap</kbd> : retirer la dernière épingle</div>
      <div>Cliquer : épingler l’overlay</div>
      <div>Survol : overlay temporaire</div>
    `;
    document.documentElement.appendChild(h);
    STATE.help = h;
    return h;
  }
  function renderRulesHTML(rules) {
    let html = `<h3>Règles CSS (cascade simplifiée)</h3>`;
    for (const rule of rules) {
      html += `<div class="cssg-rule">
        <div class="meta">${escapeHtml(rule.selector)} ${rule.specificity ? ` · spec ${rule.specificity}` : ""} · <em>${escapeHtml(rule.origin)}</em></div>`;
      if (rule.declarations?.length) {
        html += `<div class="decls">`;
        for (const d of rule.declarations) {
          html += `<div class="cssg-decl"><strong>${escapeHtml(d.property)}</strong>: ${escapeHtml(d.value)};</div>`;
        }
        html += `</div>`;
      }
      html += `</div>`;
    }
    return html;
  }

  async function showFor(target, permanent = false) {
    if (!(target instanceof Element)) return;
    const overlay = new Overlay(target, permanent);
    if (permanent) {
      STATE.pinned.add(overlay);
    } else {
      STATE.hoverOverlay?.remove();
      STATE.hoverOverlay = overlay;
    }

    const s = getComputedStyle(target);
    const r = rectOf(target);
    const b = ensureBadge();
    b.textContent =
      `${selectorFor(target)} — ${Math.round(r.width)} × ${Math.round(r.height)} px
m: ${s.marginTop} ${s.marginRight} ${s.marginBottom} ${s.marginLeft}   ` +
      `b: ${s.borderTopWidth} ${s.borderRightWidth} ${s.borderBottomWidth} ${s.borderLeftWidth}   ` +
      `p: ${s.paddingTop} ${s.paddingRight} ${s.paddingBottom} ${s.paddingLeft}`;

    const rules = await buildRulesFor(target);
    ensureRulesPanel().innerHTML = renderRulesHTML(rules);
  }

  function showUI() {
    ensureStyle();
    ensureBadge();
    ensureRulesPanel();
    ensureHelp();
    document.documentElement.classList.add("cssg-ready");
  }
  function hideUI() {
    STATE.hoverOverlay?.remove(); STATE.hoverOverlay = null;
    for (const o of STATE.pinned) o.remove();
    STATE.pinned.clear();
    STATE.rulesPanel?.remove(); STATE.rulesPanel = null;
    STATE.badge?.remove(); STATE.badge = null;
    STATE.help?.remove(); STATE.help = null;
    document.documentElement.classList.remove("cssg-ready");
  }
  function isInjected(node) {
    return node?.classList?.contains("css-glasses-root") || node?.closest?.(".css-glasses-root");
  }

  // ---------- Interactions ----------
  function onMouseMove(e) {
    if (!STATE.enabled) return;
    if (STATE.pickMode) {
      document.documentElement.style.cursor = "crosshair";
      return;
    } else {
      document.documentElement.style.cursor = "";
    }
    const t = e.target;
    if (!isInjected(t)) showFor(t, false);
  }
  function onClick(e) {
    if (!STATE.enabled) return;
    if (isInjected(e.target)) return;
    if (STATE.pickMode) {
      e.preventDefault(); e.stopPropagation();
      STATE.pickMode = false;
      try { chrome.runtime?.sendMessage?.({ type: "CSS_GLASSES_PICKED" }); } catch {}
      showFor(e.target, true);
      return;
    }
    // Épinglage standard
    e.preventDefault(); e.stopPropagation();
    showFor(e.target, true);
  }
  function onKeyDown(e) {
    if (!STATE.enabled) return;
    if (e.key === "Escape") {
      const last = Array.from(STATE.pinned).pop();
      if (last) { last.remove(); STATE.pinned.delete(last); }
      else { STATE.hoverOverlay?.remove(); STATE.hoverOverlay = null; }
    }
  }

  // ---------- Messaging depuis le service worker ----------
  try {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "CSS_GLASSES_PING") { sendResponse({ ok: true }); return; }
      if (msg?.type === "CSS_GLASSES_TOGGLE") {
        STATE.enabled = !STATE.enabled;
        if (STATE.enabled) showUI(); else hideUI();
      } else if (msg?.type === "CSS_GLASSES_TOGGLE_PICK") {
        if (!STATE.enabled) { STATE.enabled = true; showUI(); }
        STATE.pickMode = !STATE.pickMode;
        document.documentElement.style.cursor = STATE.pickMode ? "crosshair" : "";
      }
    });
  } catch {}

  // ---------- Listeners globaux ----------
  window.addEventListener("mousemove", onMouseMove, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("keydown", onKeyDown, true);
})();
