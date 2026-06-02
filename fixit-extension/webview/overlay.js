(function () {
  "use strict";
  if (window.__fixitOverlay) return;
  window.__fixitOverlay = true;

  var SNAP_THRESHOLD = 4;
  var MAX_UNDO = 50;

  // ── Design system ──
  var TOKENS = [
    { name: "amanecer", color: "#FAF7F0" },
    { name: "estrella", color: "#F5C842" },
    { name: "estrella-soft", color: "#FBE89D" },
    { name: "tinta", color: "#1A1A1A" },
    { name: "noche", color: "#0A0A0A" },
    { name: "sol", color: "#FF8C42" },
    { name: "penumbra", color: "#6B6357" },
    { name: "bruma", color: "#E8E2D0" },
    { name: "rojo", color: "#E24B4A" },
    { name: "naranja", color: "#BA7517" },
    { name: "verde", color: "#1D9E75" },
  ];
  var FONTS = [
    { label: "Manrope", value: "Manrope, system-ui, sans-serif", token: "font-display" },
    { label: "Inter", value: "Inter, system-ui, sans-serif", token: "font-body" },
    { label: "Space Mono", value: "'Space Mono', ui-monospace, monospace", token: "font-mono" },
  ];

  // ── State ──
  var state = {
    hoveredEl: null,
    selectedEl: null,
    isDragging: false,
    isResizing: false,
    isEditing: false,
    dragStartMouse: { x: 0, y: 0 },
    dragStartTranslate: { x: 0, y: 0 },
    resizeStartRect: null,
    resizeHandle: null,
    drafts: new Map(),
    guidesX: [],
    guidesY: [],
    undoStack: [],
    redoStack: [],
    savedTransition: "",
    resizeStartFontSize: 16,
    openDropdown: null,
  };

  // ═══════════════════════════════════════════════
  // ── DOM: Overlay elements ──
  // ═══════════════════════════════════════════════

  var overlay = document.createElement("div");
  overlay.id = "__fixit_overlay__";
  overlay.style.cssText = "position:fixed;inset:0;z-index:2147483646;pointer-events:none;";
  document.documentElement.appendChild(overlay);

  var hoverBox = document.createElement("div");
  hoverBox.style.cssText =
    "position:fixed;pointer-events:none;border:2px dashed rgba(245,200,66,0.5);" +
    "border-radius:3px;display:none;transition:all 0.08s ease;z-index:2147483646;";
  overlay.appendChild(hoverBox);

  var selectBox = document.createElement("div");
  selectBox.style.cssText =
    "position:fixed;pointer-events:none;border:2px solid #F5C842;" +
    "border-radius:3px;display:none;z-index:2147483646;";
  overlay.appendChild(selectBox);

  var label = document.createElement("div");
  label.style.cssText =
    "position:fixed;pointer-events:none;background:#F5C842;color:#1A1A1A;" +
    "font:600 11px/1 system-ui,sans-serif;padding:3px 7px;border-radius:3px;" +
    "display:none;z-index:2147483647;white-space:nowrap;";
  overlay.appendChild(label);

  var guideV = document.createElement("div");
  guideV.style.cssText =
    "position:fixed;top:0;width:0;height:100vh;display:none;pointer-events:none;" +
    "z-index:2147483647;border-left:1px dashed #00D4FF;";
  overlay.appendChild(guideV);

  var guideH = document.createElement("div");
  guideH.style.cssText =
    "position:fixed;left:0;width:100vw;height:0;display:none;pointer-events:none;" +
    "z-index:2147483647;border-top:1px dashed #00D4FF;";
  overlay.appendChild(guideH);

  var warningBadge = document.createElement("div");
  warningBadge.style.cssText =
    "position:fixed;pointer-events:none;background:rgba(245,200,66,0.92);color:#1A1A1A;" +
    "font:600 10px/1 system-ui,sans-serif;padding:3px 8px;border-radius:3px;" +
    "display:none;z-index:2147483647;white-space:nowrap;";
  overlay.appendChild(warningBadge);

  // ── Resize handles (8) ──
  var handles = [];
  var HANDLE_POSITIONS = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  var CURSOR_MAP = {
    nw: "nwse-resize", n: "ns-resize", ne: "nesw-resize", e: "ew-resize",
    se: "nwse-resize", s: "ns-resize", sw: "nesw-resize", w: "ew-resize",
  };

  for (var i = 0; i < HANDLE_POSITIONS.length; i++) {
    (function (pos) {
      var h = document.createElement("div");
      h.dataset.handle = pos;
      var isCorner = pos.length === 2;
      var sz = isCorner ? 10 : 8;
      h.style.cssText =
        "position:fixed;width:" + sz + "px;height:" + sz + "px;" +
        "background:#F5C842;border:2px solid #1A1A1A;" +
        "border-radius:" + (isCorner ? 2 : 1) + "px;display:none;" +
        "pointer-events:all;cursor:" + CURSOR_MAP[pos] +
        ";z-index:2147483647;transform:translate(-50%,-50%);";
      overlay.appendChild(h);
      handles.push(h);

      h.addEventListener("mousedown", function (e) {
        e.stopPropagation();
        e.preventDefault();
        if (!state.selectedEl) return;
        var el = state.selectedEl;

        // Check if width is constrained by CSS/classes
        var wantsWidth = pos.indexOf("e") !== -1 || pos.indexOf("w") !== -1 || pos.length === 2;
        if (wantsWidth && checkWidthConstrained(el)) {
          var classes = findWidthClasses(el);
          showConstraintDialog(el, classes, pos, e);
          return;
        }

        // Normal resize start
        pushUndo(el);
        state.savedTransition = el.style.transition;
        el.style.transition = "none";
        state.isResizing = true;
        state.resizeHandle = pos;
        state.dragStartMouse = { x: e.clientX, y: e.clientY };
        state.resizeStartRect = el.getBoundingClientRect();
        state.resizeStartFontSize = parseFloat(getComputedStyle(el).fontSize);
        var draft = getDraft(el);
        state.dragStartTranslate = { x: draft.translateX, y: draft.translateY };
        applyResizeTextStyles(el);
        handleMaxWidthOnResize(el);
        hideToolbar();
      });
    })(HANDLE_POSITIONS[i]);
  }

  // ── Capture layer ──
  var captureLayer = document.createElement("div");
  captureLayer.id = "__fixit_capture__";
  captureLayer.style.cssText =
    "position:fixed;inset:0;z-index:2147483645;pointer-events:all;cursor:default;";
  document.documentElement.appendChild(captureLayer);

  // ═══════════════════════════════════════════════
  // ── DOM: Floating toolbar ──
  // ═══════════════════════════════════════════════

  var TBTN = "background:none;border:none;color:#ccc;cursor:pointer;padding:4px 6px;" +
    "border-radius:3px;font:11px/1 system-ui,sans-serif;display:flex;align-items:center;" +
    "gap:3px;white-space:nowrap;";

  var toolbar = document.createElement("div");
  toolbar.id = "__fixit_toolbar__";
  toolbar.style.cssText =
    "position:fixed;display:none;z-index:2147483647;pointer-events:all;" +
    "background:#2D2D2D;border:1px solid #444;border-radius:6px;" +
    "padding:3px;align-items:center;gap:2px;" +
    "box-shadow:0 2px 8px rgba(0,0,0,0.3);";
  overlay.appendChild(toolbar);

  function makeDivider() {
    var d = document.createElement("div");
    d.style.cssText = "width:1px;height:16px;background:#444;flex-shrink:0;margin:0 2px;";
    return d;
  }

  // ── Font control ──
  var fontWrap = document.createElement("div");
  fontWrap.style.cssText = "position:relative;";

  var fontBtn = document.createElement("button");
  fontBtn.style.cssText = TBTN;
  var fontNameSpan = document.createElement("span");
  fontNameSpan.textContent = "Aa";
  fontBtn.appendChild(fontNameSpan);
  var fontArrow = document.createElement("span");
  fontArrow.style.cssText = "opacity:0.4;font-size:9px;margin-left:2px;";
  fontArrow.textContent = "\u25BE";
  fontBtn.appendChild(fontArrow);

  var fontDropdown = document.createElement("div");
  fontDropdown.style.cssText =
    "position:absolute;bottom:100%;left:0;margin-bottom:4px;" +
    "background:#2D2D2D;border:1px solid #444;border-radius:4px;" +
    "padding:2px;display:none;flex-direction:column;min-width:150px;" +
    "box-shadow:0 2px 8px rgba(0,0,0,0.3);";

  for (var fi = 0; fi < FONTS.length; fi++) {
    (function (font) {
      var opt = document.createElement("button");
      opt.style.cssText = TBTN + "width:100%;justify-content:space-between;padding:5px 8px;";
      var nameSpan = document.createElement("span");
      nameSpan.textContent = font.label;
      nameSpan.style.fontFamily = font.value;
      opt.appendChild(nameSpan);
      var tokenSpan = document.createElement("span");
      tokenSpan.style.cssText = "opacity:0.3;font-size:9px;";
      tokenSpan.textContent = font.token;
      opt.appendChild(tokenSpan);
      opt.addEventListener("mouseenter", function () { opt.style.background = "rgba(255,255,255,0.08)"; });
      opt.addEventListener("mouseleave", function () { opt.style.background = "none"; });
      opt.addEventListener("click", function (e) {
        e.stopPropagation();
        toolbarApplyFont(font);
        closeDropdowns();
      });
      fontDropdown.appendChild(opt);
    })(FONTS[fi]);
  }

  fontWrap.appendChild(fontBtn);
  fontWrap.appendChild(fontDropdown);
  toolbar.appendChild(fontWrap);
  fontBtn.addEventListener("click", function (e) { e.stopPropagation(); toggleDropdown("font"); });

  toolbar.appendChild(makeDivider());

  // ── Size control ──
  var sizeWrap = document.createElement("div");
  sizeWrap.style.cssText = "display:flex;align-items:center;gap:0;";

  var sizeMinus = document.createElement("button");
  sizeMinus.style.cssText = TBTN + "padding:3px 4px;font-weight:700;font-size:13px;";
  sizeMinus.textContent = "\u2212";
  sizeMinus.addEventListener("click", function (e) { e.stopPropagation(); toolbarChangeSize(-1); });

  var sizeInput = document.createElement("input");
  sizeInput.type = "text";
  sizeInput.style.cssText =
    "width:32px;background:#1E1E1E;border:1px solid #555;border-radius:3px;" +
    "color:#fff;font:11px/1 system-ui,sans-serif;text-align:center;padding:3px 2px;" +
    "outline:none;-moz-appearance:textfield;";
  sizeInput.addEventListener("focus", function () { sizeInput.style.borderColor = "#F5C842"; });
  sizeInput.addEventListener("blur", function () {
    sizeInput.style.borderColor = "#555";
    toolbarSetSizeFromInput();
  });
  sizeInput.addEventListener("keydown", function (e) {
    e.stopPropagation();
    if (e.key === "Enter") { sizeInput.blur(); }
    if (e.key === "Escape") {
      if (state.selectedEl) sizeInput.value = Math.round(parseFloat(getComputedStyle(state.selectedEl).fontSize));
      sizeInput.blur();
    }
    if (e.key === "ArrowUp") { e.preventDefault(); toolbarChangeSize(1); }
    if (e.key === "ArrowDown") { e.preventDefault(); toolbarChangeSize(-1); }
  });
  sizeInput.addEventListener("click", function (e) { e.stopPropagation(); sizeInput.select(); });

  var sizePlus = document.createElement("button");
  sizePlus.style.cssText = TBTN + "padding:3px 4px;font-weight:700;font-size:13px;";
  sizePlus.textContent = "+";
  sizePlus.addEventListener("click", function (e) { e.stopPropagation(); toolbarChangeSize(1); });

  sizeWrap.appendChild(sizeMinus);
  sizeWrap.appendChild(sizeInput);
  sizeWrap.appendChild(sizePlus);
  toolbar.appendChild(sizeWrap);

  toolbar.appendChild(makeDivider());

  // ── Color control ──
  var colorWrap = document.createElement("div");
  colorWrap.style.cssText = "position:relative;";

  var colorBtn = document.createElement("button");
  colorBtn.style.cssText = TBTN;
  var colorSwatch = document.createElement("div");
  colorSwatch.style.cssText =
    "width:14px;height:14px;border-radius:3px;border:1px solid rgba(255,255,255,0.2);";
  colorBtn.appendChild(colorSwatch);
  var colorArrow = document.createElement("span");
  colorArrow.style.cssText = "opacity:0.4;font-size:9px;margin-left:2px;";
  colorArrow.textContent = "\u25BE";
  colorBtn.appendChild(colorArrow);

  var colorDropdown = document.createElement("div");
  colorDropdown.style.cssText =
    "position:absolute;bottom:100%;left:50%;transform:translateX(-50%);" +
    "margin-bottom:4px;background:#2D2D2D;border:1px solid #444;border-radius:4px;" +
    "padding:6px;display:none;box-shadow:0 2px 8px rgba(0,0,0,0.3);";

  var tokenGrid = document.createElement("div");
  tokenGrid.style.cssText = "display:grid;grid-template-columns:repeat(6,1fr);gap:3px;";

  for (var ti = 0; ti < TOKENS.length; ti++) {
    (function (token) {
      var sw = document.createElement("div");
      sw.style.cssText =
        "width:22px;height:22px;border-radius:3px;cursor:pointer;" +
        "border:1px solid rgba(255,255,255,0.12);background:" + token.color +
        ";transition:transform 0.1s;";
      sw.title = token.name;
      sw.addEventListener("mouseenter", function () { sw.style.transform = "scale(1.15)"; });
      sw.addEventListener("mouseleave", function () { sw.style.transform = ""; });
      sw.addEventListener("click", function (e) {
        e.stopPropagation();
        toolbarApplyColor(token.color);
        closeDropdowns();
      });
      tokenGrid.appendChild(sw);
    })(TOKENS[ti]);
  }

  colorDropdown.appendChild(tokenGrid);
  colorWrap.appendChild(colorBtn);
  colorWrap.appendChild(colorDropdown);
  toolbar.appendChild(colorWrap);
  colorBtn.addEventListener("click", function (e) { e.stopPropagation(); toggleDropdown("color"); });

  toolbar.appendChild(makeDivider());

  // ── Align control ──
  var alignWrap = document.createElement("div");
  alignWrap.style.cssText = "display:flex;align-items:center;gap:1px;";
  var alignBtns = [];

  function makeAlignIcon(align) {
    var c = document.createElement("div");
    c.style.cssText = "width:12px;height:10px;display:flex;flex-direction:column;justify-content:space-between;";
    var widths = { left: [12, 8, 10], center: [8, 12, 8], right: [10, 8, 12] };
    var ws = widths[align];
    for (var li = 0; li < 3; li++) {
      var bar = document.createElement("div");
      bar.style.cssText = "height:2px;border-radius:1px;background:currentColor;width:" + ws[li] + "px;";
      if (align === "center") bar.style.margin = "0 auto";
      if (align === "right") bar.style.marginLeft = "auto";
      c.appendChild(bar);
    }
    return c;
  }

  var aligns = ["left", "center", "right"];
  for (var ai = 0; ai < aligns.length; ai++) {
    (function (align) {
      var btn = document.createElement("button");
      btn.style.cssText = TBTN + "padding:4px 5px;";
      btn.appendChild(makeAlignIcon(align));
      btn.addEventListener("click", function (e) { e.stopPropagation(); toolbarApplyAlign(align); });
      alignWrap.appendChild(btn);
      alignBtns.push({ btn: btn, align: align });
    })(aligns[ai]);
  }
  toolbar.appendChild(alignWrap);

  // ═══════════════════════════════════════════════
  // ── React Fiber: source location extraction ──
  // ═══════════════════════════════════════════════

  function getSourceLocation(el) {
    // Primary: data-fixit-loc attribute injected by the webpack loader
    if (el.dataset && el.dataset.fixitLoc) {
      var parts = el.dataset.fixitLoc.split(":");
      if (parts.length >= 3) {
        // Format: "filepath:line:col" — filepath may contain colons (Windows drive)
        var col = parseInt(parts.pop(), 10);
        var line = parseInt(parts.pop(), 10);
        var file = parts.join(":");
        return { fileName: file, lineNumber: line, columnNumber: col };
      }
    }
    // Fallback: React Fiber _debugSource (React < 19)
    for (var key in el) {
      if (key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")) {
        var fiber = el[key];
        while (fiber) {
          if (fiber._debugSource) return fiber._debugSource;
          fiber = fiber.return;
        }
      }
    }
    return null;
  }

  // ═══════════════════════════════════════════════
  // ── Utility: CSS escape, selectors ──
  // ═══════════════════════════════════════════════

  function cssEsc(str) {
    if (typeof CSS !== "undefined" && CSS.escape) return CSS.escape(str);
    return str.replace(/([!"#$%&'()*+,.\/:;<=>?@[\\\]^`{|}~])/g, "\\$1");
  }

  function generateSelector(el) {
    if (el.dataset && el.dataset.testid) {
      var s = '[data-testid="' + el.dataset.testid + '"]';
      try { if (document.querySelectorAll(s).length === 1) return s; } catch (e) {}
    }
    var parts = [];
    var cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      parts.unshift(selectorSegment(cur));
      if (cur.id) break;
      cur = cur.parentElement;
    }
    var selector = parts.join(" > ");
    try {
      var m = document.querySelectorAll(selector);
      if (m.length === 1 && m[0] === el) return selector;
    } catch (e) {}
    return nthChildPath(el);
  }

  function selectorSegment(el) {
    var tag = el.tagName.toLowerCase();
    if (el.id) return tag + "#" + cssEsc(el.id);
    var part = tag;
    if (el.className && typeof el.className === "string") {
      var classes = el.className.trim().split(/\s+/).filter(function (c) {
        return c && c.indexOf(":") === -1 && c.indexOf("[") === -1 && c.indexOf("group-") !== 0;
      }).slice(0, 4);
      if (classes.length > 0) part += "." + classes.map(cssEsc).join(".");
    }
    var parent = el.parentElement;
    if (parent) {
      var sameTag = [];
      for (var i = 0; i < parent.children.length; i++) {
        if (parent.children[i].tagName === el.tagName) sameTag.push(parent.children[i]);
      }
      if (sameTag.length > 1) part += ":nth-of-type(" + (sameTag.indexOf(el) + 1) + ")";
    }
    return part;
  }

  function nthChildPath(el) {
    var parts = [];
    var cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      var parent = cur.parentElement;
      if (!parent) break;
      var idx = 0;
      for (var i = 0; i < parent.children.length; i++) {
        if (parent.children[i] === cur) { idx = i + 1; break; }
      }
      parts.unshift(cur.tagName.toLowerCase() + ":nth-child(" + idx + ")");
      cur = parent;
    }
    return parts.join(" > ");
  }

  // ═══════════════════════════════════════════════
  // ── Draft helpers ──
  // ═══════════════════════════════════════════════

  function getDraft(el) {
    if (!state.drafts.has(el)) {
      var cs = getComputedStyle(el);
      var rect = el.getBoundingClientRect();
      state.drafts.set(el, {
        translateX: 0, translateY: 0,
        width: null, height: null,
        bg: null, color: null, text: null,
        fontFamily: null, fontSize: null, textAlign: null,

        original: {
          selector: generateSelector(el),
          source: getSourceLocation(el),
          tagName: el.tagName.toLowerCase(),
          id: el.id || "",
          className: typeof el.className === "string" ? el.className : "",
          textContent: (el.textContent || "").trim().substring(0, 200),
          rect: {
            x: Math.round(rect.left + window.scrollX),
            y: Math.round(rect.top + window.scrollY),
            w: Math.round(rect.width), h: Math.round(rect.height),
          },
          styles: {
            backgroundColor: cs.backgroundColor, color: cs.color,
            fontSize: cs.fontSize, fontFamily: cs.fontFamily,
            textAlign: cs.textAlign,
            maxWidth: cs.maxWidth, display: cs.display, position: cs.position,
            borderRadius: cs.borderRadius, overflow: cs.overflow,
            whiteSpace: cs.whiteSpace, wordBreak: cs.wordBreak,
          },
        },
        originalMaxWidth: null, maxWidthWarning: false, textStylesApplied: false,
        widthUnlocked: false, deleted: false,
      });
    }
    return state.drafts.get(el);
  }

  // ═══════════════════════════════════════════════
  // ── Position helpers ──
  // ═══════════════════════════════════════════════

  function positionBox(box, rect) {
    box.style.left = rect.left + "px";
    box.style.top = rect.top + "px";
    box.style.width = rect.width + "px";
    box.style.height = rect.height + "px";
  }

  function positionHandles(rect) {
    var l = rect.left, t = rect.top, r = l + rect.width, b = t + rect.height;
    var mx = (l + r) / 2, my = (t + b) / 2;
    var coords = {
      nw: [l, t], n: [mx, t], ne: [r, t], e: [r, my],
      se: [r, b], s: [mx, b], sw: [l, b], w: [l, my],
    };
    for (var j = 0; j < handles.length; j++) {
      var c = coords[handles[j].dataset.handle];
      handles[j].style.left = c[0] + "px";
      handles[j].style.top = c[1] + "px";
      handles[j].style.display = "block";
    }
  }

  function hideHandles() {
    for (var j = 0; j < handles.length; j++) handles[j].style.display = "none";
  }

  function updateOverlayUI(rect) {
    positionBox(selectBox, rect);
    positionHandles(rect);
    label.style.left = rect.left + "px";
    label.style.top = Math.max(0, rect.top - 22) + "px";
  }

  function positionToolbar(rect) {
    var tw = toolbar.offsetWidth || 260;
    var th = toolbar.offsetHeight || 30;
    var x = rect.left + (rect.width - tw) / 2;
    x = Math.max(4, Math.min(x, window.innerWidth - tw - 4));
    // Prefer BELOW the element
    var y = rect.bottom + 6;
    // If no room below, go above the label
    if (y + th > window.innerHeight - 4) {
      var labelTop = Math.max(0, rect.top - 22);
      y = labelTop - th - 4;
    }
    y = Math.max(4, y);
    toolbar.style.left = x + "px";
    toolbar.style.top = y + "px";
  }

  // ═══════════════════════════════════════════════
  // ── Element detection ──
  // ═══════════════════════════════════════════════

  var MEANINGFUL_TAGS = [
    "div", "section", "article", "nav", "header", "footer", "main", "aside",
    "button", "a", "img", "form", "ul", "ol", "li", "input", "textarea", "select",
    "h1", "h2", "h3", "h4", "h5", "h6", "p", "figure", "figcaption",
    "details", "summary", "table", "tr", "td", "th", "video", "audio", "canvas", "svg",
  ];

  function isMeaningful(el) {
    if (MEANINGFUL_TAGS.indexOf(el.tagName.toLowerCase()) !== -1) return true;
    if (el.id) return true;
    if (el.className && typeof el.className === "string" && el.className.trim().length > 0) return true;
    return false;
  }

  function findMeaningfulElement(el) {
    if (!el) return null;
    var cur = el;
    var steps = 0;
    while (cur && cur !== document.body && cur !== document.documentElement && steps < 5) {
      if (isMeaningful(cur)) {
        var r = cur.getBoundingClientRect();
        if (r.width >= 16 && r.height >= 16) return cur;
      }
      cur = cur.parentElement;
      steps++;
    }
    return el;
  }

  function elementLabel(el) {
    var tag = el.tagName.toLowerCase();
    var cls = el.className && typeof el.className === "string"
      ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    return tag + (el.id ? "#" + el.id : "") + cls;
  }

  function isFixitElement(el) {
    return el === overlay || overlay.contains(el) || el === captureLayer;
  }

  function getElementAt(x, y) {
    captureLayer.style.pointerEvents = "none";
    overlay.style.display = "none";
    var raw = document.elementFromPoint(x, y);
    overlay.style.display = "";
    captureLayer.style.pointerEvents = "all";
    if (!raw || raw === document.documentElement || raw === document.body) return null;
    if (isFixitElement(raw)) return null;
    return findMeaningfulElement(raw);
  }

  // ═══════════════════════════════════════════════
  // ── Box model data ──
  // ═══════════════════════════════════════════════

  function getBoxModelData(el) {
    var cs = getComputedStyle(el);
    var rect = el.getBoundingClientRect();
    return {
      width: Math.round(rect.width), height: Math.round(rect.height),
      x: Math.round(rect.left + window.scrollX), y: Math.round(rect.top + window.scrollY),
      margin: [
        Math.round(parseFloat(cs.marginTop) || 0), Math.round(parseFloat(cs.marginRight) || 0),
        Math.round(parseFloat(cs.marginBottom) || 0), Math.round(parseFloat(cs.marginLeft) || 0),
      ],
      padding: [
        Math.round(parseFloat(cs.paddingTop) || 0), Math.round(parseFloat(cs.paddingRight) || 0),
        Math.round(parseFloat(cs.paddingBottom) || 0), Math.round(parseFloat(cs.paddingLeft) || 0),
      ],
      border: [
        Math.round(parseFloat(cs.borderTopWidth) || 0), Math.round(parseFloat(cs.borderRightWidth) || 0),
        Math.round(parseFloat(cs.borderBottomWidth) || 0), Math.round(parseFloat(cs.borderLeftWidth) || 0),
      ],
      backgroundColor: cs.backgroundColor, color: cs.color,
      fontSize: cs.fontSize, fontFamily: cs.fontFamily,
      borderRadius: cs.borderRadius, display: cs.display, position: cs.position,
    };
  }

  // ═══════════════════════════════════════════════
  // ── Guides ──
  // ═══════════════════════════════════════════════

  function cacheGuidePositions(excludeEl) {
    state.guidesX = [window.innerWidth / 2];
    state.guidesY = [window.innerHeight / 2];
    var allEls = document.querySelectorAll("body *");
    var count = 0;
    for (var i = 0; i < allEls.length && count < 150; i++) {
      var el = allEls[i];
      if (el === excludeEl || isFixitElement(el)) continue;
      if (!isMeaningful(el)) continue;
      var r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) continue;
      if (r.bottom < -50 || r.top > window.innerHeight + 50) continue;
      if (r.right < -50 || r.left > window.innerWidth + 50) continue;
      state.guidesX.push(r.left, r.left + r.width / 2, r.right);
      state.guidesY.push(r.top, r.top + r.height / 2, r.bottom);
      count++;
    }
  }

  function checkGuides(rect) {
    var left = rect.left, cx = rect.left + rect.width / 2, right = rect.right;
    var top = rect.top, cy = rect.top + rect.height / 2, bottom = rect.bottom;
    var bxd = SNAP_THRESHOLD + 1, bxa = 0, bxp = null;
    var byd = SNAP_THRESHOLD + 1, bya = 0, byp = null;
    for (var i = 0; i < state.guidesX.length; i++) {
      var gx = state.guidesX[i], d;
      d = Math.abs(left - gx);   if (d < bxd) { bxd = d; bxa = gx - left;  bxp = gx; }
      d = Math.abs(cx - gx);     if (d < bxd) { bxd = d; bxa = gx - cx;    bxp = gx; }
      d = Math.abs(right - gx);  if (d < bxd) { bxd = d; bxa = gx - right; bxp = gx; }
    }
    for (var i = 0; i < state.guidesY.length; i++) {
      var gy = state.guidesY[i], d;
      d = Math.abs(top - gy);    if (d < byd) { byd = d; bya = gy - top;    byp = gy; }
      d = Math.abs(cy - gy);     if (d < byd) { byd = d; bya = gy - cy;     byp = gy; }
      d = Math.abs(bottom - gy); if (d < byd) { byd = d; bya = gy - bottom; byp = gy; }
    }
    guideV.style.display = bxp !== null ? "block" : "none";
    if (bxp !== null) guideV.style.left = Math.round(bxp) + "px";
    guideH.style.display = byp !== null ? "block" : "none";
    if (byp !== null) guideH.style.top = Math.round(byp) + "px";
    return { adjustX: bxa, adjustY: bya };
  }

  function hideGuides() { guideV.style.display = "none"; guideH.style.display = "none"; }

  // ═══════════════════════════════════════════════
  // ── Text element detection + reflow ──
  // ═══════════════════════════════════════════════

  var TEXT_TAGS = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "span", "a", "button", "li", "label", "td", "th"];

  function isTextElement(el) {
    var tag = el.tagName.toLowerCase();
    if (TEXT_TAGS.indexOf(tag) !== -1) return true;
    // div with direct text content and no complex children (img, svg, video, canvas)
    if (tag === "div" && el.textContent && el.textContent.trim().length > 0) {
      var dominated = el.querySelector("img, svg, video, canvas, iframe");
      if (!dominated) return true;
    }
    return false;
  }

  function applyResizeTextStyles(el) {
    var draft = getDraft(el);
    if (draft.textStylesApplied) return;
    draft.textStylesApplied = true;
    el.style.overflow = "visible";
    el.style.overflowWrap = "break-word";
    el.style.wordBreak = "break-word";
    el.style.whiteSpace = "normal";
  }

  // ═══════════════════════════════════════════════
  // ── Max-width warning ──
  // ═══════════════════════════════════════════════

  function handleMaxWidthOnResize(el) {
    var draft = getDraft(el);
    if (draft.originalMaxWidth !== null) return;
    var mw = draft.original.styles.maxWidth;
    if (mw && mw !== "none") {
      draft.originalMaxWidth = parseFloat(mw);
      el.style.maxWidth = "none";
    }
  }

  function checkMaxWidthWarning(el, rect) {
    var draft = getDraft(el);
    if (draft.originalMaxWidth === null) {
      warningBadge.style.display = "none";
      selectBox.style.borderStyle = "solid";
      draft.maxWidthWarning = false;
      return;
    }
    if (rect.width > draft.originalMaxWidth) {
      warningBadge.textContent = "max-width: " + Math.round(draft.originalMaxWidth) + "px";
      warningBadge.style.left = (rect.right + 6) + "px";
      warningBadge.style.top = rect.top + "px";
      warningBadge.style.display = "block";
      selectBox.style.borderStyle = "dashed";
      draft.maxWidthWarning = true;
    } else {
      warningBadge.style.display = "none";
      selectBox.style.borderStyle = "solid";
      draft.maxWidthWarning = false;
    }
  }

  // ═══════════════════════════════════════════════
  // ── Width constraint detection + dialog ──
  // ═══════════════════════════════════════════════

  function findWidthClasses(el) {
    var cn = typeof el.className === "string" ? el.className : "";
    var matches = cn.match(/\b(w-\S+|min-w-\S+|max-w-\S+|flex-1|flex-auto|flex-none|flex-grow|flex-shrink-0|basis-\S+|grow|shrink-0)\b/g);
    return matches || [];
  }

  function checkWidthConstrained(el) {
    var draft = getDraft(el);
    if (draft.widthUnlocked) return false;
    var rect = el.getBoundingClientRect();
    var origW = rect.width;
    var saved = {
      width: el.style.width, minWidth: el.style.minWidth,
      maxWidth: el.style.maxWidth, flex: el.style.flex,
      boxSizing: el.style.boxSizing, transition: el.style.transition,
      alignSelf: el.style.alignSelf, justifySelf: el.style.justifySelf,
    };

    function restore() {
      var k = Object.keys(saved);
      for (var i = 0; i < k.length; i++) el.style[k[i]] = saved[k[i]];
      void el.offsetHeight;
    }
    function tryWidth() { return Math.abs(el.getBoundingClientRect().width - origW) > 3; }

    // Test 1: only explicit width
    el.style.transition = "none";
    el.style.width = Math.max(20, origW - 80) + "px";
    void el.offsetHeight;
    if (tryWidth()) { restore(); return false; } // not constrained

    // Test 2: element-level overrides (own classes)
    el.style.minWidth = "0"; el.style.maxWidth = "none";
    el.style.flex = "none"; el.style.boxSizing = "border-box";
    void el.offsetHeight;
    if (tryWidth()) { restore(); state._constraintSource = "self"; return true; }

    // Test 3: parent-level — break out of flex/grid stretch
    el.style.alignSelf = "flex-start"; el.style.justifySelf = "start";
    void el.offsetHeight;
    if (tryWidth()) { restore(); state._constraintSource = "parent"; return true; }

    // Nothing works
    restore();
    return false;
  }

  function unlockWidth(el) {
    var draft = getDraft(el);
    var rect = el.getBoundingClientRect();
    draft.widthUnlocked = true;
    el.style.minWidth = "0";
    el.style.maxWidth = "none";
    el.style.flex = "none";
    el.style.boxSizing = "border-box";
    el.style.alignSelf = "flex-start";
    el.style.justifySelf = "start";
    el.style.width = Math.round(rect.width) + "px";
  }

  // ── Constraint dialog ──
  var constraintDialog = document.createElement("div");
  constraintDialog.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;display:none;" +
    "align-items:center;justify-content:center;pointer-events:all;" +
    "background:rgba(0,0,0,0.45);";
  overlay.appendChild(constraintDialog);

  var dialogCard = document.createElement("div");
  dialogCard.style.cssText =
    "background:#2D2D2D;border:1px solid #555;border-radius:8px;" +
    "padding:16px 20px;max-width:340px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.5);";
  constraintDialog.appendChild(dialogCard);

  var dialogTitle = document.createElement("div");
  dialogTitle.style.cssText =
    "font:600 13px/1.3 system-ui,sans-serif;color:#F5C842;margin-bottom:8px;";
  dialogTitle.textContent = "\u26A0 Ancho fijado por c\u00F3digo";
  dialogCard.appendChild(dialogTitle);

  var dialogMsg = document.createElement("div");
  dialogMsg.style.cssText =
    "font:12px/1.5 system-ui,sans-serif;color:#ccc;margin-bottom:14px;";
  dialogCard.appendChild(dialogMsg);

  var dialogBtns = document.createElement("div");
  dialogBtns.style.cssText = "display:flex;justify-content:flex-end;gap:8px;";
  dialogCard.appendChild(dialogBtns);

  var btnCancel = document.createElement("button");
  btnCancel.style.cssText =
    "background:none;border:1px solid #666;color:#ccc;padding:5px 14px;" +
    "border-radius:4px;cursor:pointer;font:12px system-ui,sans-serif;";
  btnCancel.textContent = "Cancelar";
  dialogBtns.appendChild(btnCancel);

  var btnContinue = document.createElement("button");
  btnContinue.style.cssText =
    "background:#F5C842;border:none;color:#1A1A1A;padding:5px 14px;" +
    "border-radius:4px;cursor:pointer;font:600 12px system-ui,sans-serif;";
  btnContinue.textContent = "Continuar";
  dialogBtns.appendChild(btnContinue);

  var pendingResizeEl = null;
  var pendingResizeEvent = null;
  var pendingResizeHandle = null;

  function showConstraintDialog(el, classes, handle, origEvent) {
    var fromParent = state._constraintSource === "parent";
    var parentClasses = [];
    if (fromParent && el.parentElement) {
      var pcn = typeof el.parentElement.className === "string" ? el.parentElement.className : "";
      parentClasses = pcn.match(/\b(flex|grid|inline-flex|inline-grid|items-\S+|justify-\S+|w-\S+|gap-\S+|col-\S+)\b/g) || [];
    }
    var displayClasses = fromParent ? parentClasses : classes;
    var classText = displayClasses.length > 0
      ? "Clases" + (fromParent ? " del padre" : "") + ": " + displayClasses.join(", ")
      : "Estilo CSS" + (fromParent ? " del contenedor padre" : "");
    var reasonText = fromParent
      ? "El ancho de este elemento est\u00E1 fijado por su contenedor padre."
      : "El ancho de este elemento est\u00E1 fijado por el c\u00F3digo.";
    dialogMsg.innerHTML =
      "<span style='font-family:monospace;font-size:11px;color:#F5C842;'>" + classText + "</span><br><br>" +
      reasonText + " \u00BFEditarlo en el borrador?";
    constraintDialog.style.display = "flex";
    pendingResizeEl = el;
    pendingResizeEvent = origEvent;
    pendingResizeHandle = handle;
  }

  function hideConstraintDialog() {
    constraintDialog.style.display = "none";
    pendingResizeEl = null;
    pendingResizeEvent = null;
    pendingResizeHandle = null;
  }

  btnCancel.addEventListener("click", function (e) {
    e.stopPropagation();
    hideConstraintDialog();
  });

  btnContinue.addEventListener("click", function (e) {
    e.stopPropagation();
    if (!pendingResizeEl) { hideConstraintDialog(); return; }
    var el = pendingResizeEl;
    var handle = pendingResizeHandle;
    var origE = pendingResizeEvent;
    hideConstraintDialog();

    // Snapshot BEFORE unlocking — captures all original inline styles
    pushUndo(el);
    unlockWidth(el);
    applyResizeTextStyles(el);
    handleMaxWidthOnResize(el);

    // Start the resize
    state.savedTransition = el.style.transition;
    el.style.transition = "none";
    state.isResizing = true;
    state.resizeHandle = handle;
    state.dragStartMouse = { x: origE.clientX, y: origE.clientY };
    state.resizeStartRect = el.getBoundingClientRect();
    state.resizeStartFontSize = parseFloat(getComputedStyle(el).fontSize);
    var draft = getDraft(el);
    state.dragStartTranslate = { x: draft.translateX, y: draft.translateY };
    hideToolbar();
  });

  // ═══════════════════════════════════════════════
  // ── Undo / Redo ──
  // ═══════════════════════════════════════════════

  function snapshotElement(el) {
    var draft = getDraft(el);
    return {
      el: el,
      draft: {
        translateX: draft.translateX, translateY: draft.translateY,
        width: draft.width, height: draft.height,
        bg: draft.bg, color: draft.color, text: draft.text,
        fontFamily: draft.fontFamily, fontSize: draft.fontSize, textAlign: draft.textAlign,
        textStylesApplied: draft.textStylesApplied,
        originalMaxWidth: draft.originalMaxWidth, maxWidthWarning: draft.maxWidthWarning,
        widthUnlocked: draft.widthUnlocked, deleted: draft.deleted,
      },
      styles: {
        transform: el.style.transform, width: el.style.width, height: el.style.height,
        backgroundColor: el.style.backgroundColor, color: el.style.color,
        maxWidth: el.style.maxWidth, minWidth: el.style.minWidth,
        overflow: el.style.overflow,
        wordBreak: el.style.wordBreak, whiteSpace: el.style.whiteSpace,
        overflowWrap: el.style.overflowWrap, transition: el.style.transition,
        fontFamily: el.style.fontFamily, fontSize: el.style.fontSize,
        textAlign: el.style.textAlign,
        flex: el.style.flex, boxSizing: el.style.boxSizing,
        display: el.style.display,
        alignSelf: el.style.alignSelf, justifySelf: el.style.justifySelf,
      },
      innerHTML: el.innerHTML,
    };
  }

  function restoreSnapshot(snap) {
    var el = snap.el;
    var draft = getDraft(el);

    // 1. Block all CSS transitions for instant restore
    el.style.transition = "none";

    // 2. Restore draft state
    var keys = Object.keys(snap.draft);
    for (var i = 0; i < keys.length; i++) draft[keys[i]] = snap.draft[keys[i]];

    // 3. Restore inline styles EXCEPT transition
    var skeys = Object.keys(snap.styles);
    for (var i = 0; i < skeys.length; i++) {
      if (skeys[i] === "transition") continue;
      el.style[skeys[i]] = snap.styles[skeys[i]];
    }

    // 4. Restore HTML structure (preserves child elements like SVG icons)
    if (snap.innerHTML !== el.innerHTML) el.innerHTML = snap.innerHTML;

    // 5. Force reflow — commits all changes without animation
    void el.offsetHeight;

    // 6. Now restore transition (future interactions animate normally)
    el.style.transition = snap.styles.transition || "";

    if (state.selectedEl === el) select(el);
    sendChangelog();
  }

  function pushUndo(el) {
    state.undoStack.push(snapshotElement(el));
    if (state.undoStack.length > MAX_UNDO) state.undoStack.shift();
    state.redoStack = [];
  }

  function undo() {
    if (state.undoStack.length === 0) return;
    var snap = state.undoStack.pop();
    state.redoStack.push(snapshotElement(snap.el));
    restoreSnapshot(snap);
  }

  function redo() {
    if (state.redoStack.length === 0) return;
    var snap = state.redoStack.pop();
    state.undoStack.push(snapshotElement(snap.el));
    restoreSnapshot(snap);
  }

  // ═══════════════════════════════════════════════
  // ── Changelog ──
  // ═══════════════════════════════════════════════

  function computeChanges(el) {
    var draft = state.drafts.get(el);
    if (!draft || !draft.original) return [];
    var changes = [];
    var orig = draft.original;
    if (draft.translateX !== 0 || draft.translateY !== 0)
      changes.push({ property: "position",
        from: { x: orig.rect.x, y: orig.rect.y },
        to: { x: orig.rect.x + Math.round(draft.translateX), y: orig.rect.y + Math.round(draft.translateY) } });
    if (draft.width !== null || draft.height !== null)
      changes.push({ property: "size",
        from: { w: orig.rect.w, h: orig.rect.h },
        to: { w: draft.width !== null ? draft.width : orig.rect.w, h: draft.height !== null ? draft.height : orig.rect.h } });
    if (draft.bg !== null)
      changes.push({ property: "backgroundColor", from: orig.styles.backgroundColor, to: draft.bg });
    if (draft.color !== null)
      changes.push({ property: "color", from: orig.styles.color, to: draft.color });
    if (draft.text !== null && draft.text !== orig.textContent)
      changes.push({ property: "text", from: orig.textContent, to: draft.text });
    if (draft.fontFamily !== null)
      changes.push({ property: "fontFamily", from: orig.styles.fontFamily, to: draft.fontFamily });
    if (draft.fontSize !== null)
      changes.push({ property: "fontSize", from: orig.styles.fontSize, to: draft.fontSize });
    if (draft.textAlign !== null && draft.textAlign !== orig.styles.textAlign)
      changes.push({ property: "textAlign", from: orig.styles.textAlign, to: draft.textAlign });
    if (draft.maxWidthWarning)
      changes.push({ property: "maxWidth", from: draft.originalMaxWidth + "px", to: (draft.width || orig.rect.w) + "px", warning: true });
    if (draft.deleted)
      changes.push({ property: "deleted", from: "visible", to: "hidden" });
    return changes;
  }

  function sendChangelog() {
    var entries = [];
    state.drafts.forEach(function (draft, el) {
      if (!draft.original) return;
      var changes = computeChanges(el);
      if (changes.length === 0) return;
      entries.push({
        selector: draft.original.selector, sourceLocation: draft.original.source || null,
        tagName: draft.original.tagName, id: draft.original.id,
        className: draft.original.className, textContent: draft.original.textContent,
        changes: changes,
      });
    });
    console.log("[Fixit overlay] sendChangelog:", entries.length, "entries", entries.length > 0 ? entries[0].changes : "none");
    notifyParent("changelog-update", { entries: entries });
  }

  // ═══════════════════════════════════════════════
  // ── Toolbar logic ──
  // ═══════════════════════════════════════════════

  function toggleDropdown(which) {
    if (state.openDropdown === which) { closeDropdowns(); return; }
    closeDropdowns();
    state.openDropdown = which;
    if (which === "font") fontDropdown.style.display = "flex";
    if (which === "color") colorDropdown.style.display = "block";
  }

  function closeDropdowns() {
    state.openDropdown = null;
    fontDropdown.style.display = "none";
    colorDropdown.style.display = "none";
  }

  function showToolbar(el) {
    updateToolbarState(el);
    toolbar.style.display = "flex";
    positionToolbar(el.getBoundingClientRect());
  }

  function hideToolbar() {
    toolbar.style.display = "none";
    closeDropdowns();
  }

  function updateToolbarState(el) {
    var cs = getComputedStyle(el);
    colorSwatch.style.background = cs.color;
    // Show font name
    var rawFont = cs.fontFamily || "";
    var firstName = rawFont.split(",")[0].replace(/['"]/g, "").trim();
    fontNameSpan.textContent = firstName || "Aa";
    fontNameSpan.style.fontFamily = rawFont;
    // Show font size
    sizeInput.value = Math.round(parseFloat(cs.fontSize));
    // Align state
    var align = cs.textAlign || "left";
    if (align === "start") align = "left";
    if (align === "end") align = "right";
    for (var i = 0; i < alignBtns.length; i++) {
      var active = alignBtns[i].align === align;
      alignBtns[i].btn.style.background = active ? "rgba(245,200,66,0.15)" : "none";
      alignBtns[i].btn.style.color = active ? "#F5C842" : "#ccc";
    }
  }

  function toolbarApplyFont(font) {
    if (!state.selectedEl) return;
    pushUndo(state.selectedEl);
    var draft = getDraft(state.selectedEl);
    draft.fontFamily = font.value;
    state.selectedEl.style.fontFamily = font.value;
    sendState(); sendChangelog();
  }

  function toolbarChangeSize(delta) {
    if (!state.selectedEl) return;
    pushUndo(state.selectedEl);
    var cur = Math.round(parseFloat(getComputedStyle(state.selectedEl).fontSize));
    var next = Math.max(8, cur + delta);
    var draft = getDraft(state.selectedEl);
    draft.fontSize = next + "px";
    state.selectedEl.style.fontSize = next + "px";
    sizeInput.value = next;
    sendState(); sendChangelog();
  }

  function toolbarSetSizeFromInput() {
    if (!state.selectedEl) return;
    var val = parseInt(sizeInput.value, 10);
    if (isNaN(val) || val < 1) {
      sizeInput.value = Math.round(parseFloat(getComputedStyle(state.selectedEl).fontSize));
      return;
    }
    val = Math.max(8, Math.min(val, 999));
    pushUndo(state.selectedEl);
    var draft = getDraft(state.selectedEl);
    draft.fontSize = val + "px";
    state.selectedEl.style.fontSize = val + "px";
    sizeInput.value = val;
    sendState(); sendChangelog();
  }

  function toolbarApplyColor(color) {
    if (!state.selectedEl) return;
    console.log("[Fixit overlay] toolbarApplyColor:", color, "element:", state.selectedEl.tagName);
    pushUndo(state.selectedEl);
    var draft = getDraft(state.selectedEl);
    draft.color = color;
    state.selectedEl.style.color = color;
    colorSwatch.style.background = color;
    sendState(); sendChangelog();
  }

  function toolbarApplyAlign(align) {
    if (!state.selectedEl) return;
    pushUndo(state.selectedEl);
    var draft = getDraft(state.selectedEl);
    draft.textAlign = align;
    state.selectedEl.style.textAlign = align;
    for (var i = 0; i < alignBtns.length; i++) {
      var active = alignBtns[i].align === align;
      alignBtns[i].btn.style.background = active ? "rgba(245,200,66,0.15)" : "none";
      alignBtns[i].btn.style.color = active ? "#F5C842" : "#ccc";
    }
    sendState(); sendChangelog();
  }

  // ═══════════════════════════════════════════════
  // ── Event handlers ──
  // ═══════════════════════════════════════════════

  captureLayer.addEventListener("mousemove", function (e) {
    if (state.isDragging || state.isResizing) return;
    var el = getElementAt(e.clientX, e.clientY);
    if (el && el !== state.selectedEl) {
      state.hoveredEl = el;
      positionBox(hoverBox, el.getBoundingClientRect());
      hoverBox.style.display = "block";
    } else {
      state.hoveredEl = null;
      hoverBox.style.display = "none";
    }
  });

  captureLayer.addEventListener("mousedown", function (e) {
    if (e.button !== 0) return;
    closeDropdowns();
    if (state.isEditing) finishTextEditing();

    var el = getElementAt(e.clientX, e.clientY);
    if (!el) { deselect(); return; }

    if (el === state.selectedEl) {
      pushUndo(el);
      state.savedTransition = el.style.transition;
      el.style.transition = "none";
      state.isDragging = true;
      var draft = getDraft(el);
      state.dragStartMouse = { x: e.clientX, y: e.clientY };
      state.dragStartTranslate = { x: draft.translateX, y: draft.translateY };
      captureLayer.style.cursor = "grabbing";
      hoverBox.style.display = "none";
      hideToolbar();
      cacheGuidePositions(el);
      return;
    }
    select(el);
  });

  captureLayer.addEventListener("dblclick", function (e) {
    if (!state.selectedEl) return;
    var el = state.selectedEl;
    var tag = el.tagName.toLowerCase();
    var textTags = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "span", "a", "button", "li", "label", "td", "th", "div"];
    if (textTags.indexOf(tag) === -1) return;
    if (!el.textContent || !el.textContent.trim()) return;
    startTextEditing(el);
  });

  // ── Overlay text editor (works with React) ──
  var textEditor = document.createElement("div");
  textEditor.style.cssText =
    "position:fixed;display:none;z-index:2147483647;pointer-events:all;" +
    "outline:2px solid #F5C842;outline-offset:2px;box-sizing:border-box;" +
    "background:transparent;cursor:text;white-space:pre-wrap;word-break:break-word;";
  textEditor.contentEditable = "true";
  overlay.appendChild(textEditor);

  function startTextEditing(el) {
    pushUndo(el);
    state.isEditing = true;
    hideToolbar();

    // Position and style the overlay editor to match the element
    var rect = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    textEditor.style.left = rect.left + "px";
    textEditor.style.top = rect.top + "px";
    textEditor.style.width = rect.width + "px";
    textEditor.style.minHeight = rect.height + "px";
    textEditor.style.fontFamily = cs.fontFamily;
    textEditor.style.fontSize = cs.fontSize;
    textEditor.style.fontWeight = cs.fontWeight;
    textEditor.style.lineHeight = cs.lineHeight;
    textEditor.style.letterSpacing = cs.letterSpacing;
    textEditor.style.color = cs.color;
    textEditor.style.textAlign = cs.textAlign;
    textEditor.style.padding = cs.padding;
    textEditor.textContent = el.textContent;
    textEditor.style.display = "block";

    // Hide the real element's text visually
    el.style.color = "transparent";

    textEditor.focus();
    var range = document.createRange();
    range.selectNodeContents(textEditor);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    textEditor.__fixitBlur = function () { setTimeout(function () { finishTextEditing(); }, 100); };
    textEditor.__fixitKey = function (ev) {
      if (ev.key === "Escape") { ev.preventDefault(); finishTextEditing(); }
      ev.stopPropagation(); // prevent Fixit shortcuts during editing
    };
    textEditor.addEventListener("blur", textEditor.__fixitBlur);
    textEditor.addEventListener("keydown", textEditor.__fixitKey);
    notifyParent("editing-started", { text: el.textContent });
  }

  function finishTextEditing() {
    if (!state.isEditing || !state.selectedEl) return;
    var el = state.selectedEl;
    state.isEditing = false;

    // Read text from overlay editor
    var newText = textEditor.textContent;
    textEditor.style.display = "none";
    if (textEditor.__fixitBlur) { textEditor.removeEventListener("blur", textEditor.__fixitBlur); delete textEditor.__fixitBlur; }
    if (textEditor.__fixitKey) { textEditor.removeEventListener("keydown", textEditor.__fixitKey); delete textEditor.__fixitKey; }
    window.getSelection().removeAllRanges();

    // Restore element text color
    var draft = getDraft(el);
    el.style.color = draft.color || "";

    // Apply text to the real element
    draft.text = newText;
    el.textContent = newText;

    // MutationObserver: re-apply if React re-renders
    watchDraftText(el);

    notifyParent("editing-finished", { text: newText });
    sendChangelog();
    select(el);
  }

  // Persistent observer per element — re-applies draft text if React overwrites
  function watchDraftText(el) {
    if (el.__fixitTextObserver) { el.__fixitTextObserver.disconnect(); delete el.__fixitTextObserver; }
    var draft = state.drafts.get(el);
    if (!draft || draft.text === null) return;
    var observer = new MutationObserver(function () {
      var d = state.drafts.get(el);
      if (!d || d.text === null) { observer.disconnect(); delete el.__fixitTextObserver; return; }
      if (el.textContent !== d.text) {
        observer.disconnect();
        el.textContent = d.text;
        observer.observe(el, { childList: true, characterData: true, subtree: true });
      }
    });
    observer.observe(el, { childList: true, characterData: true, subtree: true });
    el.__fixitTextObserver = observer;
  }

  // ── Drag & Resize — DIRECT 1:1 ──
  document.addEventListener("mousemove", function (e) {
    if (!state.selectedEl) return;
    if (!state.isDragging && !state.isResizing) return;
    var el = state.selectedEl;

    if (state.isDragging) {
      var draft = getDraft(el);
      draft.translateX = state.dragStartTranslate.x + (e.clientX - state.dragStartMouse.x);
      draft.translateY = state.dragStartTranslate.y + (e.clientY - state.dragStartMouse.y);
      el.style.transform = "translate(" + draft.translateX + "px," + draft.translateY + "px)";
      var rect = el.getBoundingClientRect();
      var snap = checkGuides(rect);
      if (snap.adjustX !== 0 || snap.adjustY !== 0) {
        draft.translateX += snap.adjustX;
        draft.translateY += snap.adjustY;
        el.style.transform = "translate(" + draft.translateX + "px," + draft.translateY + "px)";
        rect = el.getBoundingClientRect();
      }
      updateOverlayUI(rect);
      sendState();
    }

    if (state.isResizing) {
      var dx = e.clientX - state.dragStartMouse.x, dy = e.clientY - state.dragStartMouse.y;
      var draft = getDraft(el), h = state.resizeHandle, sr = state.resizeStartRect, MIN = 20;
      var isCorner = h.length === 2;
      var isProportional = isCorner || e.shiftKey;
      var isText = isTextElement(el);
      var changesW = h.indexOf("e") !== -1 || h.indexOf("w") !== -1;
      var changesH = h.indexOf("n") !== -1 || h.indexOf("s") !== -1;
      var onlyHorizontal = changesW && !changesH;

      var newW = sr.width, newH = sr.height;
      if (h.indexOf("e") !== -1) newW = Math.max(MIN, sr.width + dx);
      if (h.indexOf("w") !== -1) newW = Math.max(MIN, sr.width - dx);
      if (h.indexOf("s") !== -1) newH = Math.max(MIN, sr.height + dy);
      if (h.indexOf("n") !== -1) newH = Math.max(MIN, sr.height - dy);

      // Proportional aspect-ratio lock (corner or Shift)
      if (isProportional && sr.width > 0 && sr.height > 0) {
        var scale = Math.min(newW / sr.width, newH / sr.height);
        newW = Math.max(MIN, sr.width * scale);
        newH = Math.max(MIN, sr.height * scale);
      }

      // Translate adjustment for w/n handles
      var newTX = state.dragStartTranslate.x, newTY = state.dragStartTranslate.y;
      if (h.indexOf("w") !== -1) newTX = state.dragStartTranslate.x + (sr.width - newW);
      if (h.indexOf("n") !== -1) newTY = state.dragStartTranslate.y + (sr.height - newH);
      draft.translateX = newTX; draft.translateY = newTY;
      draft.width = Math.round(newW);
      el.style.transform = "translate(" + draft.translateX + "px," + draft.translateY + "px)";
      el.style.width = draft.width + "px";

      // FIX 4: Proportional font scaling for text elements
      if (isProportional && isText && sr.width > 0) {
        var fontScale = newW / sr.width;
        var newFS = Math.max(8, Math.round(state.resizeStartFontSize * fontScale * 10) / 10);
        draft.fontSize = newFS + "px";
        el.style.fontSize = newFS + "px";
      }

      // FIX 2: Text elements with horizontal-only handles → height auto
      if (isText && onlyHorizontal) {
        draft.height = null;
        el.style.height = "auto";
      } else {
        draft.height = Math.round(newH);
        el.style.height = draft.height + "px";
      }

      var rect = el.getBoundingClientRect();
      updateOverlayUI(rect);
      checkMaxWidthWarning(el, rect);
      sendState();
    }
  }, true);

  document.addEventListener("mouseup", function () {
    if (state.isDragging || state.isResizing) {
      if (state.selectedEl) {
        state.selectedEl.style.transition = state.savedTransition;
        showToolbar(state.selectedEl);
      }
      state.isDragging = false;
      state.isResizing = false;
      state.resizeHandle = null;
      captureLayer.style.cursor = "default";
      hideGuides();
      sendChangelog();
    }
  }, true);

  // ── Select / deselect ──
  function select(el) {
    getDraft(el);
    state.selectedEl = el;
    // DEBUG: verify data-fixit-loc presence
    console.log("[Fixit] select:", el.tagName, "data-fixit-loc:", el.getAttribute("data-fixit-loc"), "source:", getDraft(el).original.source);
    var rect = el.getBoundingClientRect();
    positionBox(selectBox, rect);
    selectBox.style.display = "block";
    selectBox.style.borderStyle = "solid";
    positionHandles(rect);
    label.textContent = elementLabel(el);
    label.style.left = rect.left + "px";
    label.style.top = Math.max(0, rect.top - 22) + "px";
    label.style.display = "block";
    hoverBox.style.display = "none";
    warningBadge.style.display = "none";
    showToolbar(el);
    var source = getDraft(el).original.source;
    notifyParent("selected", {
      tag: el.tagName.toLowerCase(), id: el.id,
      className: typeof el.className === "string" ? el.className : "",
      label: elementLabel(el), boxModel: getBoxModelData(el),
      sourceLocation: source || null,
    });
  }

  function deselect() {
    state.selectedEl = null;
    selectBox.style.display = "none";
    selectBox.style.borderStyle = "solid";
    label.style.display = "none";
    warningBadge.style.display = "none";
    hideHandles(); hideGuides(); hideToolbar();
    notifyParent("deselected", {});
  }

  // ── Communication ──
  function notifyParent(type, data) {
    var msg = Object.assign({ source: "fixit-overlay", type: type }, data);
    console.log("[Fixit overlay] notifyParent:", type, "keys:", Object.keys(msg).join(","), "parent===self:", window.parent === window);
    try {
      window.parent.postMessage(msg, "*");
    } catch (err) {
      console.error("[Fixit overlay] postMessage FAILED:", err);
    }
  }
  function sendState() {
    if (!state.selectedEl) return;
    notifyParent("state-update", getBoxModelData(state.selectedEl));
  }

  // ── Receive commands ──
  window.addEventListener("message", function (e) {
    var msg = e.data;
    if (!msg || msg.source !== "fixit-panel") return;
    if (msg.type === "set-color" && state.selectedEl) {
      pushUndo(state.selectedEl);
      var draft = getDraft(state.selectedEl);
      if (msg.property === "backgroundColor") { draft.bg = msg.value; state.selectedEl.style.backgroundColor = msg.value; }
      else if (msg.property === "color") { draft.color = msg.value; state.selectedEl.style.color = msg.value; }
      sendState(); sendChangelog();
    }
    if (msg.type === "set-color-global" && state.selectedEl) {
      var targetBg = getComputedStyle(state.selectedEl).backgroundColor;
      var allEls = document.querySelectorAll("body *");
      for (var k = 0; k < allEls.length; k++) {
        if (isFixitElement(allEls[k])) continue;
        if (getComputedStyle(allEls[k]).backgroundColor === targetBg) {
          pushUndo(allEls[k]);
          var d = getDraft(allEls[k]); d.bg = msg.value;
          allEls[k].style.backgroundColor = msg.value;
        }
      }
      sendState(); sendChangelog();
    }
    if (msg.type === "clear-drafts") {
      // Remove all draft inline styles from elements
      state.drafts.forEach(function (draft, el) {
        if (!draft.original) return;
        // Restore original inline styles
        el.style.color = "";
        el.style.backgroundColor = "";
        el.style.fontFamily = "";
        el.style.fontSize = "";
        el.style.textAlign = "";
        el.style.transform = "";
        el.style.width = "";
        el.style.height = "";
        el.style.maxWidth = "";
        el.style.minWidth = "";
        el.style.overflow = "";
        el.style.overflowWrap = "";
        el.style.wordBreak = "";
        el.style.whiteSpace = "";
        el.style.flex = "";
        el.style.boxSizing = "";
        el.style.alignSelf = "";
        el.style.justifySelf = "";
        el.style.display = "";
        el.style.transition = "";
        // Disconnect text observers
        if (el.__fixitTextObserver) {
          el.__fixitTextObserver.disconnect();
          delete el.__fixitTextObserver;
        }
      });
      state.drafts.clear();
      state.undoStack = [];
      state.redoStack = [];
      // Re-initialize draft for selected element if any
      if (state.selectedEl) {
        getDraft(state.selectedEl);
        updateToolbarState(state.selectedEl);
      }
      sendChangelog();
    }
  });

  // ── Keyboard: Undo/Redo + Delete ──
  document.addEventListener("keydown", function (e) {
    // Delete/Backspace: hide selected element
    if ((e.key === "Delete" || e.key === "Backspace") && state.selectedEl && !state.isEditing) {
      e.preventDefault();
      e.stopPropagation();
      var el = state.selectedEl;
      pushUndo(el);
      var draft = getDraft(el);
      draft.deleted = true;
      el.style.display = "none";
      deselect();
      sendChangelog();
      return;
    }
    // Undo/Redo
    if (!(e.ctrlKey || e.metaKey)) return;
    var isZ = e.key === "z" || e.key === "Z";
    if (!isZ) return;
    if (e.shiftKey) {
      if (state.redoStack.length > 0) { e.preventDefault(); e.stopPropagation(); redo(); }
    } else {
      if (state.undoStack.length > 0) { e.preventDefault(); e.stopPropagation(); undo(); }
    }
  }, true);

  // ── Scroll / resize ──
  function refreshSelection() {
    if (state.selectedEl) {
      var rect = state.selectedEl.getBoundingClientRect();
      updateOverlayUI(rect);
      if (toolbar.style.display === "flex") positionToolbar(rect);
    }
  }
  window.addEventListener("scroll", refreshSelection, true);
  window.addEventListener("resize", refreshSelection);

})();
