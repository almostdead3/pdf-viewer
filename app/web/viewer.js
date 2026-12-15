const $ = (id) => document.getElementById(id);
const container = $("container");
const toolbar = $("toolbar");
const message = $("message");

const MAX_SCALE = 10;
let viewer = null;
let eventBus = null;
let fitScale = 1;
let touched = false;          // the page pill appears only once the user scrolls
const SIDE_MARGIN = 16;

// Fit the page to the screen width, leaving a black margin on both sides.
function fitWidth() {
  const page = viewer.getPageView(viewer.currentPageNumber - 1);
  const width = page.viewport.width / page.scale;   // width at scale 1
  fitScale = (container.clientWidth - 2 * SIDE_MARGIN) / width;
  viewer.currentScale = fitScale;
}
for (const type of ["touchstart", "pointerdown", "wheel"]) {
  addEventListener(type, () => { touched = true; }, { capture: true, passive: true });
}

const action = (name) => { location.href = "/action/" + name; };

function showMessage(text) {
  message.textContent = text;
  message.hidden = !text;
}

/* ---------- password dialog ---------- */
let dialogDone = null;
function dialog(text, { password = false, cancel = false } = {}) {
  $("dialogText").textContent = text;
  $("password").hidden = !password;
  $("password").value = "";
  $("cancel").hidden = !cancel;
  $("dialog").hidden = false;
  if (password) $("password").focus();
  return new Promise((resolve) => { dialogDone = resolve; });
}
function closeDialog(ok) {
  $("dialog").hidden = true;
  const done = dialogDone;
  dialogDone = null;
  done?.(ok ? $("password").value : null);
}
$("dialogBox").addEventListener("submit", (e) => { e.preventDefault(); closeDialog(true); });
$("cancel").addEventListener("click", () => closeDialog(false));

/* ---------- toolbar and menu ---------- */
$("back").addEventListener("click", () => action("close"));
$("more").addEventListener("click", () => { $("menu").hidden = false; });
document.addEventListener("pointerdown", (e) => {
  if (!$("menu").hidden && !$("menu").contains(e.target)) $("menu").hidden = true;
}, true);
for (const id of ["send", "open"]) {
  $(id).addEventListener("click", () => { $("menu").hidden = true; action(id); });
}
$("print").addEventListener("click", () => { $("menu").hidden = true; print(); });

/* ---------- print ---------- */
let pdfDoc = null;
let encrypted = false;
let preparing = false;

// Android prints a normal PDF from the original file (best quality). It cannot
// open a locked one, so for those the unlocked pages are drawn here and printed.
async function print() {
  if (!pdfDoc || preparing) return;
  if (!encrypted) { action("print"); return; }
  preparing = true;
  const area = $("printarea");
  try {
    for (const img of area.querySelectorAll("img")) URL.revokeObjectURL(img.src);
    area.replaceChildren();
    const dpi = pdfDoc.numPages > 20 ? 150 : 220;
    for (let n = 1; n <= pdfDoc.numPages; n++) {
      showMessage(`Preparing to print… ${n}/${pdfDoc.numPages}`);
      const page = await pdfDoc.getPage(n);
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport, intent: "print" }).promise;
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.95));
      canvas.width = canvas.height = 0;        // free the memory now
      const img = new Image();
      img.src = URL.createObjectURL(blob);
      await img.decode();
      const sheet = document.createElement("div");
      sheet.append(img);
      area.append(sheet);
    }
    showMessage("");
    action("printpages");
  } catch (error) {
    console.error(error);
    showMessage("Could not prepare this file for printing.");
    setTimeout(() => showMessage(""), 3000);
  } finally {
    preparing = false;
  }
}

/* ---------- search ---------- */
function find(again = false, previous = false) {
  if (!eventBus) return;
  eventBus.dispatch("find", {
    source: window, type: again ? "again" : "", query: $("query").value,
    highlightAll: true, caseSensitive: false, entireWord: false,
    matchDiacritics: false, findPrevious: previous,
  });
}
function openSearch() {
  if (!viewer?.pdfDocument) return;
  $("mainbar").hidden = true;
  $("findbar").hidden = false;
  document.body.classList.add("finding");   // keeps matches out from under the bar
  toolbar.classList.remove("hide");
  $("query").focus();
}
function closeSearch() {
  $("findbar").hidden = true;
  document.body.classList.remove("finding");
  $("mainbar").hidden = false;
  $("query").value = "";
  $("count").textContent = "";
  $("query").blur();
  eventBus?.dispatch("findbarclose", { source: window });
}
$("search").addEventListener("click", openSearch);
$("findClose").addEventListener("click", closeSearch);
$("query").addEventListener("input", () => find());
$("query").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); find(true); $("query").blur(); }
});
$("next").addEventListener("click", () => find(true));
$("prev").addEventListener("click", () => find(true, true));

window.handleBack = () => {
  if (!$("dialog").hidden) { closeDialog(false); return true; }
  if (!$("menu").hidden) { $("menu").hidden = true; return true; }
  if (!$("findbar").hidden) { closeSearch(); return true; }
  return false;
};

/* ---------- page pill, fast scroll, auto-hiding toolbar ---------- */
let lastTop = 0;
let fadeTimer = 0;
let dragging = false;
const track = () => {
  const top = 64;
  return { top, length: Math.max(1, innerHeight - top - 72) };
};
function updateScroller() {
  if (!viewer?.pdfDocument) return;
  const range = container.scrollHeight - container.clientHeight;
  $("pill").textContent = `${viewer.currentPageNumber}/${viewer.pagesCount}`;
  const { top, length } = track();
  const ratio = range > 0 ? container.scrollTop / range : 0;
  $("scroller").style.top = `${top + length * ratio}px`;
}
function flashScroller() {
  $("scroller").hidden = false;
  $("scroller").classList.remove("faded");
  clearTimeout(fadeTimer);
  if (!dragging) fadeTimer = setTimeout(() => $("scroller").classList.add("faded"), 1500);
}
container.addEventListener("scroll", () => {
  const top = container.scrollTop;
  if ($("findbar").hidden && Math.abs(top - lastTop) > 6) {
    if (!zooming) toolbar.classList.toggle("hide", top > lastTop && top > 56);
  }
  lastTop = top;
  updateScroller();
  if (touched) flashScroller();
}, { passive: true });
// A short tap shows or hides the bar. A long press is left alone for selecting text.
let pressedAt = 0;
container.addEventListener("pointerdown", () => { pressedAt = Date.now(); }, { passive: true });
// Glide to the new zoom with a GPU transform on a ready layer, then let PDF.js redraw
// sharply. PDF.js rounds scales to 0.01, so the ratio is rounded the same way to avoid a jump.
function animateZoom(ratio, x, y) {
  animating = zooming = true;
  const v = $("viewer");
  const box = v.getBoundingClientRect();
  v.style.transformOrigin = `${x - box.left}px ${y - box.top}px`;
  v.style.willChange = "transform";
  v.style.transition = "none";
  v.style.transform = "scale(1)";
  v.getBoundingClientRect();
  v.style.transition = "transform 280ms cubic-bezier(.25,.8,.25,1)";
  v.style.transform = `scale(${ratio})`;
  setTimeout(() => {
    v.style.transition = "none";
    viewer.updateScale({ scaleFactor: ratio, origin: [x, y], drawingDelay: 0 });
    v.style.transform = "";
    v.style.willChange = "";
    updateScroller();
    animating = false;
    setTimeout(() => { zooming = false; }, 250);
  }, 290);
}

let lastTap = null;
let animating = false;
let zooming = false;   // zoom moves the scroll position; that must not hide the toolbar
let barTimer = 0;
container.addEventListener("click", (e) => {
  if (Date.now() - pressedAt >= 300) return;
  const now = Date.now();
  if (lastTap && now - lastTap.at < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
    // Double tap: zoom in to 2.5x, or back to fit-width if already zoomed.
    lastTap = null;
    clearTimeout(barTimer);
    if (!viewer?.pdfDocument) return;
    const now = viewer.currentScale;
    const target = now > fitScale * 1.05 ? fitScale : Math.min(MAX_SCALE, fitScale * 2.5);
    getSelection().removeAllRanges();
    if (animating) return;
    animateZoom(Math.round(target * 100) / 100 / now, e.clientX, e.clientY);
    return;
  }
  lastTap = { at: now, x: e.clientX, y: e.clientY };
  // Wait briefly so a double tap does not also flash the toolbar.
  clearTimeout(barTimer);
  barTimer = setTimeout(() => {
    if ($("findbar").hidden && getSelection().isCollapsed) toolbar.classList.toggle("hide");
  }, 300);
});
$("handle").addEventListener("pointerdown", (e) => {
  dragging = true;
  $("handle").setPointerCapture(e.pointerId);
  flashScroller();
});
$("handle").addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const { top, length } = track();
  const ratio = Math.min(1, Math.max(0, (e.clientY - top - 24) / length));
  container.scrollTop = ratio * (container.scrollHeight - container.clientHeight);
});
for (const type of ["pointerup", "pointercancel"]) {
  $("handle").addEventListener(type, () => { dragging = false; flashScroller(); });
}

/* ---------- pinch to zoom ---------- */
let pinch = null;
const spread = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
container.addEventListener("touchstart", (e) => {
  if (e.touches.length !== 2 || !viewer?.pdfDocument) return;
  const t = e.touches;
  const x = (t[0].clientX + t[1].clientX) / 2;
  const y = (t[0].clientY + t[1].clientY) / 2;
  const box = $("viewer").getBoundingClientRect();
  pinch = { start: spread(t) || 1, ratio: 1, x, y };
  $("viewer").style.transformOrigin = `${x - box.left}px ${y - box.top}px`;
}, { passive: true });
container.addEventListener("touchmove", (e) => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const scale = viewer.currentScale;
  const min = fitScale * 0.75;
  pinch.ratio = Math.min(MAX_SCALE / scale, Math.max(min / scale, spread(e.touches) / pinch.start));
  $("viewer").style.transform = `scale(${pinch.ratio})`;
}, { passive: false });
for (const type of ["touchend", "touchcancel"]) {
  container.addEventListener(type, (e) => {
    if (!pinch || e.touches.length >= 2) return;
    const { ratio, x, y } = pinch;
    pinch = null;
    $("viewer").style.transform = "";
    if (Math.abs(ratio - 1) > 0.01) {
      zooming = true;
      viewer.updateScale({ scaleFactor: ratio, origin: [x, y], drawingDelay: 200 });
      setTimeout(() => { zooming = false; }, 300);
      updateScroller();
    }
  });
}

/* ---------- load ---------- */
async function start() {
  const name = await (await fetch("/name")).text();
  $("title").textContent = name;

  const pdfjs = await import("./pdf.min.mjs");   // sets globalThis.pdfjsLib
  const ui = await import("./pdf_viewer.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/app/pdf.worker.min.mjs";

  eventBus = new ui.EventBus();
  // PDF links to the outside world are switched off; links inside the file work.
  const linkService = new ui.PDFLinkService({ eventBus });
  linkService.externalLinkEnabled = false;
  const findController = new ui.PDFFindController({ eventBus, linkService });
  viewer = new ui.PDFViewer({
    container, viewer: $("viewer"), eventBus, linkService, findController,
    annotationMode: pdfjs.AnnotationMode.ENABLE,
    annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
    enableAutoLinking: false,
    removePageBorders: true,
    imageResourcesPath: "/app/images/",
    maxCanvasPixels: 16777216,
  });
  linkService.setViewer(viewer);

  eventBus.on("pagesinit", () => {
    fitWidth();
    container.scrollTop = 0;   // PDF.js scrolls page 1 up under the toolbar
    showMessage("");
    updateScroller();
  });
  eventBus.on("pagechanging", updateScroller);
  const count = ({ matchesCount }) => {
    if (!$("query").value) $("count").textContent = "";
    else $("count").textContent = `${matchesCount.current}/${matchesCount.total}`;
  };
  eventBus.on("updatefindmatchescount", count);
  eventBus.on("updatefindcontrolstate", count);
  addEventListener("resize", () => {
    if (!viewer.pdfDocument || $("viewer").clientWidth === 0) return;
    const zoomed = viewer.currentScale > fitScale * 1.01;
    const atStart = !touched || container.scrollTop === 0;
    if (!zoomed) fitWidth();
    if (atStart) container.scrollTop = 0;
    viewer.update();
    updateScroller();
  });

  const task = pdfjs.getDocument({
    url: "/document",
    disableRange: true,
    disableStream: true,
    cMapUrl: "/app/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/app/standard_fonts/",
    wasmUrl: "/app/wasm/",
    iccUrl: "/app/iccs/",
    useWorkerFetch: false,
    enableXfa: false,
    // Fonts the PDF does not carry come from PDF.js's own set (Times, Arial,
    // Courier look-alikes), not from whatever the phone happens to have.
    useSystemFonts: false,
  });
  task.onPassword = async (update, reason) => {
    const wrong = reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD;
    const value = await dialog(wrong ? "Wrong password. Try again." : "This PDF is password protected.",
      { password: true, cancel: true });
    if (value === null) action("close");
    else update(value);
  };
  const doc = await task.promise;
  encrypted = Boolean((await doc.getMetadata()).info.EncryptFilterName);
  pdfDoc = doc;
  viewer.setDocument(doc);
  linkService.setDocument(doc);
}

start().catch((error) => {
  console.error(error);
  const broken = error?.name === "InvalidPDFException";
  showMessage(broken ? "This file is damaged or is not a PDF."
    : "Could not open this PDF. If this happens with every file, update Android System WebView.");
});

