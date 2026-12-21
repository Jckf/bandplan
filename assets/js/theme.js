// Light or dark appearance. Loaded in <head> on every page so the choice is
// applied before first paint. Follows the system setting ("auto") until the
// visitor chooses light or dark, and remembers the choice after that.
(function () {
  var root = document.documentElement;
  var system = matchMedia("(prefers-color-scheme: dark)");
  var mode = "auto";
  try { var saved = localStorage.getItem("theme"); if (saved === "dark" || saved === "light") mode = saved; } catch (e) { /* private mode */ }

  function apply() {
    var theme = mode === "auto" ? (system.matches ? "dark" : "light") : mode;
    var changed = root.dataset.theme !== theme;
    root.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "dark" ? "#06141a" : "#0f2a33";
    return changed;
  }
  function update() {
    if (apply()) document.dispatchEvent(new Event("themechange"));
  }

  apply();
  system.addEventListener("change", update);

  document.addEventListener("DOMContentLoaded", function () {
    apply();
    var box = document.getElementById("theme");
    if (!box) return;
    box.querySelector('input[value="' + mode + '"]').checked = true;
    box.addEventListener("change", function (e) {
      mode = e.target.value;
      try {
        if (mode === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", mode);
      } catch (err) { /* private mode */ }
      update();
    });
  });
})();
