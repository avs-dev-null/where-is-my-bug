# Where is my BUG? — combinatorial experiment planner for root-cause isolation

An offline, browser-only tool for planning experiments over many parameters and for
localising the root cause of a complex defect from the results of those experiments.

It combines three jobs that are usually split between different tools:

1. **Combinatorial test design** — generate a compact plan (N-wise / covering array),
   with constraints, mandatory tests, switch-cost weights and a cost-minimising run order.
2. **Localisation** — from the observed outcomes, find the condition(s) under which the
   failure occurs, flag indistinguishable hypotheses, and propose the next experiment
   that separates them.
3. **Statistics** — reproducibility of flaky failures, binomial regression, residual
   analysis and descriptive statistics of numeric samples.

A defect that only reproduces when four or five factors line up, or a parity-like
condition ("fails when the channels match", "fails when exactly three drives run"),
is exactly the kind of problem this tool is built for.

Out of the box the tool ships with a set of built-in examples — everyday situations
(a sandwich, laundry, popcorn), hardware and firmware cases (a monitor, a laptop, a
thermal unit, a board), numeric-sample cases and generator demos. Each example is a
complete experiment with its own data, so the whole analysis is visible right away
and can be used as a template for your own model. The list grows over time and the
number in the drop-down is generated automatically.

## Screenshots

The three shots below follow one example from start to finish: *«Laptop: why does it
shut down under load?»*, where three innocent-looking conditions — dust in the heatsink,
a hot room and the maximum performance mode — cause a shutdown only together.

**1. Describe your experiment and its factors.** Every factor has values, an optional
switch-cost weight and a `~` emergency marker; the description field keeps a free-form note
about the experiment.

![Describe the experiment and its factors](docs/describe-your-experiment-factors.png)

**2. Run the plan and mark the result of each run.** The table holds the whole plan, the
status buttons (`Работает` / `Выключился`), event counts, comments and an optional deviation
column; switched values are highlighted between rows.

![Mark the result of each experiment](docs/mark-the-experiment-result.png)

**3. Get the data analysis.** Coverage and completion bars, the failure condition found over
all observations, the minimal order of the exact rule, and rankings that show why single
factors and pairs (25% and 50%) are not enough — only the triple gives 100%.

![Get the data analysis](docs/get-data-analysis.png)

## Quick start

Open `index.html` in a browser. No server, no build step, no internet.

Everything runs from `file://`: plain `<script src>` files, state saved in
`localStorage`, all third-party code vendored locally under `js/vendor`.

## Core concepts

**Factors and values.** A factor is a named parameter with an ordered list of values.
Values can be marked `~` (negative / emergency): at most one such value is used per
experiment row, so two emergency conditions never mask each other.

**Weight.** An integer estimate of how expensive it is to *change* this factor
(reflashing firmware is expensive, flipping a switch is cheap). Weights drive the
weighted-Gray ordering and the total switch-cost estimate.

**⚡ Critical.** Each combination of critical factor values is covered completely,
independently of the chosen N.

**Coverage mode.** `N-wise` builds a reduced plan that covers all N-value combinations
(falling back to a proven-complete search over the remaining targets); `Full` enumerates
the whole Cartesian product. `N` can never exceed the number of active factors.

**Ordering.** Full enumeration can be ordered lexicographically, by a balanced Gray
code, by a weighted Gray code, or randomly. N-wise plans are ordered to minimise the
weighted Hamming distance between consecutive rows (nearest neighbour + 2-opt).

**Constraints.** Forbidden combinations, expressed through ready-made templates
("not together", "if the first then the second", "exactly one of two", "both or
neither"), a pairwise compatibility matrix, or free-form condition rows.

A compact monochrome table of contents on the left jumps to any of the seven sections with a
single click (no animations).

**Language.** The header has an RU / EN switch, and **English is the default**. The choice is remembered
in `localStorage` and is never stored inside the experiment. Two constants at the top of `js/i18n.js`
control this — `DEFAULT_LANGUAGE` (`'en'`) and `DETECT_FROM_SYSTEM` (`false`): set the latter to `true`
to guess the language from the browser locale instead. The interface is translated, and the built-in
examples have a separate English catalog (same keys, factors and numbers, translated texts). Drafts of
built-in examples are kept per language (`builtin:<key>` / `builtin:en:<key>`), while user presets are
shared between languages. Russian is the source of truth in the code: `App.tr('Русский', 'English')`
returns the Russian string when the language is `ru`.

**Empty start.** No example is opened on a fresh profile: the page starts with an empty factor list, so
you build your own model or pick something from the example drop-down. `createDefaultState()` in
`js/state.js` returns that empty template.

**Mandatory tests.** Rows that must be present in the plan regardless of the coverage
algorithm. Priority: constraints → mandatory tests → N-wise coverage → run order.
A template dialog helps compose a mandatory test from factor/value conditions.

**Adding a factor after results exist.** Row identity includes every factor, so a new factor
changes all keys. When a factor *with values* is added while results are recorded, the tool
asks what to do: migrate the recorded rows onto a chosen level of the new factor, keep them
unchanged (they reappear if the factor is removed), or cancel. Adding an empty factor (no
values yet) changes nothing and asks nothing — the question comes when its first values are
entered.

## Analysis

Binary statuses (OK/FAIL) and event counts (events / attempts) are analysed
**separately**, so a status never silently overrides a measured rate (or vice versa).

| Block | What it answers |
|---|---|
| Failure condition | Which rule matches the observed statuses (conjunctions, parity "differ", equality "same"), how well it is supported, and what is still indistinguishable |
| Binary ranking | Factors and their combinations with an elevated failure rate (Wilson lower bound) |
| Minimal combinations | Minimal sets of conditions that raise the failure rate, with counterexamples |
| Binomial GLM | Per-factor significance (likelihood-ratio test), Pearson residuals, anomaly table, odds ratios |
| Frequency statistics | Conditions with an elevated event rate, with counts and attempts |
| Heat map & interaction plot | Two-factor view of a chosen metric (rate, count, sample mean, …) |
| Sample statistics | mean / median / variance / σ, within-row outliers, between-row drift |
| Histograms | Distribution of measurements inside each row (only where samples exist) |
| Factor confusion matrix | Pairs of factors that cannot be separated on the executed rows |

Hypothesis search enumerates conjunctions, odd parity (`A ≠ B`) and even parity
(`A = B = …`). A rule is called *confirmed* only with at least one counterexample and
enough observations, so a "perfect" rule cannot be declared from a handful of rows.
Parity/equality rules are explicitly marked as *contrasts*, not level combinations:
they lie outside the N-wise coverage guarantee. When several rules predict the same
outcomes, the tool shows an aliasing warning instead of picking a winner, and offers a
refining test that is added to the mandatory rows.

The report also states how many plan rows are executed and, for reduced plans, that
combinations above N are not guaranteed.

## Data, persistence, sharing

- The current experiment and up to 1000 presets are kept in `localStorage`.
- Import/export: JSON and CSV; batch import/export of a whole preset set (user presets only).
- «Delete all presets» clears every saved preset and every modification of built-in examples;
  it asks you to type `delete` first.
- Share URL with the configuration, compressed with gzip + base64 when available.
- Export to clipboard as JIRA table, Markdown table or CSV; column-aligned padding for the
  JIRA and Markdown variants, raw CSV for further processing.
- A printable operator plan (paper checklist) can be sent to the printer or PDF.
- Light and dark themes, and an RU / EN language switch (see below). Numbers in the interface
  use a space as the thousands separator and a dot for the decimal part.

Built-in examples (34) cover household analogies, hardware QA and demonstration
scenarios; examples carry their own data so the analysis is visible immediately.

The experiment table supports bulk editing: range selection, copy/paste with a spreadsheet,
fill down, and a search box that understands `*` and `?` wildcards over the concatenated
row data. Dialogs such as the quick factor input submit with `Ctrl+Enter`.

## Offline and dependencies

The app works without network access. Locally vendored libraries:

- `js/vendor/numerics.min.js` — `@stdlib` (`erfc`, regularised upper incomplete gamma)
  and `ml-matrix` (Cholesky, SVD) for the GLM.
- `js/vendor/simple-statistics.min.js` — descriptive statistics.

All generation and analysis logic is application code.

## Project layout

```
index.html          single page
css/                one stylesheet per entity (factors, table, analytics, theme, …)
js/
  state.js          state model, presets, migration
  combinatorics.js  N-wise generation, constraints, ordering, Gray codes
  factors-ui.js     factor / constraint / mandatory-test editors
  factor-tools.js   per-factor controls (disable, clone, lock, reference value)
  table-ui.js       experiment table
  clarify.js        hypothesis search, aliasing, refining tests
  minimal.js        minimal suspicious combinations
  analytics.js      binary/stats analysis, GLM, rankings
  samples.js        numeric samples (simple-statistics)
  histograms.js     per-row histograms
  factor-matrix.js  factor confusion matrix
  coverage.js       coverage bar (plan / N-wise saving / forbidden)
  completion.js     completion bar (filled rows: binary and/or statistics)
  plots.js          heat map and interaction plot
  rule-tools.js     constraint templates, compatibility matrix, mandatory-test dialog
  input-tools.js    quick factor input (PICT-like text, Excel/TSV, generators)
  io.js             import/export, share URL, print
  examples.js       built-in examples (Russian catalog)
  examples-en.js    English catalog of the same examples
  i18n.js           interface language, App.tr, DEFAULT_LANGUAGE
tests/              pytest + Playwright suite
```

## Tests

```
python -m pip install -r requirements.txt
python -m pytest -q
```

The suite (110 checks) runs the core logic head-less through Node/V8, compares the
statistics against reference implementations (numpy / statsmodels), and drives the
whole UI in a real browser (Playwright), including an offline `file://` scenario.

## What this is not

It is not a Microsoft PICT clone: the focus is not the smallest possible covering
array, but the combination of a *cost-aware* plan, executed results and *root-cause
localisation*. PICT remains a good reference for pure coverage; this tool is meant for
engineers who run experiments on real hardware and need to know why it fails.
