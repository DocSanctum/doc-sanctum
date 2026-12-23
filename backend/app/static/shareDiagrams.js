// Appended to the mermaid bundle on share pages: draws every diagram in the
// reader's color scheme and lets the reader enlarge it.
;(async function () {
  var palettes = __PALETTES__;
  var labels = __LABELS__[document.documentElement.lang] || __LABELS__.en;
  var STEP = 1.25;
  // Diagram text is 16px at full size, so it stays at about 11px or larger.
  var MIN_INLINE_SCALE = 0.7;

  function button(text, title, onClick) {
    var el = document.createElement("button");
    el.type = "button";
    el.textContent = text;
    el.title = title;
    el.setAttribute("aria-label", title);
    el.addEventListener("click", onClick);
    return el;
  }

  function enlarge(svg, width, height) {
    var dialog = document.createElement("dialog");
    var view = document.createElement("div");
    var bar = document.createElement("div");
    var percent = document.createElement("span");
    var copy = svg.cloneNode(true);
    var scale = 1;
    dialog.className = "diagram-dialog";
    dialog.setAttribute("aria-label", labels.enlarge);
    view.className = "diagram-view";
    bar.className = "diagram-bar";
    copy.removeAttribute("style");
    view.append(copy);

    function fitScale() {
      return Math.min((view.clientWidth - 32) / width, (view.clientHeight - 32) / height);
    }
    function zoom(next) {
      // Whatever is in the middle of the view stays in the middle.
      var x = (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth;
      var y = (view.scrollTop + view.clientHeight / 2) / view.scrollHeight;
      scale = Math.min(8, Math.max(0.1, next));
      copy.style.width = width * scale + "px";
      copy.style.height = height * scale + "px";
      percent.textContent = Math.round(scale * 100) + "%";
      view.scrollLeft = x * view.scrollWidth - view.clientWidth / 2;
      view.scrollTop = y * view.scrollHeight - view.clientHeight / 2;
    }

    bar.append(
      button("\u2212", labels.zoom_out, function () { zoom(scale / STEP); }),
      percent,
      button("+", labels.zoom_in, function () { zoom(scale * STEP); }),
      button(labels.fit, labels.fit, function () { zoom(fitScale()); }),
      button("\u2715", labels.close, function () { dialog.close(); })
    );
    dialog.append(view, bar);
    dialog.addEventListener("close", function () { dialog.remove(); });

    // Touch screens and trackpads scroll by themselves; a mouse drags.
    view.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      view.setPointerCapture(e.pointerId);
    });
    view.addEventListener("pointermove", function (e) {
      if (!view.hasPointerCapture(e.pointerId) || e.pointerType !== "mouse") return;
      view.scrollLeft -= e.movementX;
      view.scrollTop -= e.movementY;
    });

    document.body.append(dialog);
    dialog.showModal();
    // Opens readable: small diagrams grow to fill the screen, wide ones scroll.
    zoom(Math.min(2, Math.max(1, fitScale())));
    view.scrollLeft = 0;
    view.scrollTop = 0;
  }

  function makeReadable(node) {
    var svg = node.querySelector("svg");
    var box = svg && svg.viewBox.baseVal;
    if (!box || !box.width || !box.height) return;
    var width = box.width;
    var height = box.height;
    svg.style.width = "100%";
    svg.style.maxWidth = width + "px";
    svg.style.minWidth = width * MIN_INLINE_SCALE + "px";
    svg.style.height = "auto";
    function open() { enlarge(svg, width, height); }
    svg.addEventListener("click", open);
    var opener = button(labels.enlarge, labels.enlarge, open);
    opener.className = "diagram-open";
    node.after(opener);
  }

  var dark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  var body = getComputedStyle(document.body);
  var background = body.backgroundColor;
  var base = { startOnLoad: false, securityLevel: "strict" };
  var colors = Object.assign({}, palettes[dark ? "dark" : "light"], {
    fontFamily: body.fontFamily, background: background, edgeLabelBackground: background
  });
  var themed = Object.assign({ theme: "base", fontFamily: body.fontFamily, themeVariables: colors }, base);
  var plain = Object.assign({ theme: dark ? "dark" : "default" }, base);
  // Must come before the first await, or mermaid draws by itself on page load.
  mermaid.initialize(themed);
  // Labels are measured while drawing, so the page font has to be ready.
  var timeout = new Promise(function (resolve) { setTimeout(resolve, 3000); });
  await Promise.race([document.fonts.load("16px 'Pretendard Variable'").catch(function () {}), timeout]);
  for (var node of document.querySelectorAll("pre.mermaid")) {
    // A diagram that names its own theme keeps it instead of the page colors.
    var own = await mermaid.parse(node.textContent, { suppressErrors: true });
    mermaid.initialize(own && own.config.theme ? plain : themed);
    await mermaid.run({ nodes: [node], suppressErrors: true });
    if (own) makeReadable(node);
  }
})();
