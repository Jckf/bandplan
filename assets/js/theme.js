// Light or dark appearance. Loaded in <head> on every page so the choice is
// applied before first paint. Follows the system setting ("auto") until the
// visitor chooses light or dark, and remembers the choice after that.
(function () {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  let mode = "auto";
  try { const saved = localStorage.getItem("theme"); if (saved === "dark" || saved === "light") mode = saved; } catch { /* private mode */ }

  // [value, tooltip, spoken name, icon]: sun, half-filled circle, moon.
  const CHOICES = [
    ["light", "Lyst", "Lyst utseende", '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>'],
    ["auto", "Følg systemet", "Følg systemet", '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/>'],
    ["dark", "Mørkt", "Mørkt utseende", '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/>'],
  ];

  function apply() {
    const theme = mode === "auto" ? (system.matches ? "dark" : "light") : mode;
    const changed = root.dataset.theme !== theme;
    root.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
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
    const box = document.getElementById("theme");
    if (!box) return;
    box.innerHTML = CHOICES.map(function (c) {
      return '<label title="' + c[1] + '"><input type="radio" name="theme" value="' + c[0] + '" aria-label="' + c[2] + '"><span>'
        + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + c[3] + '</svg></span></label>';
    }).join("");
    box.querySelector('input[value="' + mode + '"]').checked = true;
    box.addEventListener("change", function (e) {
      mode = e.target.value;
      try {
        if (mode === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", mode);
      } catch { /* private mode */ }
      update();
    });
  });
})();
