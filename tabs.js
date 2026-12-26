// नीचे का टैब बार (अगर 2 या ज़्यादा पैनल हों) और साइड से सरकने वाला मेन्यू बनाता है
(function () {
  var all = Array.prototype.slice.call(document.querySelectorAll(".tab-panel"));
  if (all.length === 0) return;

  var more = null;
  var panels = [];
  all.forEach(function (p) {
    if (p.dataset.tab === "more") more = p;
    else panels.push(p);
  });

  // नीचे की पट्टी में सिर्फ वही पैनल, जिनमें "← वापस" वाला बटन (data-back) नहीं है
  var barPanels = panels.filter(function (p) { return !p.dataset.back; });
  var useBar = barPanels.length > 1;
  document.body.classList.add(useBar ? "has-tabs" : "no-tabbar");

  /* ---------- नीचे का टैब बार ---------- */
  var bar = null;
  if (useBar) {
    bar = document.createElement("div");
    bar.className = "tabbar";
    document.body.appendChild(bar);
  }

  function show(id) {
    panels.forEach(function (p) {
      p.classList.toggle("on", p.dataset.tab === id);
    });
    if (bar) {
      Array.prototype.forEach.call(bar.children, function (b) {
        b.classList.toggle("on", b.dataset.tab === id);
      });
    }
    window.scrollTo(0, 0);
    if (location.hash !== "#" + id) history.replaceState(null, "", "#" + id);
  }

  if (bar) {
    barPanels.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.dataset.tab = p.dataset.tab;

      var ico = document.createElement("span");
      ico.className = "ico";
      ico.textContent = p.dataset.icon;
      b.appendChild(ico);
      b.appendChild(document.createTextNode(p.dataset.title));

      b.addEventListener("click", function () { show(p.dataset.tab); });
      bar.appendChild(b);
    });
  }

  function fromHash() {
    var id = location.hash.replace("#", "");
    var ok = panels.some(function (p) { return p.dataset.tab === id; });
    show(ok ? id : (barPanels[0] || panels[0]).dataset.tab);
  }

  /* ---------- साइड मेन्यू (☰) ---------- */
  if (more) {
    var backdrop = document.createElement("div");
    backdrop.className = "drawer-backdrop";

    var drawer = document.createElement("aside");
    drawer.className = "drawer";

    var head = document.createElement("div");
    head.className = "drawer-head";

    var title = document.createElement("div");
    title.className = "brand";
    title.textContent = "मेन्यू";
    head.appendChild(title);

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "menu-btn";
    closeBtn.textContent = "✕";
    closeBtn.setAttribute("aria-label", "बंद करें");
    head.appendChild(closeBtn);

    // "और" वाला हिस्सा टैब से निकालकर साइड मेन्यू में रख दो
    more.classList.remove("tab-panel");
    more.removeAttribute("data-tab");

    drawer.appendChild(head);
    drawer.appendChild(more);
    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);

    var openDrawer = function () {
      drawer.classList.add("on");
      backdrop.classList.add("on");
    };
    var closeDrawer = function () {
      drawer.classList.remove("on");
      backdrop.classList.remove("on");
    };

    closeBtn.addEventListener("click", closeDrawer);
    backdrop.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeDrawer();
    });

    // मेन्यू की "पैनल खोलो" वाली लाइन (data-go) पर दबाने से वो पैनल खुले
    drawer.addEventListener("click", function (e) {
      var t = e.target.closest("[data-go]");
      if (!t) return;
      e.preventDefault();
      closeDrawer();
      show(t.getAttribute("data-go"));
    });

    // ऊपर दाईं तरफ ☰ का बटन
    var topbar = document.querySelector(".topbar");
    if (topbar) {
      var mb = document.createElement("button");
      mb.type = "button";
      mb.className = "menu-btn";
      mb.textContent = "☰";
      mb.setAttribute("aria-label", "मेन्यू");
      mb.addEventListener("click", openDrawer);
      topbar.appendChild(mb);
    }

    // फोन में किनारे से स्वाइप करने पर खुले और बंद हो
    var sx = 0;
    var sy = 0;
    document.addEventListener("touchstart", function (e) {
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });
    document.addEventListener("touchend", function (e) {
      var dx = e.changedTouches[0].clientX - sx;
      var dy = Math.abs(e.changedTouches[0].clientY - sy);
      if (dy > 60) return;
      if (!drawer.classList.contains("on") && sx > window.innerWidth - 30 && dx < -60) openDrawer();
      else if (drawer.classList.contains("on") && dx > 60) closeDrawer();
    }, { passive: true });
  }

  // जिन पैनलों में data-back है, उनके ऊपर "← वापस" का बटन जोड़ो
  panels.forEach(function (p) {
    if (p.dataset.back) {
      var bb = document.createElement("button");
      bb.type = "button";
      bb.className = "back-food";
      bb.textContent = "← " + p.dataset.backTitle;
      bb.addEventListener("click", function () { show(p.dataset.back); });
      p.insertBefore(bb, p.firstChild);
    }
  });

  window.addEventListener("hashchange", fromHash);
  fromHash();
})();