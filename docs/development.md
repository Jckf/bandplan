# Development

The site is static files with no dependencies and no build step for the scripts. The tools below are only for working on it.

## Set up

```sh
npm ci                                   # ESLint, Stylelint and Playwright
npx playwright install chromium          # the browser for the tests
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt   # Ruff and pip-audit
```

## Check your work

| Command | What it does |
|---|---|
| `npm run lint` | ESLint on the scripts (`eslint.config.js`) and Stylelint on the stylesheet (`stylelint.config.js`). |
| `.venv/bin/ruff check` | Lints the Python tools (`ruff.toml`). |
| `python3 tools/build_bandplan.py && python3 tools/check.py` | Rebuilds `data/bandplan.json` from its sources and checks the data. |
| `npm test` | Runs `tests/index.html` in headless Chromium: the checks on the page's logic and on the page itself. The same page can be opened in any browser from a local server. |
| `npm audit` and `.venv/bin/pip-audit -r requirements-dev.txt` | Look for known vulnerabilities in the tools. |

## On GitHub

- `.github/workflows/ci.yml` runs all of the above on every push to `main` and every pull request, and once a week so that a newly published vulnerability is found without a push. On pull requests it also reviews the dependencies the pull request adds.
- `.github/dependabot.yml` has Dependabot open pull requests for newer versions of the tools and of the GitHub Actions.
- `.github/workflows/refresh-data.yml` fetches the sources again once a week; see `data/README.md`.
