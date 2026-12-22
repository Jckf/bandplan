// Lint rules for the stylesheet. Run with `npm run lint`.
export default {
  extends: ["stylelint-config-standard"],
  rules: {
    // Short rules are written on one line here, whatever the number of declarations.
    "declaration-block-single-line-max-declarations": null,
    // The sheet is ordered by part of the page, not by specificity.
    "no-descending-specificity": null,
    // (max-width: 860px) is also written in palette.js for matchMedia; keep one spelling.
    "media-feature-range-notation": "prefix",
    // The scripts read colours from the custom properties and take them apart as six digits.
    "color-hex-length": "long",
  },
};
