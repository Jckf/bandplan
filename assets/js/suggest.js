// The suggestions under the search field: found while the visitor types, with
// a short wait so that not every keystroke searches. Follows the combobox
// pattern: the arrow keys move through the list, Enter chooses, Escape closes.

import { esc } from "./format.js";

const WAIT = 150;   // ms after the last keystroke

// find(text) returns { sections: [{ name, items: [{ freq, title, detail, q }] }], all }
// where `all` is an optional last row { text, q }. choose(q) looks q up.
export function attachSuggest(input, list, { find, choose }) {
  let rows = [], active = -1, timer = 0;

  function close() {
    clearTimeout(timer);
    list.hidden = true; list.innerHTML = "";
    rows = []; active = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function mark(i) {
    active = i;
    rows.forEach((row, n) => row.setAttribute("aria-selected", n === i));
    if (i < 0) return input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-activedescendant", rows[i].id);
    rows[i].scrollIntoView({ block: "nearest" });
  }

  function show() {
    const text = input.value.trim();
    if (text.length < 2) return close();
    const { sections, all } = find(text);
    let n = 0;
    const row = (inner, q, cls = "") => `<div role="option" id="suggest-${n++}" class="${cls}" data-q="${esc(q)}" aria-selected="false">${inner}</div>`;
    list.innerHTML = sections.map((s) => `<div role="group" aria-label="${esc(s.name)}"><p>${esc(s.name)}</p>${s.items.map((it) =>
      row(`<span class="freq">${esc(it.freq)}</span><span><b>${esc(it.title)}</b>${it.detail ? `, ${esc(it.detail)}` : ""}</span>`, it.q)).join("")}</div>`).join("")
      + (all ? row(esc(all.text), all.q, "all") : "")
      + (n ? "" : `<p class="none">Ingen treff</p>`);
    rows = [...list.querySelectorAll('[role="option"]')];
    active = -1;
    list.hidden = false; list.scrollTop = 0;
    input.setAttribute("aria-expanded", "true");
    input.removeAttribute("aria-activedescendant");
  }

  function pick(row) {
    const q = row.dataset.q;
    close();
    choose(q);
  }

  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(show, WAIT); });
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.hidden) return show();
      if (!rows.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      mark(active < 0 ? (step > 0 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length);
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      pick(rows[active]);
    } else if (e.key === "Escape" && !list.hidden) {
      e.preventDefault(); e.stopPropagation();   // close the list only, not the side panel
      close();
    }
  });
  // Keep the focus in the field while the list is pressed, or the blur would close it first.
  list.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("click", (e) => {
    const row = e.target.closest('[role="option"]');
    if (row) pick(row);
  });
  return { close };
}
