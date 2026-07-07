/* ==========================================================
   QR by Surag — generation, styling, logo embedding, export
   Uses the "qrcode-generator" library (global `qrcode`) to get
   the raw module matrix, then draws it ourselves so we control
   dot shape, eye shape, color and the logo overlay.
   ========================================================== */

(function () {
  "use strict";

  // ---------- state ----------
  const state = {
    text: "",
    fg1: "#111827",
    fg2: "#2563EB",
    useGradient: true,
    bg: "#F8FAFC",
    dotStyle: "rounded",   // square | rounded | dots
    eyeStyle: "rounded",   // square | rounded
    errorLevel: "M",       // L | M | Q | H
    errorLevelManual: false,
    logoImg: null,
    logoDataUrl: null,
    logoSizeRatio: 0.22,
    exportSize: 1024,
    qr: null,              // last generated qr object
  };

  const QUIET_ZONE = 4; // modules of padding, per QR spec recommendation

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);

  const els = {
    textInput: $("text-input"),
    charCount: $("char-count"),
    contrastWarning: $("contrast-warning"),

    fgColor: $("fg-color"), fgColorText: $("fg-color-text"),
    gradientToggle: $("gradient-toggle"),
    fgColor2: $("fg-color-2"), fgColor2Text: $("fg-color-2-text"),
    bgColor: $("bg-color"), bgColorText: $("bg-color-text"),

    presetRow: $("preset-row"),
    dotGroup: $("dot-style-group"),
    eyeGroup: $("eye-style-group"),
    errorGroup: $("error-level-group"),
    errorHint: $("error-hint"),

    logoInput: $("logo-input"),
    logoFilename: $("logo-filename"),
    logoClear: $("logo-clear"),
    logoSizeRow: $("logo-size-row"),
    logoSize: $("logo-size"),
    logoSizeValue: $("logo-size-value"),

    sizeSelect: $("size-select"),

    downloadPng: $("download-png"),
    downloadSvg: $("download-svg"),
    copyLink: $("copy-link"),
    printQr: $("print-qr"),

    historyRow: $("history-row"),
    historyEmpty: $("history-empty"),

    canvas: $("qr-canvas"),
    scanLine: $("scan-line"),
    caption: $("preview-caption"),
    status: $("status-line"),
  };

  const ctx = els.canvas.getContext("2d");

  const PRESETS = [
    { name: "Surag Blue",   fg1: "#111827", fg2: "#2563EB", bg: "#F8FAFC", gradient: true  },
    { name: "Tech Purple",  fg1: "#312E81", fg2: "#A855F7", bg: "#FAF5FF", gradient: true  },
    { name: "Clean Black",  fg1: "#000000", fg2: "#000000", bg: "#FFFFFF", gradient: false },
    { name: "Emerald",      fg1: "#064E3B", fg2: "#10B981", bg: "#ECFDF5", gradient: true  },
    { name: "Sunset",       fg1: "#7C2D12", fg2: "#F97316", bg: "#FFF7ED", gradient: true  },
    { name: "Midnight",     fg1: "#0F172A", fg2: "#38BDF8", bg: "#F8FAFC", gradient: true  },
  ];

  // ---------- init ----------
  function init() {
    buildPresets();
    bindEvents();
    loadHistory();
    generate();
  }

  function buildPresets() {
    PRESETS.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch";
      btn.title = p.name;
      btn.style.background = p.gradient
        ? `linear-gradient(135deg, ${p.fg1}, ${p.fg2})`
        : p.fg1;
      btn.addEventListener("click", () => applyPreset(p));
      els.presetRow.appendChild(btn);
    });
  }

  function applyPreset(p) {
    state.fg1 = p.fg1; state.fg2 = p.fg2; state.useGradient = p.gradient; state.bg = p.bg;
    els.fgColor.value = p.fg1; els.fgColorText.value = p.fg1;
    els.fgColor2.value = p.fg2; els.fgColor2Text.value = p.fg2;
    els.bgColor.value = p.bg; els.bgColorText.value = p.bg;
    els.gradientToggle.checked = p.gradient;
    els.fgColor2.disabled = !p.gradient;
    els.fgColor2Text.disabled = !p.gradient;
    generate();
  }

  function bindEvents() {
    let debounceTimer;
    els.textInput.addEventListener("input", () => {
      state.text = els.textInput.value;
      els.charCount.textContent = `${state.text.length} characters`;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(generate, 250);
    });

    // color pickers <-> text fields, kept in sync
    syncColor(els.fgColor, els.fgColorText, (v) => (state.fg1 = v));
    syncColor(els.fgColor2, els.fgColor2Text, (v) => (state.fg2 = v));
    syncColor(els.bgColor, els.bgColorText, (v) => (state.bg = v));

    els.gradientToggle.addEventListener("change", () => {
      state.useGradient = els.gradientToggle.checked;
      els.fgColor2.disabled = !state.useGradient;
      els.fgColor2Text.disabled = !state.useGradient;
      generate();
    });

    bindOptionGroup(els.dotGroup, (v) => (state.dotStyle = v));
    bindOptionGroup(els.eyeGroup, (v) => (state.eyeStyle = v));
    bindOptionGroup(els.errorGroup, (v) => {
      state.errorLevel = v;
      state.errorLevelManual = true;
      updateErrorHint();
      generate();
    });

    els.logoInput.addEventListener("change", handleLogoUpload);
    els.logoClear.addEventListener("click", clearLogo);
    els.logoSize.addEventListener("input", () => {
      state.logoSizeRatio = Number(els.logoSize.value) / 100;
      els.logoSizeValue.textContent = `${els.logoSize.value}%`;
      generate();
    });

    els.sizeSelect.addEventListener("change", () => {
      state.exportSize = Number(els.sizeSelect.value);
    });

    els.downloadPng.addEventListener("click", downloadPNG);
    els.downloadSvg.addEventListener("click", downloadSVG);
    els.copyLink.addEventListener("click", copyShareableLink);
    els.printQr.addEventListener("click", printQR);

    // load from URL hash, e.g. shared link
    const hash = location.hash.replace("#", "");
    if (hash) {
      try {
        els.textInput.value = decodeURIComponent(hash);
        state.text = els.textInput.value;
        els.charCount.textContent = `${state.text.length} characters`;
      } catch (e) { /* ignore malformed hash */ }
    }
  }

  function syncColor(colorInput, textInput, setter) {
    colorInput.addEventListener("input", () => {
      textInput.value = colorInput.value;
      setter(colorInput.value);
      generate();
    });
    textInput.addEventListener("change", () => {
      let v = textInput.value.trim();
      if (!/^#/.test(v)) v = "#" + v;
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) {
        colorInput.value = v;
        setter(v);
        generate();
      } else {
        textInput.value = colorInput.value; // revert bad input
      }
    });
  }

  function bindOptionGroup(group, onSelect) {
    group.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        group.querySelectorAll(".option-btn").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        onSelect(btn.dataset.value);
      });
    });
  }

  function updateErrorHint() {
    const names = { L: "Low", M: "Medium", Q: "Quartile", H: "High" };
    els.errorHint.textContent = `(${names[state.errorLevel]})`;
  }

  // ---------- logo handling ----------
  function handleLogoUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        state.logoImg = img;
        state.logoDataUrl = ev.target.result;
        els.logoFilename.textContent = file.name;
        els.logoClear.hidden = false;
        els.logoSizeRow.hidden = false;
        if (!state.errorLevelManual) {
          state.errorLevel = "H"; // logos need the strongest error correction
          setActiveOption(els.errorGroup, "H");
          updateErrorHint();
        }
        generate();
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function clearLogo() {
    state.logoImg = null;
    state.logoDataUrl = null;
    els.logoInput.value = "";
    els.logoFilename.textContent = "No file selected";
    els.logoClear.hidden = true;
    els.logoSizeRow.hidden = true;
    generate();
  }

  function setActiveOption(group, value) {
    group.querySelectorAll(".option-btn").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.value === value);
    });
  }

  // ---------- contrast check ----------
  function luminance(hex) {
    const c = hexToRgb(hex);
    if (!c) return 0;
    return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
  }
  function hexToRgb(hex) {
    const m = hex.replace("#", "");
    const full = m.length === 3 ? m.split("").map((x) => x + x).join("") : m;
    const int = parseInt(full, 16);
    if (isNaN(int)) return null;
    return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 };
  }
  function checkContrast() {
    const diff = Math.abs(luminance(state.fg1) - luminance(state.bg));
    const low = diff < 0.35;
    els.contrastWarning.hidden = !low;
    return !low;
  }

  // ---------- QR generation ----------
  function generate() {
    checkContrast();

    if (!state.text || state.text.trim() === "") {
      ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, els.canvas.width, els.canvas.height);
      els.caption.textContent = "Type a destination to generate a code.";
      els.status.textContent = "";
      return;
    }

    let qr;
    try {
      qr = window.qrcode(0, state.errorLevel);
      qr.addData(state.text);
      qr.make();
    } catch (err) {
      // text too long for chosen error level — fall back to lower correction
      try {
        qr = window.qrcode(0, "L");
        qr.addData(state.text);
        qr.make();
        els.status.textContent = "Content is long — error correction reduced to L automatically.";
      } catch (err2) {
        els.caption.textContent = "This content is too long to encode as a QR code.";
        return;
      }
    }

    state.qr = qr;
    drawToCanvas(ctx, qr, els.canvas.width);

    const count = qr.getModuleCount();
    els.caption.textContent = `${count} × ${count} modules · Level ${state.errorLevel}${state.logoImg ? " · logo embedded" : ""}`;
    if (!els.status.textContent.includes("reduced")) els.status.textContent = "";

    triggerScanAnimation();
    pushHistory();
  }

  function triggerScanAnimation() {
    els.scanLine.classList.remove("is-active");
    void els.scanLine.offsetWidth; // restart animation
    els.scanLine.classList.add("is-active");
  }

  // Core drawing routine, shared by preview canvas and hi-res export.
  function drawToCanvas(targetCtx, qr, canvasSize) {
    const moduleCount = qr.getModuleCount();
    const totalModules = moduleCount + QUIET_ZONE * 2;
    const cell = canvasSize / totalModules;
    const offset = QUIET_ZONE * cell;

    targetCtx.clearRect(0, 0, canvasSize, canvasSize);

    // background
    targetCtx.fillStyle = state.bg;
    targetCtx.fillRect(0, 0, canvasSize, canvasSize);

    // foreground fill style (solid or gradient)
    let fillStyle = state.fg1;
    if (state.useGradient) {
      const g = targetCtx.createLinearGradient(0, 0, canvasSize, canvasSize);
      g.addColorStop(0, state.fg1);
      g.addColorStop(1, state.fg2);
      fillStyle = g;
    }
    targetCtx.fillStyle = fillStyle;

    const isFinderZone = (r, c) => {
      const n = moduleCount;
      return (
        (r < 7 && c < 7) ||
        (r < 7 && c >= n - 7) ||
        (r >= n - 7 && c < 7)
      );
    };

    // data modules
    for (let r = 0; r < moduleCount; r++) {
      for (let c = 0; c < moduleCount; c++) {
        if (!qr.isDark(r, c)) continue;
        if (isFinderZone(r, c)) continue;
        const x = offset + c * cell;
        const y = offset + r * cell;
        drawModule(targetCtx, x, y, cell, state.dotStyle);
      }
    }

    // finder patterns (eyes), drawn distinctly for a cleaner look
    const finderPositions = [
      { r: 0, c: 0 },
      { r: 0, c: moduleCount - 7 },
      { r: moduleCount - 7, c: 0 },
    ];
    finderPositions.forEach(({ r, c }) => {
      drawEye(targetCtx, offset + c * cell, offset + r * cell, cell, fillStyle);
    });

    // logo
    if (state.logoImg) {
      drawLogo(targetCtx, canvasSize);
    }
  }

  function drawModule(c2d, x, y, cell, style) {
    if (style === "square") {
      c2d.fillRect(x, y, cell, cell);
    } else if (style === "dots") {
      const r = cell * 0.42;
      c2d.beginPath();
      c2d.arc(x + cell / 2, y + cell / 2, r, 0, Math.PI * 2);
      c2d.fill();
    } else {
      // rounded
      roundRectPath(c2d, x + cell * 0.08, y + cell * 0.08, cell * 0.84, cell * 0.84, cell * 0.28);
      c2d.fill();
    }
  }

  function drawEye(c2d, x, y, cell, fillStyle) {
    const size = cell * 7;
    const rounded = state.eyeStyle === "rounded";

    c2d.fillStyle = fillStyle;
    // outer ring (7x7 with 5x5 hole)
    if (rounded) {
      roundRectPath(c2d, x, y, size, size, cell * 1.6);
    } else {
      c2d.beginPath();
      c2d.rect(x, y, size, size);
    }
    c2d.fill();

    // punch out the inner 5x5 with background color
    c2d.fillStyle = state.bg;
    if (rounded) {
      roundRectPath(c2d, x + cell, y + cell, cell * 5, cell * 5, cell * 1.1);
    } else {
      c2d.beginPath();
      c2d.rect(x + cell, y + cell, cell * 5, cell * 5);
    }
    c2d.fill();

    // inner 3x3 solid pupil
    c2d.fillStyle = fillStyle;
    if (rounded) {
      roundRectPath(c2d, x + cell * 2, y + cell * 2, cell * 3, cell * 3, cell * 0.7);
    } else {
      c2d.beginPath();
      c2d.rect(x + cell * 2, y + cell * 2, cell * 3, cell * 3);
    }
    c2d.fill();
  }

  function roundRectPath(c2d, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    c2d.beginPath();
    c2d.moveTo(x + radius, y);
    c2d.arcTo(x + w, y, x + w, y + h, radius);
    c2d.arcTo(x + w, y + h, x, y + h, radius);
    c2d.arcTo(x, y + h, x, y, radius);
    c2d.arcTo(x, y, x + w, y, radius);
    c2d.closePath();
  }

  function drawLogo(c2d, canvasSize) {
    const boxSize = canvasSize * state.logoSizeRatio;
    const pad = boxSize * 0.14;
    const outerSize = boxSize + pad * 2;
    const cx = (canvasSize - outerSize) / 2;
    const cy = (canvasSize - outerSize) / 2;

    // paper-colored plate behind the logo so data modules underneath
    // don't interfere with scanning
    c2d.fillStyle = state.bg;
    roundRectPath(c2d, cx, cy, outerSize, outerSize, outerSize * 0.22);
    c2d.fill();

    c2d.save();
    roundRectPath(c2d, cx + pad, cy + pad, boxSize, boxSize, boxSize * 0.2);
    c2d.clip();
    c2d.drawImage(state.logoImg, cx + pad, cy + pad, boxSize, boxSize);
    c2d.restore();
  }

  // ---------- export: PNG ----------
  function downloadPNG() {
    if (!state.qr) return;
    const size = state.exportSize;
    const off = document.createElement("canvas");
    off.width = size;
    off.height = size;
    const offCtx = off.getContext("2d");
    drawToCanvas(offCtx, state.qr, size);

    off.toBlob((blob) => {
      triggerDownload(blob, `qr-by-surag-${Date.now()}.png`);
    }, "image/png");
  }

  // ---------- export: SVG ----------
  function downloadSVG() {
    if (!state.qr) return;
    const svg = buildSVG(state.qr, state.exportSize);
    const blob = new Blob([svg], { type: "image/svg+xml" });
    triggerDownload(blob, `qr-by-surag-${Date.now()}.svg`);
  }

  function buildSVG(qr, size) {
    const moduleCount = qr.getModuleCount();
    const totalModules = moduleCount + QUIET_ZONE * 2;
    const cell = size / totalModules;
    const offset = QUIET_ZONE * cell;
    const gradId = "fgGrad";

    let defs = "";
    let fillRef = state.fg1;
    if (state.useGradient) {
      defs = `<defs><linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${size}" y2="${size}">
        <stop offset="0" stop-color="${state.fg1}"/>
        <stop offset="1" stop-color="${state.fg2}"/>
      </linearGradient></defs>`;
      fillRef = `url(#${gradId})`;
    }

    const isFinderZone = (r, c) => {
      const n = moduleCount;
      return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
    };

    let modules = "";
    for (let r = 0; r < moduleCount; r++) {
      for (let c = 0; c < moduleCount; c++) {
        if (!qr.isDark(r, c) || isFinderZone(r, c)) continue;
        const x = offset + c * cell;
        const y = offset + r * cell;
        modules += svgModule(x, y, cell, state.dotStyle);
      }
    }

    const finderPositions = [
      { r: 0, c: 0 },
      { r: 0, c: moduleCount - 7 },
      { r: moduleCount - 7, c: 0 },
    ];
    let eyes = "";
    finderPositions.forEach(({ r, c }) => {
      eyes += svgEye(offset + c * cell, offset + r * cell, cell, fillRef);
    });

    let logo = "";
    if (state.logoDataUrl) {
      const boxSize = size * state.logoSizeRatio;
      const pad = boxSize * 0.14;
      const outerSize = boxSize + pad * 2;
      const cx = (size - outerSize) / 2;
      const cy = (size - outerSize) / 2;
      logo = `
        <rect x="${cx}" y="${cy}" width="${outerSize}" height="${outerSize}" rx="${outerSize * 0.22}" fill="${state.bg}"/>
        <clipPath id="logoClip"><rect x="${cx + pad}" y="${cy + pad}" width="${boxSize}" height="${boxSize}" rx="${boxSize * 0.2}"/></clipPath>
        <image href="${state.logoDataUrl}" x="${cx + pad}" y="${cy + pad}" width="${boxSize}" height="${boxSize}" clip-path="url(#logoClip)" preserveAspectRatio="xMidYMid slice"/>
      `;
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      ${defs}
      <rect width="${size}" height="${size}" fill="${state.bg}"/>
      <g fill="${fillRef}">${modules}</g>
      ${eyes}
      ${logo}
    </svg>`;
  }

  function svgModule(x, y, cell, style) {
    if (style === "square") {
      return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}"/>`;
    } else if (style === "dots") {
      const r = cell * 0.42;
      return `<circle cx="${x + cell / 2}" cy="${y + cell / 2}" r="${r}"/>`;
    }
    const rx = cell * 0.28;
    return `<rect x="${x + cell * 0.08}" y="${y + cell * 0.08}" width="${cell * 0.84}" height="${cell * 0.84}" rx="${rx}"/>`;
  }

  function svgEye(x, y, cell, fillRef) {
    const size = cell * 7;
    const rounded = state.eyeStyle === "rounded";
    const outerR = rounded ? cell * 1.6 : 0;
    const innerR = rounded ? cell * 1.1 : 0;
    const pupilR = rounded ? cell * 0.7 : 0;
    return `
      <rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${outerR}" fill="${fillRef}"/>
      <rect x="${x + cell}" y="${y + cell}" width="${cell * 5}" height="${cell * 5}" rx="${innerR}" fill="${state.bg}"/>
      <rect x="${x + cell * 2}" y="${y + cell * 2}" width="${cell * 3}" height="${cell * 3}" rx="${pupilR}" fill="${fillRef}"/>
    `;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }


  // ---------- print QR ----------
  function printQR() {
    if (!state.qr) return;
    const size = 1024;
    const off = document.createElement("canvas");
    off.width = size;
    off.height = size;
    const offCtx = off.getContext("2d");
    drawToCanvas(offCtx, state.qr, size);
    const dataUrl = off.toDataURL("image/png");
    const w = window.open("", "_blank");
    if (!w) {
      els.status.textContent = "Pop-up blocked — allow pop-ups to print the QR code.";
      return;
    }
    w.document.write(`<!doctype html><html><head><title>Print QR by Surag</title>
      <style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Arial,sans-serif;background:#f8fafc;color:#111827}.sheet{text-align:center}.sheet img{width:75vmin;max-width:720px;border:1px solid #e5e7eb;border-radius:18px;background:white;padding:20px}.sheet p{font-size:14px;margin:16px 0 0}@media print{body{background:white}.sheet img{width:85mm;border:none;padding:0}.sheet p{display:none}}</style>
      </head><body><div class="sheet"><img src="${dataUrl}" alt="QR Code"><p>QR by Surag</p></div><script>window.onload=()=>{window.print();}</script></body></html>`);
    w.document.close();
  }

  // ---------- shareable link ----------
  function copyShareableLink() {
    if (!state.text) return;
    const url = `${location.origin}${location.pathname}#${encodeURIComponent(state.text)}`;
    navigator.clipboard.writeText(url).then(
      () => { els.status.textContent = "Link copied — it will pre-fill this destination."; },
      () => { els.status.textContent = "Could not copy automatically — copy from the address bar instead."; }
    );
  }

  // ---------- history (localStorage) ----------
  function pushHistory() {
    if (!state.text) return;
    let history = [];
    try { history = JSON.parse(localStorage.getItem("qr_by_surag_history") || "[]"); } catch (e) { history = []; }

    // avoid consecutive duplicates of the same text
    if (history.length && history[0].text === state.text) return;

    const thumb = els.canvas.toDataURL("image/png");
    history.unshift({ text: state.text, thumb, ts: Date.now() });
    history = history.slice(0, 8);
    localStorage.setItem("qr_by_surag_history", JSON.stringify(history));
    renderHistory(history);
  }

  function loadHistory() {
    let history = [];
    try { history = JSON.parse(localStorage.getItem("qr_by_surag_history") || "[]"); } catch (e) { history = []; }
    renderHistory(history);
  }

  function renderHistory(history) {
    els.historyRow.querySelectorAll(".history-thumb").forEach((n) => n.remove());
    els.historyEmpty.hidden = history.length > 0;
    history.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "history-thumb";
      btn.title = item.text;
      const img = document.createElement("img");
      img.src = item.thumb;
      img.alt = "";
      btn.appendChild(img);
      btn.addEventListener("click", () => {
        els.textInput.value = item.text;
        state.text = item.text;
        els.charCount.textContent = `${state.text.length} characters`;
        generate();
      });
      els.historyRow.appendChild(btn);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
