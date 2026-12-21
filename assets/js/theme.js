// Light or dark appearance. Loaded in <head> on every page so the choice is
// applied before first paint. Follows the system setting until the visitor
// chooses, and remembers the choice after that.
(function () {
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem("theme"); } catch (e) { /* private mode */ }
  var system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

  function apply(theme) {
    root.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "dark" ? "#06141a" : "#0f2a33";
    var button = document.getElementById("theme-toggle");
    if (button) button.textContent = theme === "dark" ? "Bytt til lyst utseende" : "Bytt til mørkt utseende";
  }

  apply(saved === "dark" || saved === "light" ? saved : system);

  document.addEventListener("DOMContentLoaded", function () {
    apply(root.dataset.theme);
    var button = document.getElementById("theme-toggle");
    if (!button) return;
    button.addEventListener("click", function () {
      var next = root.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem("theme", next); } catch (e) { /* private mode */ }
      apply(next);
      document.dispatchEvent(new Event("themechange"));
    });
  });
})();
