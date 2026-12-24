/*
 * Prototype behaviour, design system v1 (#50). Prototype only: apps/web never imports this file
 * (ADR-0006 section 3). Every behaviour is bound by event delegation on document, so markup added or
 * cloned later (the gallery's dark column) works without re-binding. The markup API is documented in
 * design/system/README.md, "proto.js API".
 */
(function () {
  "use strict";

  var TWO_PANE_QUERY = "(min-width: 1024px)"; // decision A8; the same 1024px as proto.css
  var CLICK_SLOP_PX = 4; // F9 split handle: a press that moves less than this is a click
  var SPLIT_STEP = 5; // arrow keys move the split by 5 % (F9)
  var STATE_PREFIX = "#state-";
  // The prototype's value of CHECK_STATUS_TEXT_GAP_MS (checks.md "Live regions", text gap: 100-150 ms, at
  // least one rendered frame; #34 sets the app's value). Applies only to the container below.
  var PROTO_STATUS_TEXT_GAP_MS = 150;
  var GAPPED_LIVE_KEY = "check-status";
  var LOCKABLE_INPUT = "input[type='radio'], input[type='checkbox']";
  var LOCKED_KEYS = [" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  var SCROLL_STOP = "[data-scroll-label]";
  var FOCUSABLE = [
    "a[href]",
    "button",
    "input",
    "select",
    "textarea",
    "summary",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");

  var WHITESPACE = new RegExp("\\s+"); // a RegExp literal here reads as a protocol-relative URL to the validator
  var root = document.documentElement;

  function words(text) {
    return (text || "").trim().split(WHITESPACE).filter(Boolean);
  }

  function isRendered(el) {
    return !el.closest("[hidden]") && el.getClientRects().length > 0;
  }

  function firstFocusable(container) {
    var candidates = container.querySelectorAll(FOCUSABLE);
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (el.getAttribute("tabindex") === "-1") continue;
      if (isRendered(el)) return el;
    }
    return null;
  }

  function focusInto(container) {
    var target = firstFocusable(container);
    if (target) {
      target.focus();
      return;
    }
    if (!container.hasAttribute("tabindex")) container.setAttribute("tabindex", "-1");
    container.focus();
  }

  /* ---------- Icons: <i data-icon="<lucide name>"></i> becomes the inline svg.icon (#764) ---------- */

  // lucide-react 1.65.0 (ISC), the version apps/web pins; the app renders the component of the same name.
  var ICONS = {
    "arrow-right": '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    "book-open":
      '<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    "chevron-down": '<path d="m6 9 6 6 6-6"/>',
    "chevron-right": '<path d="m9 18 6-6-6-6"/>',
    "file-plus":
      '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M9 15h6"/><path d="M12 18v-6"/>',
    "file-text":
      '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    folder:
      '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    "folder-plus":
      '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    "graduation-cap":
      '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
    house:
      '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    keyboard:
      '<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>',
    library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
    list: '<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>',
    "list-ordered":
      '<path d="M11 5h10"/><path d="M11 12h10"/><path d="M11 19h10"/><path d="M4 4h1v5"/><path d="M4 9h2"/><path d="M6.5 20H3.4c0-1 2.6-1.925 2.6-3.5a1.5 1.5 0 0 0-2.6-1.02"/>',
    menu: '<path d="M4 5h16"/><path d="M4 12h16"/><path d="M4 19h16"/>',
    moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
    "panel-bottom": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 15h18"/>',
    "panel-left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
    play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
    plug: '<path d="M12 22v-5"/><path d="M15 8V2"/><path d="M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z"/><path d="M9 8V2"/>',
    "refresh-cw":
      '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
    "square-terminal":
      '<path d="m7 11 2-2-2-2"/><path d="M11 13h4"/><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/>',
    "text-search":
      '<path d="M21 5H3"/><path d="M10 12H3"/><path d="M10 19H3"/><circle cx="17" cy="15" r="3"/><path d="m21 19-1.9-1.9"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  };

  function drawIcons(scope) {
    scope.querySelectorAll("[data-icon]").forEach(function (placeholder) {
      var name = placeholder.getAttribute("data-icon");
      if (!ICONS[name]) {
        console.error("Unknown icon: " + name);
        return;
      }
      var holder = document.createElement("div");
      holder.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
        'stroke-linejoin="round" aria-hidden="true" focusable="false">' +
        ICONS[name] +
        "</svg>";
      var svg = holder.firstChild;
      svg.setAttribute("class", ("icon " + placeholder.className).trim());
      if (placeholder.hasAttribute("data-state"))
        svg.setAttribute("data-state", placeholder.getAttribute("data-state"));
      placeholder.replaceWith(svg);
    });
    scope.querySelectorAll("template").forEach(function (template) {
      drawIcons(template.content);
    });
  }

  function icon(name) {
    var holder = document.createElement("div");
    holder.innerHTML = '<i data-icon="' + name + '"></i>';
    drawIcons(holder);
    return holder.firstChild;
  }

  /* ---------- Theme: follows prefers-color-scheme until the toggle is used ---------- */

  var schemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
  var themeChosenByHand = false;

  // <html data-theme-fixed> (the gallery) keeps the theme the markup sets: both themes side by side. There a
  // header toggle shows the theme of its own column and a press flips only its aria-pressed.
  var isThemeFixed = root.hasAttribute("data-theme-fixed");

  function setTheme(isDark) {
    root.classList.toggle("dark", isDark);
    document.querySelectorAll("[data-theme-toggle]").forEach(function (button) {
      var isPressed = isThemeFixed ? Boolean(button.closest(".dark")) : isDark;
      button.setAttribute("aria-pressed", String(isPressed));
    });
  }

  if (!isThemeFixed) setTheme(schemeQuery.matches);
  schemeQuery.addEventListener("change", function (event) {
    if (!themeChosenByHand && !isThemeFixed) setTheme(event.matches);
  });

  /* ---------- States: #state-<name> shows [data-state~="<name>"] ---------- */

  function stateNames() {
    var names = [];
    document.querySelectorAll("[data-state]").forEach(function (el) {
      words(el.getAttribute("data-state")).forEach(function (name) {
        if (name && names.indexOf(name) < 0) names.push(name);
      });
    });
    return names;
  }

  function isStateHash(hash) {
    return decodeURIComponent(hash || "").indexOf(STATE_PREFIX) === 0;
  }

  // A hash that is not #state- (the skip link, a table of contents, #<moduleId>) names an anchor, not
  // a state: the state already shown stays. No hash at all is the default state.
  function activeStateFromHash(names) {
    var hash = decodeURIComponent(window.location.hash || "");
    var fallback = root.getAttribute("data-default-state") || names[0] || "";
    if (isStateHash(hash)) {
      var requested = hash.slice(STATE_PREFIX.length);
      return names.indexOf(requested) >= 0 ? requested : fallback;
    }
    if (!hash) return fallback;
    var current = root.getAttribute("data-active-state");
    if (current && names.indexOf(current) >= 0) return current;
    return fallback;
  }

  function hasState(el, name, attribute) {
    return words(el.getAttribute(attribute || "data-state")).indexOf(name) >= 0;
  }

  function liveSourceFor(key, name) {
    var source = null;
    document.querySelectorAll("template[data-live-source]").forEach(function (template) {
      if (template.getAttribute("data-live-source") === key && hasState(template, name))
        source = template;
    });
    return source;
  }

  // A container may hold, in the page markup, the content it is loaded with (the nothing-to-run states,
  // checks.md "Containers and order"): on the first render the children whose data-state lists the loaded
  // state stay, so their text is there before any script runs and is not announced; the others go. Every
  // later state takes its content from the templates.
  function keepInitialContent(container, name) {
    var children = Array.prototype.slice.call(container.children);
    var kept = children.filter(function (child) {
      return hasState(child, name);
    });
    children.forEach(function (child) {
      if (kept.indexOf(child) < 0) child.remove();
    });
    return kept.length > 0;
  }

  // options.isInitial: the first render on load. options.mayResetEqual: a background change (B9), so a
  // check status text equal to the one shown is set again, a gap after an empty container.
  function fillLiveContainers(name, options) {
    document.querySelectorAll("[data-live-key]").forEach(function (container) {
      var key = container.getAttribute("data-live-key");
      if (options.isInitial && keepInitialContent(container, name)) return;
      var source = liveSourceFor(key, name);
      var content = source ? source.content.cloneNode(true) : null;
      if (key === GAPPED_LIVE_KEY && !options.isInitial) {
        scheduleStatusContent(container, content, options.mayResetEqual);
        return;
      }
      // R2: the container stays; only its content is replaced.
      if (content) container.replaceChildren(content);
      else container.replaceChildren();
    });
  }

  /* ---------- Status-text gap: the check status line (checks.md "Live regions", A69-24) ---------- */

  // A screen reader sees the accessibility tree once per rendered frame, so "X", "", "X" or two texts
  // inside one frame can reach it as no change. Two consecutive texts of the line, the empty one of a
  // re-set included, are therefore at least PROTO_STATUS_TEXT_GAP_MS apart, and the gap also counts from
  // the last dialog close, so a text set by a dialog button lands after the modal has gone (B6, B23).
  var lastDialogCloseAt = Number.NEGATIVE_INFINITY;

  function statusLineOf(container) {
    if (!container.protoStatusLine)
      container.protoStatusLine = { changedAt: Number.NEGATIVE_INFINITY, queue: [], timer: 0 };
    return container.protoStatusLine;
  }

  function scheduleStatusContent(container, content, mayResetEqual) {
    var line = statusLineOf(container);
    var text = content ? content.textContent.trim() : "";
    var shownText = container.textContent.trim();
    // Only the newest waiting text is set: a new change replaces whatever still waits. A text equal to the
    // one shown sets nothing (B11), and drops a waiting text that it replaces (usability n1); the B9
    // re-set happens only when nothing waits.
    var isWaiting = line.queue.length > 0;
    if (text !== shownText) line.queue = [content];
    else if (mayResetEqual && text && !isWaiting) line.queue = [null, content];
    else line.queue = [];
    flushStatusLine(container);
  }

  function flushStatusLine(container) {
    var line = statusLineOf(container);
    window.clearTimeout(line.timer);
    line.timer = 0;
    while (line.queue.length) {
      var dueAt = Math.max(line.changedAt, lastDialogCloseAt) + PROTO_STATUS_TEXT_GAP_MS;
      var wait = dueAt - performance.now();
      if (wait > 0) {
        line.timer = window.setTimeout(function () {
          flushStatusLine(container);
        }, wait);
        return;
      }
      var next = line.queue.shift();
      if (next) container.replaceChildren(next);
      else container.replaceChildren();
      line.changedAt = performance.now();
    }
  }

  function renderStateIndex(names, active) {
    document.querySelectorAll("[data-state-index]").forEach(function (index) {
      index.replaceChildren();
      names.forEach(function (name) {
        var labelSource = document.querySelector("[data-state-label][data-state~='" + name + "']");
        var link = document.createElement("a");
        link.href = STATE_PREFIX + name;
        link.textContent = labelSource ? labelSource.getAttribute("data-state-label") : name;
        if (name === active) link.setAttribute("aria-current", "true");
        index.appendChild(link);
      });
    });
  }

  var hasRendered = false;

  // options.keepTabs (a data-goto-state transition, A17): each tab list keeps its selected tab while the
  // new state still shows it. Without it (a hash load, Back, a typed #state-) data-select-in-states wins.
  // options.repairFocus: a change the learner did not activate here (window.proto.setState, a hash, Back);
  // focus that the change leaves on nothing is repaired (A69-19). options.focusReturn: the control Back
  // returns to. options.isBackground: window.proto.setState, which stands for a re-read or a stream event.
  function setState(name, options) {
    var settings = options || {};
    var isInitial = !hasRendered;
    hasRendered = true;
    var focusBefore = settings.repairFocus ? captureFocus() : null;
    var names = stateNames();
    var active = name || activeStateFromHash(names);
    var previous = root.getAttribute("data-active-state");
    document.querySelectorAll("[data-state]").forEach(function (el) {
      if (el.tagName === "TEMPLATE") return;
      // The attribute, not the property: an svg icon has no `hidden` property.
      el.toggleAttribute("hidden", !hasState(el, active));
      el.removeAttribute("data-closed");
    });
    root.setAttribute("data-active-state", active);
    applyStateOpenings(active, Boolean(settings.keepTabs));
    fillLiveContainers(active, {
      isInitial: isInitial,
      mayResetEqual: Boolean(settings.isBackground) && previous !== active,
    });
    syncNotifications();
    renderStateIndex(names, active);
    // Pages hook per-state setup (layout attributes, the shown pane) here; it runs before any focus move
    // of data-goto-state, so the focus target is already rendered.
    document.dispatchEvent(new CustomEvent("proto:statechange", { detail: { state: active } }));
    var returnTarget = backFocusTarget(settings.focusReturn);
    if (returnTarget) returnTarget.focus();
    else if (focusBefore) repairFocus(focusBefore);
  }

  // A control remembered inside a dialog is not Back's target: the dialog opens on its own initial
  // control every time, so Back to a dialog state lands on "Отмена", never on the action (F11.3, F13.1).
  // A control remembered inside a live container ("Открыть квиз" in the quiz notice) belonged to a clone
  // of its template, which the next state change detached; Back finds the re-rendered control by its id.
  function backFocusTarget(remembered) {
    var control =
      remembered && !remembered.isConnected && remembered.id
        ? document.getElementById(remembered.id)
        : remembered;
    if (!control || !isRendered(control)) return null;
    var dialog = control.closest("dialog");
    return dialog ? dialogInitialControl(dialog) : control;
  }

  function dialogInitialControl(dialog) {
    var marked = Array.from(dialog.querySelectorAll("[autofocus]")).find(isRendered);
    if (marked) return marked;
    // The module dialog with no marked lesson: "Закрыть" comes first in DOM, the first lesson link is meant.
    var lessonLink = Array.from(dialog.querySelectorAll(".lesson-table th a[href]")).find(
      isRendered,
    );
    return lessonLink || firstFocusable(dialog);
  }

  /* ---------- Background focus repair: data-focus-fallback (ia.md R2, A69-19) ---------- */

  // Taken before the change, because the focused element may be hidden or removed by it: the element,
  // the data-focus-fallback selectors of its ancestors, nearest first (a dialog's own attribute is one of
  // them), and the opener of the dialog it sits in.
  function captureFocus() {
    var el = document.activeElement;
    if (!el || el === document.body || el === root) return null;
    var fallbacks = [];
    var holder = el.closest("[data-focus-fallback]");
    while (holder) {
      fallbacks.push(holder.getAttribute("data-focus-fallback"));
      holder = holder.parentElement && holder.parentElement.closest("[data-focus-fallback]");
    }
    return { fallbacks: fallbacks, dialog: el.closest("dialog") };
  }

  function isFocusLost() {
    var active = document.activeElement;
    return !active || active === document.body || active === root || !isRendered(active);
  }

  function firstRendered(selector) {
    var matches = selector ? document.querySelectorAll(selector) : [];
    for (var i = 0; i < matches.length; i++) {
      if (isRendered(matches[i])) return matches[i];
    }
    return null;
  }

  // Focus moves only when the change left it on nothing: a page's own focus move in proto:statechange
  // (the lesson's per-state targets) and a focus still on a rendered control both stay.
  function repairFocus(before) {
    if (!isFocusLost()) return;
    var opener = before.dialog && before.dialog.protoOpener;
    // The close listener runs a task later; it must not move focus again over this repair.
    if (before.dialog) before.dialog.protoOpener = null;
    if (opener && isRendered(opener)) {
      opener.focus();
      return;
    }
    for (var i = 0; i < before.fallbacks.length; i++) {
      var target = firstRendered(before.fallbacks[i]);
      if (target) {
        focusElement(target);
        return;
      }
    }
    var main = document.querySelector("main");
    if (main && isRendered(main)) focusElement(main);
  }

  /* ---------- Back focus: the control activated from each history entry ---------- */

  // data-goto-state pushes an entry; the control activated from the entry it leaves is remembered, so
  // Back to that entry focuses it again when it is rendered (prototype only: the app pushes no entry per
  // action). Entry ids carry the load time, so entries of an earlier load never match this load's map.
  var ENTRY_PREFIX = String(Date.now()) + "-";
  var nextEntryNumber = 1;
  var activatedControls = {};

  function currentEntryId() {
    var state = history.state;
    if (state && typeof state.protoEntry === "string") return state.protoEntry;
    var id = ENTRY_PREFIX + nextEntryNumber++;
    history.replaceState({ protoEntry: id }, "");
    return id;
  }

  function rememberedControl() {
    var state = history.state;
    return (
      (state && typeof state.protoEntry === "string" && activatedControls[state.protoEntry]) || null
    );
  }

  function isTabShownIn(tab, name) {
    var holder = tab.closest(".file-tab") || tab;
    if (holder.hasAttribute("data-closed")) return false;
    return !holder.hasAttribute("data-state") || hasState(holder, name);
  }

  // A tab list whose selected tab the state hides falls back to its data-select-in-states tab for the
  // state, else to its first tab the state shows, so a hidden tab never keeps its panel open.
  function applyTabSelection(list, name, keepTabs) {
    var tabs = Array.prototype.slice.call(list.querySelectorAll("[role='tab']"));
    var current = tabs.filter(function (tab) {
      return tab.getAttribute("aria-selected") === "true";
    })[0];
    if (keepTabs && current && isTabShownIn(current, name)) return;
    var chosen = tabs.filter(function (tab) {
      return hasState(tab, name, "data-select-in-states");
    })[0];
    if (!chosen && current && isTabShownIn(current, name)) return;
    if (!chosen)
      chosen = tabs.filter(function (tab) {
        return isTabShownIn(tab, name);
      })[0];
    if (chosen && chosen !== current) selectTab(chosen, false);
  }

  // data-select-in-states selects a tab, data-open-in-states opens a menu, dialog, tooltip or
  // collapsible, so a state can show "menu open" or "dialog open" without a click. Focus is not moved.
  function applyStateOpenings(name, keepTabs) {
    closeMenu(false);
    document.querySelectorAll("dialog[open]").forEach(closeDialog);
    document.querySelectorAll("[role='tablist']:not([data-pane-switch])").forEach(function (list) {
      if (list.querySelector("[role='tab'][data-select-in-states]"))
        applyTabSelection(list, name, keepTabs);
    });
    document.querySelectorAll("[data-open-in-states]").forEach(function (el) {
      var open = hasState(el, name, "data-open-in-states");
      if (el.tagName === "DIALOG") {
        if (open && typeof el.showModal === "function") {
          el.showModal();
          var initial = dialogInitialControl(el);
          if (initial) initial.focus();
        }
      } else if (el.hasAttribute("data-menu-trigger")) {
        if (open) showMenu(el, false);
      } else if (el.hasAttribute("data-tooltip")) {
        setTooltip(el, open);
      } else if (el.hasAttribute("data-collapsible")) {
        setCollapsible(el, open);
      }
    });
  }

  /* ---------- Notifications wrapper: a region only while a live container holds content (R2) ---------- */

  function syncNotifications() {
    document.querySelectorAll("[data-notifications]").forEach(function (wrapper) {
      var heading = wrapper.querySelector("[data-notifications-heading]");
      var hasContent = Array.prototype.some.call(
        wrapper.querySelectorAll("[data-live-key]"),
        function (container) {
          return container.childNodes.length > 0;
        },
      );
      if (hasContent) {
        wrapper.setAttribute("role", "region");
        if (heading && heading.id) wrapper.setAttribute("aria-labelledby", heading.id);
        if (heading) heading.hidden = false;
      } else {
        wrapper.removeAttribute("role");
        wrapper.removeAttribute("aria-labelledby");
        if (heading) heading.hidden = true;
      }
    });
  }

  /* ---------- Lesson layout: two panes or one pane (A8) ---------- */

  var twoPaneQuery = window.matchMedia(TWO_PANE_QUERY);

  function isOnePane(layout) {
    if (layout.getAttribute("data-environment") === "none") return false;
    var forced = layout.getAttribute("data-force-layout");
    if (forced === "one-pane") return true;
    if (forced === "two-pane") return false;
    return !twoPaneQuery.matches;
  }

  function applyLayout(layout) {
    var onePane = isOnePane(layout);
    var active = layout.getAttribute("data-active-pane") || "lesson";
    layout.classList.toggle("is-one-pane", onePane);
    layout.querySelectorAll(":scope > .pane[data-pane]").forEach(function (pane) {
      pane.hidden = onePane && pane.getAttribute("data-pane") !== active;
    });
    layout.querySelectorAll("[data-pane-switch] [role='tab']").forEach(function (tab) {
      var selected = tab.getAttribute("data-show-pane") === active;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
  }

  function layoutOf(el) {
    return (el && el.closest(".lesson-layout")) || document.querySelector(".lesson-layout");
  }

  function showPane(name, from) {
    var layout = layoutOf(from);
    if (!layout) return null;
    layout.setAttribute("data-active-pane", name);
    applyLayout(layout);
    return layout.querySelector(":scope > .pane[data-pane='" + name + "']");
  }

  function applyAllLayouts() {
    document.querySelectorAll(".lesson-layout").forEach(applyLayout);
  }
  twoPaneQuery.addEventListener("change", applyAllLayouts);

  /* ---------- Tabs (WAI-ARIA tabs, automatic activation) ---------- */

  function selectTab(tab, moveFocus) {
    var list = tab.closest("[role='tablist']");
    if (!list) return;
    if (list.hasAttribute("data-pane-switch")) {
      var pane = showPane(tab.getAttribute("data-show-pane"), tab);
      var twin =
        pane &&
        pane.querySelector(
          "[data-pane-switch] [data-show-pane='" + tab.getAttribute("data-show-pane") + "']",
        );
      if (twin && moveFocus !== false) twin.focus();
      return;
    }
    list.querySelectorAll("[role='tab']").forEach(function (other) {
      var selected = other === tab;
      other.setAttribute("aria-selected", String(selected));
      other.tabIndex = selected ? 0 : -1;
      var panel = document.getElementById(other.getAttribute("aria-controls"));
      if (panel) panel.hidden = !selected;
    });
    syncTreeSelection();
  }

  function initTabs() {
    document.querySelectorAll("[role='tablist']:not([data-pane-switch])").forEach(function (list) {
      var tabs = list.querySelectorAll("[role='tab']");
      var selected = list.querySelector("[role='tab'][aria-selected='true']") || tabs[0];
      if (selected) selectTab(selected, false);
    });
  }

  function onTabKey(event, tab) {
    var list = tab.closest("[role='tablist']");
    var tabs = Array.prototype.filter.call(list.querySelectorAll("[role='tab']"), isRendered);
    var index = tabs.indexOf(tab);
    var next = null;
    if (event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
    else if (event.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
    else if (event.key === "Home") next = tabs[0];
    else if (event.key === "End") next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
    selectTab(next, true);
  }

  /* ---------- Toggle, ToggleGroup and the question navigator (#517) ---------- */

  // A ToggleGroup (single) and the navigator grid are one Tab stop each: the arrow keys, Home and End move
  // focus between their buttons and select nothing, as in Radix: Enter or Space presses the focused one.
  var ROVING_GROUP = ".toggle-group, .quiz-nav-grid";

  function rovingItems(group) {
    return Array.prototype.filter.call(group.querySelectorAll(":scope > button"), isRendered);
  }

  function selectToggleItem(item) {
    var group = item.closest(".toggle-group");
    rovingItems(group).forEach(function (other) {
      other.setAttribute("aria-checked", String(other === item));
    });
  }

  function onRovingKey(event, item) {
    var group = item.closest(ROVING_GROUP);
    var items = rovingItems(group);
    var index = items.indexOf(item);
    var next = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown")
      next = items[(index + 1) % items.length];
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp")
      next = items[(index - 1 + items.length) % items.length];
    else if (event.key === "Home") next = items[0];
    else if (event.key === "End") next = items[items.length - 1];
    if (!next) return;
    event.preventDefault();
    items.forEach(function (other) {
      other.setAttribute("tabindex", other === next ? "0" : "-1");
    });
    next.focus();
  }

  /* ---------- DropdownMenu ---------- */

  var openMenu = null;

  function menuItems(menu) {
    return Array.prototype.filter.call(menu.querySelectorAll("[role^='menuitem']"), isRendered);
  }

  function closeMenu(returnFocus) {
    if (!openMenu) return;
    var trigger = openMenu.trigger;
    openMenu.menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    openMenu = null;
    if (returnFocus) trigger.focus();
  }

  function showMenu(trigger, moveFocus) {
    var menu = document.getElementById(trigger.getAttribute("aria-controls"));
    if (!menu) return;
    closeMenu(false);
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    if (trigger.hasAttribute("data-tooltip")) setTooltip(trigger, false);
    openMenu = { menu: menu, trigger: trigger };
    var items = menuItems(menu);
    if (moveFocus && items[0]) items[0].focus();
  }

  function onMenuKey(event) {
    var items = menuItems(openMenu.menu);
    var index = items.indexOf(document.activeElement);
    var next = null;
    if (event.key === "ArrowDown") next = items[(index + 1) % items.length];
    else if (event.key === "ArrowUp") next = items[(index - 1 + items.length) % items.length];
    else if (event.key === "Home") next = items[0];
    else if (event.key === "End") next = items[items.length - 1];
    else if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
      return;
    } else if (event.key === "Tab") {
      closeMenu(false);
      return;
    }
    if (next) {
      event.preventDefault();
      next.focus();
    }
  }

  /* ---------- Practice workspace and the rail's narrow place (#764, reference-structure.md) ---------- */

  // [data-moves="<name>"] stands in [data-moves-to="<name>"] while the window is narrower than data-below, and
  // in its own place otherwise: one copy of the markup, one set of ids. Used by the rail (80rem), the tool strip
  // and the files (64rem). The app renders the one place by the same breakpoint.
  var wideQueries = {
    "64rem": window.matchMedia("(min-width: 64rem)"),
    "80rem": window.matchMedia("(min-width: 80rem)"),
  };

  // The gallery draws several pages in one document, each its own .app.
  function movesScope(el) {
    return el.closest(".app") || document;
  }

  function syncMoves() {
    var focused = document.activeElement;
    document.querySelectorAll("[data-moves]").forEach(function (el) {
      var slot = movesScope(el).querySelector(
        "[data-moves-to='" + el.getAttribute("data-moves") + "']",
      );
      var isWide = wideQueries[el.getAttribute("data-below")].matches;
      if (!slot) return;
      if (!isWide && !el.protoHome) {
        el.protoHome = document.createComment("moved");
        el.replaceWith(el.protoHome);
        slot.appendChild(el);
      } else if (isWide && el.protoHome) {
        el.protoHome.replaceWith(el);
        el.protoHome = null;
      }
      slot.hidden = isWide;
    });
    if (focused && focused !== document.activeElement && isRendered(focused)) focused.focus();
  }

  function isStacked() {
    return !wideQueries["64rem"].matches;
  }

  // Below 64rem "Дерево файлов" opens a Sheet, so it is a dialog button there and a toggle above.
  function syncPracticeControls() {
    var stacked = isStacked();
    document.querySelectorAll(".workspace-tools[role='toolbar']").forEach(function (bar) {
      bar.setAttribute("aria-orientation", stacked ? "horizontal" : "vertical");
    });
    document.querySelectorAll("[data-toggle-region='files']").forEach(function (button) {
      var workspace = button.closest(".workspace");
      if (stacked) {
        button.removeAttribute("aria-pressed");
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-expanded", "false");
        return;
      }
      button.removeAttribute("aria-haspopup");
      button.removeAttribute("aria-expanded");
      button.setAttribute(
        "aria-pressed",
        String(workspace.getAttribute("data-files") !== "hidden"),
      );
    });
  }

  function onWidthChange() {
    document.querySelectorAll("dialog[open]").forEach(function (dialog) {
      if (dialog.querySelector("[data-moves-to]")) closeDialog(dialog);
    });
    syncMoves();
    syncPracticeControls();
  }

  Object.keys(wideQueries).forEach(function (key) {
    wideQueries[key].addEventListener("change", onWidthChange);
  });

  function setRegionShown(button, isShown) {
    var workspace = button.closest(".workspace");
    var name = button.getAttribute("data-toggle-region");
    if (isShown) workspace.removeAttribute("data-" + name);
    else workspace.setAttribute("data-" + name, "hidden");
    button.setAttribute("aria-pressed", String(isShown));
  }

  function toggleRegion(button) {
    if (button.getAttribute("data-toggle-region") === "files" && isStacked()) {
      openDialog(button.getAttribute("data-narrow-dialog"), button);
      return;
    }
    setRegionShown(button, button.getAttribute("aria-pressed") !== "true");
  }

  // A status with an action opens a hidden bottom panel, focus not moved (A764-9).
  document.addEventListener("proto:statechange", function () {
    document.querySelectorAll(".workspace[data-env='hidden']").forEach(function (workspace) {
      var hasAction = Array.prototype.some.call(
        workspace.querySelectorAll(".workspace-env > .workspace-line button"),
        function (action) {
          return !action.closest("[hidden]");
        },
      );
      var toggle = workspace.querySelector("[data-toggle-region='env']");
      if (hasAction && toggle) setRegionShown(toggle, true);
    });
  });

  // Toolbars (WAI-ARIA): one Tab stop, the arrow keys of its orientation, Home, End. A menu or a panel that a
  // button of the toolbar opens is not part of it.
  function toolbarItems(bar) {
    return Array.prototype.filter.call(bar.querySelectorAll("button"), function (button) {
      return isRendered(button) && !button.closest("[role='menu'], .popover");
    });
  }

  function setToolbarStop(bar, stop) {
    toolbarItems(bar).forEach(function (item) {
      item.tabIndex = item === stop ? 0 : -1;
    });
  }

  function onToolbarKey(event, bar) {
    var items = toolbarItems(bar);
    var index = items.indexOf(event.target);
    if (index < 0) return false;
    var isVertical = bar.getAttribute("aria-orientation") === "vertical";
    var next = null;
    if (event.key === (isVertical ? "ArrowDown" : "ArrowRight"))
      next = items[(index + 1) % items.length];
    else if (event.key === (isVertical ? "ArrowUp" : "ArrowLeft"))
      next = items[(index - 1 + items.length) % items.length];
    else if (event.key === "Home") next = items[0];
    else if (event.key === "End") next = items[items.length - 1];
    if (!next) return false;
    event.preventDefault();
    next.focus();
    return true;
  }

  document.addEventListener("focusin", function (event) {
    if (!event.target.closest) return;
    var bar = event.target.closest("[role='toolbar']");
    if (bar && toolbarItems(bar).indexOf(event.target) >= 0) setToolbarStop(bar, event.target);
    if (event.target.getAttribute("role") === "treeitem") setTreeStop(event.target);
  });

  /* The file tree: one Tab stop, the keys of the WAI-ARIA tree, Enter or a press opens. */

  function treeItems(tree) {
    return Array.prototype.filter.call(tree.querySelectorAll("[role='treeitem']"), isRendered);
  }

  function setTreeStop(item) {
    item
      .closest("[role='tree']")
      .querySelectorAll("[role='treeitem']")
      .forEach(function (other) {
        other.tabIndex = other === item ? 0 : -1;
      });
  }

  function openTreeItem(item) {
    if (item.hasAttribute("aria-expanded")) {
      item.setAttribute("aria-expanded", String(item.getAttribute("aria-expanded") !== "true"));
      return;
    }
    var tab = document.getElementById(item.getAttribute("data-opens-tab") || "");
    if (!tab) return;
    var holder = tab.closest(".file-tab");
    holder.hidden = false;
    holder.removeAttribute("data-closed");
    selectTab(tab, false);
    var sheet = item.closest("dialog");
    if (sheet) {
      setOpenerExpanded(sheet.protoOpener, false);
      sheet.protoOpener = null;
      closeDialog(sheet);
    }
    focusInto(document.getElementById(tab.getAttribute("aria-controls")));
  }

  // The tree marks the file whose tab is selected.
  function syncTreeSelection() {
    document.querySelectorAll("[role='treeitem'][data-opens-tab]").forEach(function (item) {
      var tab = document.getElementById(item.getAttribute("data-opens-tab"));
      var isOpen = Boolean(tab) && tab.getAttribute("aria-selected") === "true";
      item.setAttribute("aria-selected", String(isOpen));
    });
  }

  function onTreeKey(event, item) {
    var items = treeItems(item.closest("[role='tree']"));
    var index = items.indexOf(item);
    var expanded = item.getAttribute("aria-expanded");
    var next = null;
    if (event.key === "ArrowDown") next = items[index + 1];
    else if (event.key === "ArrowUp") next = items[index - 1];
    else if (event.key === "Home") next = items[0];
    else if (event.key === "End") next = items[items.length - 1];
    else if (event.key === "ArrowRight") {
      if (expanded === "true") next = item.querySelector("[role='treeitem']");
      else if (expanded) openTreeItem(item);
    } else if (event.key === "ArrowLeft") {
      if (expanded === "true") openTreeItem(item);
      else next = item.parentElement.closest("[role='treeitem']");
    } else if (event.key === "Enter" || event.key === " ") openTreeItem(item);
    else return false;
    event.preventDefault();
    if (next) next.focus();
    return true;
  }

  /* The tree's tools: a new file or folder asks for its name above the tree, a search filters it; Esc closes. */

  function treeTool(field) {
    return field.protoAction.getAttribute("data-tree-tool");
  }

  function openTreeField(button) {
    var field = button.closest(".files-body").querySelector(".tree-field");
    field.hidden = false;
    field.protoAction = button;
    field.querySelector("label").textContent = button.getAttribute("aria-label");
    field.querySelector("[data-tree-count]").textContent = "";
    var input = field.querySelector("input");
    input.value = "";
    input.focus();
  }

  function filterTree(body, text) {
    var shown = 0;
    body.querySelectorAll("[role='treeitem']:not([aria-expanded])").forEach(function (item) {
      var isMatch = item.textContent.toLowerCase().indexOf(text.trim().toLowerCase()) >= 0;
      item.hidden = !isMatch;
      if (isMatch) shown += 1;
    });
    return shown;
  }

  function closeTreeField(field) {
    filterTree(field.closest(".files-body"), "");
    field.hidden = true;
    field.protoAction.focus();
  }

  function addTreeItem(field, name) {
    var list = field.closest(".files-body").querySelector("[role='tree'] [role='group']");
    var item = document.createElement("li");
    item.setAttribute("role", "treeitem");
    item.tabIndex = -1;
    var row = document.createElement("span");
    row.className = "tree-row";
    row.append(icon(treeTool(field) === "new-folder" ? "folder" : "file-text"), name);
    item.appendChild(row);
    list.appendChild(item);
    closeTreeField(field);
    item.focus();
  }

  function onTreeFieldKey(event, field) {
    var isNew = treeTool(field).indexOf("new-") === 0;
    if (event.key === "Escape") closeTreeField(field);
    else if (event.key === "Enter" && isNew && event.target.value.trim())
      addTreeItem(field, event.target.value.trim());
    else return false;
    event.preventDefault();
    return true;
  }

  document.addEventListener("input", function (event) {
    var field = event.target.closest(".tree-field");
    if (field && treeTool(field).indexOf("search") === 0) {
      var count = filterTree(field.closest(".files-body"), event.target.value);
      field.querySelector("[data-tree-count]").textContent = count
        ? "Найдено: " + count
        : "Ничего не найдено";
    }
    if (event.target.matches(".code-editor-text")) onEditorInput(event.target);
  });

  /* File tabs: Delete or the pointer button closes, focus goes to the tab on the left (A764-14). */

  function closeFileTab(tab) {
    var holder = tab.closest(".file-tab");
    if (!holder) return false;
    var tabs = Array.prototype.filter.call(
      tab.closest("[role='tablist']").querySelectorAll("[role='tab']"),
      isRendered,
    );
    var left = tabs[tabs.indexOf(tab) - 1];
    holder.hidden = true;
    holder.setAttribute("data-closed", "");
    selectTab(left, true);
    left.focus();
    return true;
  }

  /* The editor look: line numbers, Tab indents, and the unsaved mark until about a second after the last key. */

  var SAVE_DELAY_MS = 1000; // A764-14: "saved about a second after the last key"
  var EDITOR_INDENT = "  ";

  function drawLineNumbers(text) {
    var numbers = text.value.split("\n").map(function (_, i) {
      return i + 1;
    });
    text.rows = numbers.length;
    text.parentElement.querySelector(".code-editor-gutter").textContent = numbers.join("\n");
  }

  function onEditorInput(text) {
    drawLineNumbers(text);
    var panel = text.closest("[role='tabpanel']");
    var mark = panel && document.querySelector("[aria-controls='" + panel.id + "'] [data-unsaved]");
    if (!mark) return;
    mark.hidden = false;
    window.clearTimeout(text.protoSaveTimer);
    text.protoSaveTimer = window.setTimeout(function () {
      mark.hidden = true;
    }, SAVE_DELAY_MS);
  }

  /* "Клавиши": a panel that is not modal; Esc, a press outside or leaving its button closes it. */

  function closePopovers(except) {
    document.querySelectorAll("[data-popover][aria-expanded='true']").forEach(function (trigger) {
      if (trigger !== except) setCollapsible(trigger, false);
    });
  }

  document.addEventListener("focusout", function (event) {
    if (event.target.closest("[data-popover]") && event.relatedTarget) closePopovers();
  });

  // Both dispatchers below return true when they handled the event.
  function onPracticeClick(el) {
    var popover = el.closest("[data-popover]");
    if (!el.closest(".popover")) closePopovers(popover);
    if (popover) {
      setTooltip(popover, false);
      setCollapsible(popover, popover.getAttribute("aria-expanded") !== "true");
      return true;
    }
    var close = el.closest(".file-tab-close");
    if (close) return closeFileTab(close.closest(".file-tab").querySelector("[role='tab']"));
    var toggle = el.closest("[data-toggle-region]");
    if (toggle) {
      toggleRegion(toggle);
      return true;
    }
    var tool = el.closest("[data-tree-tool]");
    if (tool && tool.getAttribute("data-tree-tool") !== "refresh") {
      openTreeField(tool);
      return true;
    }
    var item = el.closest("[role='treeitem']");
    if (item) {
      item.focus();
      openTreeItem(item);
      return true;
    }
    return false;
  }

  function onPracticeKey(event, el) {
    if (!el.closest) return false;
    if (event.key === "Escape") closePopovers();
    var field = el.closest(".tree-field");
    if (field) return onTreeFieldKey(event, field);
    if (el.getAttribute("role") === "treeitem") return onTreeKey(event, el);
    var bar = el.closest("[role='toolbar']");
    if (bar) return onToolbarKey(event, bar);
    var isIndent = event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.altKey;
    if (isIndent && el.matches(".code-editor-text")) {
      event.preventDefault();
      el.setRangeText(EDITOR_INDENT, el.selectionStart, el.selectionEnd, "end");
      onEditorInput(el);
      return true;
    }
    return false;
  }

  function initPractice() {
    syncMoves();
    syncPracticeControls();
    document.querySelectorAll("[role='toolbar']").forEach(function (bar) {
      setToolbarStop(bar, toolbarItems(bar)[0]);
    });
    document.querySelectorAll("[role='tree']").forEach(function (tree) {
      var first = tree.querySelector("[role='treeitem']");
      if (first) setTreeStop(first);
    });
    document.querySelectorAll(".code-editor-text").forEach(drawLineNumbers);
    document.querySelectorAll("[data-popover]").forEach(function (trigger) {
      setCollapsible(trigger, false);
    });
  }

  /* ---------- AlertDialog (native <dialog>) ---------- */

  function closeDialog(dialog) {
    lastDialogCloseAt = performance.now();
    dialog.close();
  }

  function isOutside(element, event) {
    var box = element.getBoundingClientRect();
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    );
  }

  // A Sheet's button (Radix Dialog.Trigger) carries aria-expanded; it follows the dialog.
  function setOpenerExpanded(opener, isExpanded) {
    if (opener && opener.hasAttribute("aria-expanded"))
      opener.setAttribute("aria-expanded", String(isExpanded));
  }

  function openDialog(id, opener) {
    var dialog = document.getElementById(id);
    if (!dialog || typeof dialog.showModal !== "function") return;
    dialog.protoOpener = opener;
    dialog.showModal();
    setOpenerExpanded(opener, true);
    var initial = dialogInitialControl(dialog);
    if (initial) initial.focus();
  }

  // Focus after a close: the opener while it is rendered, else the dialog's own data-focus-fallback when
  // focus was left on nothing. A dialog opened by data-open-in-states has no opener, and it sits outside
  // the region it returns to, so only its own attribute can name the target (Esc, "Отмена").
  document.addEventListener(
    "close",
    function (event) {
      var dialog = event.target;
      if (dialog.tagName !== "DIALOG") return;
      lastDialogCloseAt = performance.now();
      var opener = dialog.protoOpener;
      dialog.protoOpener = null;
      setOpenerExpanded(opener, false);
      if (opener && isRendered(opener)) {
        opener.focus();
        return;
      }
      var target = isFocusLost() ? firstRendered(dialog.getAttribute("data-focus-fallback")) : null;
      if (target) focusElement(target);
    },
    true,
  );

  /* ---------- Tooltip: hover and focus, hoverable, Esc closes (WCAG 1.4.13) ---------- */

  function tooltipFor(trigger) {
    return document.getElementById(trigger.getAttribute("data-tooltip"));
  }

  function setTooltip(trigger, visible) {
    var tip = tooltipFor(trigger);
    if (!tip) return;
    // An open menu or panel of the same button takes the tooltip's place.
    tip.hidden = !visible || trigger.getAttribute("aria-expanded") === "true";
    if (!tip.hidden) keepInView(tip, trigger);
  }

  // Closes every open tip; true when one was on the layer the learner is on. A tip left on the page behind an
  // open dialog is out of reach and must not cost the learner a press.
  function closeOpenTips() {
    var isDialogOpen = Boolean(document.querySelector("dialog[open]"));
    var hasClosed = false;
    document.querySelectorAll("[data-tooltip]").forEach(function (trigger) {
      var tip = tooltipFor(trigger);
      if (!tip || tip.hidden) return;
      if (isRendered(tip) && (!isDialogOpen || tip.closest("dialog[open]"))) hasClosed = true;
      setTooltip(trigger, false);
    });
    return hasClosed;
  }

  // The part of the window a tip can be seen in: not only the window cuts it, but also every scrolling box
  // around it, up to its Sheet or dialog. That one is in the top layer, so nothing above it counts.
  function visibleArea(el) {
    var area = {
      left: 0,
      top: 0,
      right: document.documentElement.clientWidth,
      bottom: window.innerHeight,
    };
    for (var box = el.parentElement; box && box !== document.body; box = box.parentElement) {
      if (getComputedStyle(box).overflow !== "visible") {
        var edge = box.getBoundingClientRect();
        var left = edge.left + box.clientLeft;
        var top = edge.top + box.clientTop;
        area.left = Math.max(area.left, left);
        area.top = Math.max(area.top, top);
        area.right = Math.min(area.right, left + box.clientWidth);
        area.bottom = Math.min(area.bottom, top + box.clientHeight);
      }
      if (box.matches("dialog")) break;
    }
    return area;
  }

  // As Radix in the app: when the tip has no room on its own side it takes the opposite one, then stands below;
  // then it slides along its trigger's edge until it is inside the visible area. "" is above, the default side.
  var TOOLTIP_MARGIN_PX = 4;
  var OPPOSITE_SIDES = { right: "left", left: "right", bottom: "", "": "bottom" };
  var ownTipSides = new WeakMap();

  function setTipSide(tip, side) {
    if (side) tip.setAttribute("data-side", side);
    else tip.removeAttribute("data-side");
  }

  // The room left on each edge, negative where the tip is cut, and whether the tip stands beside its trigger.
  function tipRoom(tip, trigger) {
    var box = tip.getBoundingClientRect();
    var anchor = trigger.getBoundingClientRect();
    var area = visibleArea(tip);
    return {
      isBeside: box.top < anchor.bottom && box.bottom > anchor.top,
      x: [box.left - area.left, area.right - box.right],
      y: [box.top - area.top, area.bottom - box.bottom],
    };
  }

  function hasRoom(tip, trigger) {
    var room = tipRoom(tip, trigger);
    return Math.min.apply(null, room.isBeside ? room.x : room.y) >= 0;
  }

  // How far to move along one axis so that both edges have the margin; the first edge wins when they cannot.
  function slideInto(edges) {
    return Math.max(TOOLTIP_MARGIN_PX - edges[0], Math.min(0, edges[1] - TOOLTIP_MARGIN_PX));
  }

  // With no room on any side the tip keeps its own and slides over the trigger: better covered than cut.
  function keepInView(tip, trigger) {
    if (!ownTipSides.has(tip)) ownTipSides.set(tip, tip.getAttribute("data-side") || "");
    var own = ownTipSides.get(tip);
    tip.style.translate = "";
    var side = [own, OPPOSITE_SIDES[own], "bottom"].find(function (candidate) {
      setTipSide(tip, candidate);
      return hasRoom(tip, trigger);
    });
    var isCramped = side === undefined;
    if (isCramped) setTipSide(tip, own);
    var room = tipRoom(tip, trigger);
    var x = isCramped || !room.isBeside ? slideInto(room.x) : 0;
    var y = isCramped || room.isBeside ? slideInto(room.y) : 0;
    if (x || y) tip.style.translate = x + "px " + y + "px";
  }

  document.addEventListener("pointerover", function (event) {
    var trigger = event.target.closest("[data-tooltip]");
    if (trigger) setTooltip(trigger, true);
  });
  // The anchor may itself be the trigger (the split handle is both), so it is checked before its children.
  function tooltipTriggerOf(anchor) {
    return anchor.matches("[data-tooltip]") ? anchor : anchor.querySelector("[data-tooltip]");
  }

  // Only keyboard focus keeps a tooltip open after the pointer leaves: a click also focuses the trigger,
  // and that focus must not pin the tooltip until Esc or blur.
  function isKeyboardFocused(el) {
    return el === document.activeElement && el.matches(":focus-visible");
  }

  document.addEventListener("pointerout", function (event) {
    var anchor = event.target.closest(".tooltip-anchor");
    if (!anchor || anchor.contains(event.relatedTarget)) return;
    var trigger = tooltipTriggerOf(anchor);
    if (trigger && !isKeyboardFocused(trigger)) setTooltip(trigger, false);
  });
  document.addEventListener("focusin", function (event) {
    var trigger = event.target.closest && event.target.closest("[data-tooltip]");
    if (trigger && trigger.matches(":focus-visible")) setTooltip(trigger, true);
  });
  document.addEventListener("focusout", function (event) {
    var trigger = event.target.closest && event.target.closest("[data-tooltip]");
    if (trigger) setTooltip(trigger, false);
  });

  /* ---------- Split handle: drag, click or Enter cycles presets, arrows, Home, End (F9.3) ---------- */

  // The practice splitters (#764) are the same control: data-split names the share of .workspace they set.
  // "files" is the tree's share of the width, "env" the bottom panel's share of the height, so Up grows it.
  var SPLIT_HANDLE = ".resizable-handle[role='separator'], .workspace-split[role='separator']";
  var SPLIT_PROPERTIES = { files: "--tree-share", env: "--env-share" };

  function isHeightSplit(handle) {
    return handle.getAttribute("data-split") === "env";
  }

  function splitBox(handle) {
    return handle.hasAttribute("data-split") ? handle.closest(".workspace") : layoutOf(handle);
  }

  function pointerShare(handle, event) {
    var box = splitBox(handle).getBoundingClientRect();
    if (isHeightSplit(handle)) return ((box.bottom - event.clientY) / box.height) * 100;
    return ((event.clientX - box.left) / box.width) * 100;
  }

  function handleRange(handle) {
    return {
      min: Number(handle.getAttribute("aria-valuemin") || 25),
      max: Number(handle.getAttribute("aria-valuemax") || 75),
    };
  }

  function setSplit(handle, percent) {
    var range = handleRange(handle);
    var value = Math.round(Math.min(range.max, Math.max(range.min, percent)));
    var box = splitBox(handle);
    var property = SPLIT_PROPERTIES[handle.getAttribute("data-split")] || "--split-left";
    if (box) box.style.setProperty(property, value + "%");
    handle.setAttribute("aria-valuenow", String(value));
    handle.setAttribute("aria-valuetext", value + " %");
  }

  // After a free drag the value matches no preset; the cycle then restarts at the first preset.
  function cyclePreset(handle) {
    var presets = words(handle.getAttribute("data-presets") || "50 35 65").map(Number);
    var current = Number(handle.getAttribute("aria-valuenow"));
    var index = presets.indexOf(current);
    setSplit(handle, presets[index < 0 ? 0 : (index + 1) % presets.length]);
  }

  var drag = null;

  document.addEventListener("pointerdown", function (event) {
    var handle = event.target.closest(SPLIT_HANDLE);
    if (!handle) return;
    drag = { handle: handle, startX: event.clientX, startY: event.clientY, moved: false };
    handle.setPointerCapture(event.pointerId);
  });
  document.addEventListener("pointermove", function (event) {
    if (!drag) return;
    var distance = isHeightSplit(drag.handle)
      ? event.clientY - drag.startY
      : event.clientX - drag.startX;
    if (Math.abs(distance) >= CLICK_SLOP_PX) drag.moved = true;
    if (drag.moved) setSplit(drag.handle, pointerShare(drag.handle, event));
  });
  document.addEventListener("pointerup", function () {
    if (!drag) return;
    if (!drag.moved) cyclePreset(drag.handle);
    drag.handle.focus();
    drag = null;
  });

  function onHandleKey(event, handle) {
    var range = handleRange(handle);
    var current = Number(handle.getAttribute("aria-valuenow"));
    var isHeight = isHeightSplit(handle);
    if (event.key === (isHeight ? "ArrowDown" : "ArrowLeft"))
      setSplit(handle, current - SPLIT_STEP);
    else if (event.key === (isHeight ? "ArrowUp" : "ArrowRight"))
      setSplit(handle, current + SPLIT_STEP);
    else if (event.key === "Home") setSplit(handle, range.min);
    else if (event.key === "End") setSplit(handle, range.max);
    else if (event.key === "Enter") cyclePreset(handle);
    else return;
    event.preventDefault();
  }

  /* ---------- Region cycle: F6 / Shift+F6, Ctrl+Shift+. / Ctrl+Shift+, (R3) ---------- */

  function regionCandidates() {
    return Array.prototype.filter.call(
      document.querySelectorAll("[data-region]"),
      function (region) {
        if (region.hasAttribute("data-notifications") && region.getAttribute("role") !== "region")
          return false;
        var layout = region.closest(".lesson-layout");
        var hiddenPane =
          region.matches(".pane[data-pane]") &&
          region.hidden &&
          layout &&
          layout.classList.contains("is-one-pane");
        if (hiddenPane) return !region.parentElement.closest("[hidden]");
        return isRendered(region);
      },
    );
  }

  function cycleRegion(step) {
    var regions = regionCandidates();
    if (!regions.length) return;
    var active = document.activeElement;
    var current = -1;
    regions.forEach(function (region, i) {
      if (region.contains(active)) current = i;
    });
    var target;
    if (current >= 0) {
      target = regions[(current + step + regions.length) % regions.length];
    } else {
      // Focus outside every region (the split handle, body): take the nearest region in DOM order.
      var following = regions.filter(function (region) {
        return (
          active &&
          active !== document.body &&
          active.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING
        );
      });
      if (step > 0) target = following[0] || regions[0];
      else {
        var preceding = regions.filter(function (region) {
          return following.indexOf(region) < 0;
        });
        target = preceding[preceding.length - 1] || regions[regions.length - 1];
      }
    }
    if (target.matches(".pane[data-pane]") && target.hidden)
      showPane(target.getAttribute("data-pane"), target);
    // data-region-focus names the landing when it is not the region's first control (the tree after its tools).
    var landing = target.getAttribute("data-region-focus");
    var named = landing && target.querySelector(landing);
    if (named && isRendered(named)) named.focus();
    else focusInto(target);
  }

  function regionStep(event) {
    if (event.key === "F6" && !event.ctrlKey && !event.altKey && !event.metaKey)
      return event.shiftKey ? -1 : 1;
    if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey) {
      if (event.code === "Period") return 1;
      if (event.code === "Comma") return -1;
    }
    return 0;
  }

  // Capture phase, so the keys reach the page before a terminal (xterm in the app) handles them.
  window.addEventListener(
    "keydown",
    function (event) {
      var step = regionStep(event);
      if (!step || !document.querySelector("[data-region]")) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu(false);
      cycleRegion(step);
    },
    true,
  );

  /* ---------- Collapsible ---------- */

  function setCollapsible(trigger, expanded) {
    trigger.setAttribute("aria-expanded", String(expanded));
    var content = document.getElementById(trigger.getAttribute("aria-controls"));
    if (content) content.hidden = !expanded;
    var label = trigger.getAttribute(expanded ? "data-label-expanded" : "data-label-collapsed");
    var labelTarget = trigger.querySelector("[data-collapsible-label]") || trigger;
    if (label) labelTarget.textContent = label;
  }

  /* ---------- In-page anchors: move focus, keep the state ---------- */

  // The element that receives focus for an anchor target: the target itself when it can take focus,
  // else its first heading with tabindex="-1" (a section whose heading is the landing point), else the
  // target made programmatically focusable.
  function anchorFocusTarget(target) {
    if (target.matches(FOCUSABLE) || target.hasAttribute("tabindex")) return target;
    var heading = target.querySelector(
      "h1[tabindex='-1'], h2[tabindex='-1'], h3[tabindex='-1'], h4[tabindex='-1']",
    );
    if (heading) return heading;
    target.setAttribute("tabindex", "-1");
    return target;
  }

  // A target inside a [data-anchor-block] (an option of a quiz question) scrolls the block's top into view,
  // so its heading and prompt show above the focused option; the second call brings the target back when
  // the block is taller than the viewport, and does nothing when it is already in view.
  function focusAnchor(id) {
    var target = id && document.getElementById(id);
    if (!target || target.closest("[hidden]")) return false;
    var focusTarget = anchorFocusTarget(target);
    var block = target.closest("[data-anchor-block]");
    focusTarget.focus({ preventScroll: true });
    (block || target).scrollIntoView({ block: "start" });
    if (block) target.scrollIntoView({ block: "nearest" });
    return true;
  }

  function anchorId(hash) {
    return decodeURIComponent((hash || "").slice(1));
  }

  // data-focus="<selector>": the element that takes focus after a simulated action. A target that cannot
  // take focus (a heading, a panel) is made programmatically focusable.
  function focusElement(target) {
    if (!target.matches(FOCUSABLE) && !target.hasAttribute("tabindex"))
      target.setAttribute("tabindex", "-1");
    target.focus();
  }

  function focusSelector(selector) {
    var target = selector && document.querySelector(selector);
    if (target) focusElement(target);
  }

  /* ---------- Simulated outcome: data-goto-state + data-focus ---------- */

  // A control with data-goto-state="<name>" fakes its outcome: a new history entry #state-<name> (Back
  // returns to the previous state through popstate or hashchange), the state is shown with every tab list
  // keeping its tab (A17), data-select-tab="<tab id>" then selects a tab the action names, and data-focus is
  // focused.
  function gotoState(trigger) {
    var name = trigger.getAttribute("data-goto-state");
    var dialog = trigger.closest("dialog");
    // The dialog's own close handler would return focus to its opener a task later, over data-focus.
    if (dialog) dialog.protoOpener = null;
    activatedControls[currentEntryId()] = trigger;
    history.pushState({ protoEntry: ENTRY_PREFIX + nextEntryNumber++ }, "", STATE_PREFIX + name);
    setState(name, { keepTabs: true });
    var namedTab = document.getElementById(trigger.getAttribute("data-select-tab") || "");
    if (namedTab) selectTab(namedTab, false);
    focusSelector(trigger.getAttribute("data-focus"));
  }

  /* ---------- Click and key delegation ---------- */

  // R1: an aria-disabled control stays focusable and does nothing when activated.
  document.addEventListener(
    "click",
    function (event) {
      var disabled = event.target.closest("[aria-disabled='true']");
      if (disabled) {
        // An icon button's reason is its tooltip (A764-7): a press shows it, on touch too.
        if (disabled.hasAttribute("data-tooltip")) setTooltip(disabled, true);
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  // R1 for a locked radio or checkbox (quiz answers while sending): Space and the arrow keys change
  // nothing. The click capture above cancels the click that Space, and in Chromium and WebKit an arrow key,
  // fires, and a cancelled click restores the checked state; but an arrow key still moves focus to the next
  // radio, which is then focused and unchecked. Cancelling the keys here keeps focus on the option, as the
  // app does by cancelling the arrow keys before Radix handles them (quiz.md "Sending").
  document.addEventListener(
    "keydown",
    function (event) {
      var el = event.target;
      if (!el.matches || !el.matches(LOCKABLE_INPUT)) return;
      if (!el.closest("[aria-disabled='true']")) return;
      if (LOCKED_KEYS.indexOf(event.key) !== -1) event.preventDefault();
    },
    true,
  );

  document.addEventListener("click", function (event) {
    var el = event.target;

    var themeToggle = el.closest("[data-theme-toggle]");
    if (themeToggle) {
      if (isThemeFixed) {
        themeToggle.setAttribute(
          "aria-pressed",
          String(themeToggle.getAttribute("aria-pressed") !== "true"),
        );
        return;
      }
      themeChosenByHand = true;
      setTheme(!root.classList.contains("dark"));
      return;
    }

    // A Sheet, the module dialog and the theory dialog close at the press of any of their links, before the
    // navigation, and return focus to their button; the link then does its own work. A press on the scrim
    // closes them too, as Radix does: the backdrop's clicks target the dialog element, at a point outside its box.
    var sheet = el.closest("dialog.sheet, dialog.dialog");
    if (sheet && el === sheet && isOutside(sheet, event)) {
      closeDialog(sheet);
      return;
    }
    if (sheet && el.closest("a[href]")) closeDialog(sheet);

    if (onPracticeClick(el) || onQuizClick(el)) return;

    var tab = el.closest("[role='tab']");
    if (tab) {
      selectTab(tab, true);
      return;
    }

    var groupItem = el.closest(".toggle-group > .toggle");
    if (groupItem) {
      selectToggleItem(groupItem);
      return;
    }

    var toggle = el.closest(".toggle[aria-pressed]");
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(toggle.getAttribute("aria-pressed") !== "true"));
      return;
    }

    var menuTrigger = el.closest("[data-menu-trigger]");
    if (menuTrigger) {
      if (openMenu && openMenu.trigger === menuTrigger) closeMenu(true);
      else showMenu(menuTrigger, true);
      return;
    }

    var menuItem = el.closest("[role^='menuitem']");
    if (menuItem && openMenu) {
      if (menuItem.getAttribute("role") === "menuitemcheckbox") {
        menuItem.setAttribute(
          "aria-checked",
          String(menuItem.getAttribute("aria-checked") !== "true"),
        );
        return;
      }
      var opener = openMenu.trigger;
      closeMenu(true);
      var menuDialog = menuItem.getAttribute("data-dialog-open");
      if (menuDialog) openDialog(menuDialog, opener);
      return;
    }
    if (openMenu && !openMenu.menu.contains(el)) closeMenu(false);

    var dialogOpener = el.closest("[data-dialog-open]");
    if (dialogOpener) {
      openDialog(dialogOpener.getAttribute("data-dialog-open"), dialogOpener);
      return;
    }

    var dialogCloser = el.closest("[data-dialog-close]");
    if (dialogCloser) {
      closeDialog(dialogCloser.closest("dialog"));
      return;
    }

    var collapsible = el.closest("[data-collapsible]");
    if (collapsible) {
      setCollapsible(collapsible, collapsible.getAttribute("aria-expanded") !== "true");
      return;
    }

    var paneControl = el.closest("[data-show-pane]");
    if (paneControl) {
      showPane(paneControl.getAttribute("data-show-pane"), paneControl);
      var tabId = paneControl.getAttribute("data-select-tab");
      if (tabId && document.getElementById(tabId)) selectTab(document.getElementById(tabId), false);
      focusSelector(paneControl.getAttribute("data-focus"));
      return;
    }

    var copy = el.closest("[data-copy]");
    if (copy) {
      var source = document.querySelector(copy.getAttribute("data-copy"));
      var denied = function () {
        var deniedLabel = copy.getAttribute("data-copy-denied");
        if (deniedLabel) copy.textContent = deniedLabel;
      };
      if (!source || !navigator.clipboard) {
        denied();
        return;
      }
      navigator.clipboard.writeText(source.textContent).catch(denied);
      return;
    }

    // An in-page link keeps the URL on its #state- hash, so a reload shows the same state.
    var anchor = el.closest("a[href^='#']");
    if (anchor && !event.defaultPrevented && !isStateHash(anchor.getAttribute("href"))) {
      if (focusAnchor(anchorId(anchor.getAttribute("href")))) event.preventDefault();
    }
  });

  // Registered after the dispatcher above, so it runs once a menu item or dialog button has done its own
  // work (closing the menu, closing the dialog); aria-disabled clicks never reach it (R1 capture above).
  document.addEventListener("click", function (event) {
    var trigger = event.target.closest("[data-goto-state]");
    if (trigger) gotoState(trigger);
  });

  document.addEventListener("keydown", function (event) {
    var el = event.target;
    // The first Esc closes only the tip (WCAG 1.4.13); cancelling the key keeps the browser from closing the
    // dialog or Sheet around it, which the next Esc does.
    if (event.key === "Escape" && closeOpenTips()) {
      event.preventDefault();
      return;
    }
    if (openMenu && openMenu.menu.contains(el)) {
      onMenuKey(event);
      return;
    }
    var tab = el.closest && el.closest("[role='tab']");
    if (tab && event.key === "Delete" && closeFileTab(tab)) {
      event.preventDefault();
      return;
    }
    if (tab) {
      onTabKey(event, tab);
      return;
    }
    var rovingItem =
      el.closest && el.parentElement && el.parentElement.matches(ROVING_GROUP) ? el : null;
    if (rovingItem && el.tagName === "BUTTON") {
      onRovingKey(event, rovingItem);
      return;
    }
    if (onPracticeKey(event, el)) return;
    var handle = el.closest && el.closest(SPLIT_HANDLE);
    if (handle) onHandleKey(event, handle);
  });

  /* ---------- Ordinary quiz: one question, checked at once (#764, quiz.md "Ordinary mode (#525)") ---------- */

  // [data-quiz] holds the questions ([data-quiz-question], the right values in data-answer) and the always
  // mounted [data-quiz-status]. Prototype only: the app asks the server and never sends a key to the browser.
  // data-quiz-views="right:1=b! wrong:1=a! question:1": the view of each state, "<state>:<question>[=<values>][!]",
  // "!" for a checked answer. data-passed-state and data-failed-state are the states "Показать результат" opens,
  // data-need is K. "Пройти заново" is a data-goto-state to the state whose view is question 1 with nothing
  // chosen ("question:1" above; a state not in the list has that view too). It starts over at any moment,
  // mid-attempt and after a pass too, and drops a check still running.
  var PROTO_CHECK_MS = 400; // long enough to see "Проверяем..."

  function quizQuestions(quiz) {
    return Array.prototype.slice.call(quiz.querySelectorAll("[data-quiz-question]"));
  }

  function resetQuestion(question) {
    question.removeAttribute("data-verdict");
    question.querySelectorAll("input").forEach(function (input) {
      input.checked = false;
    });
    question.querySelectorAll(".choice").forEach(function (choice) {
      choice.removeAttribute("data-verdict");
      choice.querySelectorAll("[data-quiz-mark]").forEach(function (mark) {
        mark.remove();
      });
    });
    question.querySelector(".choice-group").removeAttribute("aria-disabled");
    var explanation = question.querySelector("[data-quiz-explanation]");
    if (explanation) explanation.hidden = true;
    var button = question.querySelector("[data-quiz-check]");
    button.removeAttribute("data-verdict");
    button.removeAttribute("aria-busy");
    button.setAttribute("aria-disabled", "true");
    button.textContent = "Проверить";
  }

  function showQuestion(quiz, index) {
    quizQuestions(quiz).forEach(function (question, i) {
      question.hidden = i !== index;
    });
  }

  function markChoice(choice, isRight) {
    choice.setAttribute("data-verdict", isRight ? "right" : "wrong");
    var verdictWords = document.createElement("span");
    verdictWords.className = "sr-only-inline";
    verdictWords.textContent = isRight ? ", верно" : ", неверно";
    verdictWords.setAttribute("data-quiz-mark", "");
    choice.querySelector(".choice-text").appendChild(verdictWords);
    var mark = icon(isRight ? "check" : "x");
    mark.setAttribute("data-quiz-mark", "");
    choice.appendChild(mark);
  }

  function settleQuestion(quiz, question, isAnnounced) {
    var key = words(question.getAttribute("data-answer"));
    var chosen = Array.prototype.filter.call(question.querySelectorAll("input"), function (input) {
      return input.checked;
    });
    var isRight =
      chosen.length === key.length &&
      chosen.every(function (input) {
        return key.indexOf(input.value) >= 0;
      });
    // A wrong answer to a question with several right options (checkboxes) marks none of them: a mark per option would
    // give away the key.
    var isMultiple = question.querySelector("input[type='checkbox']") !== null;
    if (isRight || !isMultiple) {
      chosen.forEach(function (input) {
        markChoice(input.closest(".choice"), isRight);
      });
    }
    var verdict = isRight ? "Верно" : "Неверно";
    var questions = quizQuestions(quiz);
    var isLast = questions.indexOf(question) === questions.length - 1;
    question.setAttribute("data-verdict", isRight ? "right" : "wrong");
    question.querySelector(".choice-group").setAttribute("aria-disabled", "true");
    var button = question.querySelector("[data-quiz-check]");
    button.removeAttribute("aria-busy");
    button.removeAttribute("aria-disabled");
    button.setAttribute("data-verdict", isRight ? "right" : "wrong");
    button.textContent = verdict + (isLast ? ". Показать результат" : ". Следующий вопрос");
    var explanation = question.querySelector("[data-quiz-explanation]");
    if (explanation) explanation.hidden = !isRight;
    if (isAnnounced) quiz.querySelector("[data-quiz-status]").textContent = verdict;
  }

  function checkQuestion(quiz, question, button) {
    question.querySelector(".choice-group").setAttribute("aria-disabled", "true");
    button.setAttribute("aria-disabled", "true");
    button.setAttribute("aria-busy", "true");
    button.textContent = "Проверяем...";
    quiz.protoCheckTimer = window.setTimeout(function () {
      if (button.hasAttribute("aria-busy")) settleQuestion(quiz, question, true);
    }, PROTO_CHECK_MS);
  }

  function goOn(quiz, question, button) {
    var questions = quizQuestions(quiz);
    var index = questions.indexOf(question);
    quiz.querySelector("[data-quiz-status]").textContent = "";
    if (index < questions.length - 1) {
      showQuestion(quiz, index + 1);
      focusElement(questions[index + 1].querySelector(".question-progress > :first-child"));
      return;
    }
    var rightCount = quiz.querySelectorAll("[data-quiz-question][data-verdict='right']").length;
    var isPassed = rightCount >= Number(quiz.getAttribute("data-need"));
    var next = quiz.getAttribute(isPassed ? "data-passed-state" : "data-failed-state");
    if (!next) return;
    button.setAttribute("data-goto-state", next);
    gotoState(button);
    button.removeAttribute("data-goto-state");
    focusSelector(quiz.getAttribute(isPassed ? "data-passed-focus" : "data-failed-focus"));
  }

  function onQuizClick(el) {
    var button = el.closest("[data-quiz-check]");
    if (!button) return false;
    var question = button.closest("[data-quiz-question]");
    var quiz = question.closest("[data-quiz]");
    if (question.hasAttribute("data-verdict")) goOn(quiz, question, button);
    else checkQuestion(quiz, question, button);
    return true;
  }

  document.addEventListener("change", function (event) {
    var question = event.target.closest("[data-quiz-question]");
    if (!question || question.hasAttribute("data-verdict")) return;
    var hasChoice = Boolean(question.querySelector("input:checked"));
    question.querySelector("[data-quiz-check]").setAttribute("aria-disabled", String(!hasChoice));
  });

  function applyQuizView(quiz, state) {
    window.clearTimeout(quiz.protoCheckTimer);
    quizQuestions(quiz).forEach(resetQuestion);
    quiz.querySelector("[data-quiz-status]").textContent = "";
    var view = words(quiz.getAttribute("data-quiz-views")).filter(function (entry) {
      return entry.split(":")[0] === state;
    })[0];
    var parts = view ? view.split(":")[1].replace("!", "").split("=") : ["1"];
    var index = Number(parts[0]) - 1;
    var question = quizQuestions(quiz)[index];
    showQuestion(quiz, index);
    if (!parts[1]) return;
    var values = parts[1].split(",");
    question.querySelectorAll("input").forEach(function (input) {
      input.checked = values.indexOf(input.value) >= 0;
    });
    question.querySelector("[data-quiz-check]").setAttribute("aria-disabled", "false");
    if (view.indexOf("!") > 0) settleQuestion(quiz, question, false);
  }

  document.addEventListener("proto:statechange", function (event) {
    document.querySelectorAll("[data-quiz]").forEach(function (quiz) {
      applyQuizView(quiz, event.detail.state);
    });
  });

  /* ---------- Scrollable code: a code block is a Tab stop only while it overflows (WCAG 2.1.1) ---------- */

  // Every element with data-scroll-label="<name>" (each .code-block pre: lesson prose, quiz prompt and
  // quiz explanation; README "Scrollable code") that scrolls sideways takes tabindex="0", role="group" and
  // that name; one that fits takes none of them, because there is nothing to scroll. A focused element
  // keeps them until it loses focus, so a resize that makes it fit never drops focus to body.
  function syncScrollStop(el) {
    if (el.scrollWidth > el.clientWidth) {
      el.setAttribute("tabindex", "0");
      el.setAttribute("role", "group");
      el.setAttribute("aria-label", el.getAttribute("data-scroll-label"));
    } else if (document.activeElement !== el) {
      el.removeAttribute("tabindex");
      el.removeAttribute("role");
      el.removeAttribute("aria-label");
    }
  }

  // Showing, hiding and resizing an element all change its box, so one observer covers states, the
  // one-pane switch and the window width.
  var scrollStopObserver = new ResizeObserver(function (entries) {
    entries.forEach(function (entry) {
      syncScrollStop(entry.target);
    });
  });

  document.addEventListener("focusout", function (event) {
    var el = event.target;
    if (el.matches && el.matches(SCROLL_STOP)) syncScrollStop(el);
  });

  /* ---------- Editor frame focus ring: data-focus-inside (README "Environment frames") ---------- */

  // Focus inside an iframe matches no :focus or :focus-within in the parent document and fires no focus or
  // blur on the iframe element (Chromium and WebKit, measured), so :focus-within alone never draws the editor
  // frame's ring. The parent window's blur, with the iframe as the active element, is the signal that focus
  // went into it; the window's focus is the signal that it came back.
  window.addEventListener("blur", function () {
    var active = document.activeElement;
    var frame = active && active.tagName === "IFRAME" ? active.closest(".editor-frame") : null;
    if (frame) frame.setAttribute("data-focus-inside", "");
  });
  window.addEventListener("focus", function () {
    document.querySelectorAll(".editor-frame[data-focus-inside]").forEach(function (frame) {
      frame.removeAttribute("data-focus-inside");
    });
  });

  /* ---------- Step title: <title> follows the shown h1.step-title (frame-and-steps.md A525-16) ---------- */
  // The app's <title> equals the step h1, and a state may show another h1 (the last lesson of
  // the course). A page opened by a step link (?arrive=step) focuses the shown h1, the step change's arrival move.
  // Pages without an h1.step-title are left alone.
  function shownStepTitle() {
    return Array.prototype.slice
      .call(document.querySelectorAll("h1.step-title"))
      .filter(function (h1) {
        return h1.getClientRects().length > 0;
      })[0];
  }

  function syncStepTitle() {
    var h1 = shownStepTitle();
    if (h1) document.title = h1.textContent.trim();
  }

  function focusArrivalStepTitle() {
    if (new URLSearchParams(window.location.search).get("arrive") !== "step") return;
    window.setTimeout(function () {
      var h1 = shownStepTitle();
      if (h1) h1.focus();
    }, 0);
  }

  document.addEventListener("proto:statechange", function () {
    window.requestAnimationFrame(syncStepTitle);
  });

  // Prototype only: the app renders each step as its own route, so a step link always arrives. Here a step
  // link (?arrive=step) whose URL equals the current one except the hash (a link of the module dialog to the step
  // shown) would only move the fragment and leave focus on the link. It does the arrival in place instead: the URL is written (a new
  // entry when it differs, so Back returns), the state follows it, the window goes to the top and the shown
  // h1.step-title takes focus. In a Sheet the click dispatcher has already closed it; its opener stops being
  // the focus return target, as gotoState does for a dialog, and is marked collapsed here.
  function sameStepUrl(anchor) {
    var url = new URL(anchor.href, window.location.href);
    var isSamePage =
      url.origin === window.location.origin &&
      url.pathname === window.location.pathname &&
      url.search === window.location.search;
    return isSamePage && url.searchParams.get("arrive") === "step" ? url : null;
  }

  function arriveInPlace(anchor, url) {
    var sheet = anchor.closest("dialog");
    if (sheet) {
      setOpenerExpanded(sheet.protoOpener, false);
      sheet.protoOpener = null;
    }
    if (url.href !== window.location.href)
      history.pushState({ protoEntry: ENTRY_PREFIX + nextEntryNumber++ }, "", url.href);
    setState();
    syncStepTitle();
    window.scrollTo(0, 0);
    var h1 = shownStepTitle();
    if (h1) h1.focus();
  }

  // Registered after the click dispatcher, so a Sheet link's close has run; a modified or non-primary click
  // keeps the browser's own behaviour (a new tab or window).
  document.addEventListener("click", function (event) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var anchor = event.target.closest && event.target.closest("a[href]");
    var url = anchor && !anchor.hasAttribute("target") ? sameStepUrl(anchor) : null;
    if (!url) return;
    event.preventDefault();
    arriveInPlace(anchor, url);
  });

  /* ---------- Start ---------- */

  function start() {
    drawIcons(document);
    document.querySelectorAll(SCROLL_STOP).forEach(function (el) {
      scrollStopObserver.observe(el);
    });
    document.querySelectorAll(".dropdown-menu, .tooltip").forEach(function (el) {
      el.hidden = true;
    });
    document.querySelectorAll(SPLIT_HANDLE).forEach(function (handle) {
      setSplit(handle, Number(handle.getAttribute("aria-valuenow") || 50));
    });
    setTheme(root.classList.contains("dark"));
    document.querySelectorAll("[data-collapsible]").forEach(function (trigger) {
      setCollapsible(trigger, trigger.getAttribute("aria-expanded") === "true");
    });
    initTabs();
    initPractice();
    applyAllLayouts();
    setState();
    syncStepTitle();
  }

  // Arrival with an anchor hash (#<moduleId> from the dashboard) lands focus on that anchor. It runs
  // after load and one task later, because the browser's own fragment navigation runs after
  // DOMContentLoaded and would otherwise leave focus on body.
  function focusArrivalAnchor() {
    window.setTimeout(function () {
      var hash = window.location.hash;
      if (hash && !isStateHash(hash)) focusAnchor(anchorId(hash));
    }, 0);
  }

  // A typed or history-restored anchor hash moves focus and leaves the state as it is. A state hash (Back,
  // Forward, a typed #state-, the state index) returns focus to the control activated from that entry, else
  // repairs focus the change left on nothing. The anchor focus waits one task, as on arrival: when the
  // anchor target is not focusable itself (a section whose heading takes focus), the browser's fragment
  // step runs after this handler and would blur the heading back to body.
  function onHistoryMove() {
    var hash = window.location.hash;
    if (!hash || isStateHash(hash)) {
      setState(null, { repairFocus: true, focusReturn: rememberedControl() });
      return;
    }
    window.setTimeout(function () {
      focusAnchor(anchorId(hash));
    }, 0);
  }

  // Back and Forward between two entries whose query differs as well as the hash (a page that writes its
  // query with replaceState, as the lesson writes ?tab=) fire popstate and no hashchange, so the state
  // follows popstate. A move that fires both is handled once: by popstate, which comes first.
  var popstateEntry = null;

  function historyEntryKey() {
    var state = history.state;
    var entry = state && typeof state.protoEntry === "string" ? state.protoEntry : "";
    return window.location.hash + " " + entry;
  }

  window.addEventListener("popstate", function () {
    popstateEntry = historyEntryKey();
    onHistoryMove();
  });
  window.addEventListener("hashchange", function () {
    var isHandled = popstateEntry === historyEntryKey();
    popstateEntry = null;
    if (!isHandled) onHistoryMove();
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  if (document.readyState === "complete") focusArrivalAnchor();
  else window.addEventListener("load", focusArrivalAnchor);
  if (document.readyState === "complete") focusArrivalStepTitle();
  else window.addEventListener("load", focusArrivalStepTitle);

  // window.proto.setState stands for a change the learner did not make here (a re-read on return to the
  // tab, a stream event): focus it leaves on nothing is repaired, and an equal check status text of
  // another state is set again (B9); the same state sets nothing (B11).
  // statusTextGapMs: the gap a page script waits after the check status line's last text before it writes
  // a container of its own that must be announced after it (the lesson's history status container), so the
  // value has one source.
  window.proto = {
    statusTextGapMs: PROTO_STATUS_TEXT_GAP_MS,
    setState: function (name) {
      setState(name, { repairFocus: true, isBackground: true });
    },
    showPane: showPane,
    syncNotifications: syncNotifications,
    setTheme: setTheme,
    focusAnchor: focusAnchor,
  };
})();
