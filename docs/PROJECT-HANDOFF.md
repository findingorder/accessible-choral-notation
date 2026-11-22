# Project Handoff for Codex

## Background

The user created **Accessible Choral Notation (ACN)**, an alternative notation system aimed at making choral parts more directly readable by singers. The existing example was manually constructed in Microsoft PowerPoint and required extensive detailed graphics work.

The user's preferred notation authoring program is MuseScore. They explored adapting MuseScore itself to generate ACN, but judged that approach to be too large and invasive. The project therefore aims to build a separate application that reads score data originating in MuseScore and automatically generates ACN.

## Reference artifact

The current visual reference is:

`reference/But Thanks Be to God.pdf`

It is a tenor part of Handel's *But Thanks Be to God* rendered in ACN.

Important visual characteristics visible in the reference include:

- a stable vertical pitch map rather than traditional clefs;
- pitch labels/reference landmarks on selected systems;
- horizontal guide lines in multiple colors;
- gray horizontal event graphics with embedded dots;
- black and white dots;
- lyrics integrated tightly with the event graphics;
- conventional measure boundaries and measure numbers;
- rehearsal marks such as A/B/C/D;
- familiar expression/tempo markings such as dynamics, `rit.`, and `Adagio`;
- a final comparison diagram showing the ACN pitch region against traditional clefs.

Do not assign meaning to any observed element unless it is explicitly confirmed in the specification.

## Confirmed notation rules so far

1. **Sung dots are black by default, with optional pitch-based colors.**
2. **White dots are rests.**
3. **Vertical position represents pitch.**
4. **Horizontal position represents musical time** at the conceptual level.
5. ACN replaces traditional clef-based pitch decoding with a stable pitch-reference system.

The specification now includes additional confirmed rules for chromatic lines/spaces and colors, pitch naming, full/half beat dots, capsules, rest placement, lyrics, and measure layout. Distinguish conventional measure bars from white rest-group dividers (measures 37 and 29) and dark gray word-boundary lines inside single-pitch capsules (measure 56). The earlier generic break-indicator rule is withdrawn. Transcriptions should attempt to match source measure numbers and rehearsal letters so singers can follow the director's instructions. Read `docs/ACN-SPEC.md` for the current rules and explicitly unresolved questions; the list above is only a core summary.

## Product concept

Desired eventual user workflow:

```text
Open/select MuseScore score
        ↓
Choose vocal part or individual voice
        ↓
Generate Accessible Choral Notation
        ↓
Preview
        ↓
Describe semantic edits to an AI agent and review the regenerated score
        ↓
Save the editable ACN project
        ↓
Export PDF
```

The editor must support semantic changes to pitches, beats, lyrics, and other musical concepts after import. The intended interaction is to tell an AI agent what change is desired. SVG remains generated output; an editable project model retains musical meaning and transcription choices. See `docs/ARCHITECTURE.md` for proposed command validation, undo, and layout preference handling.

## Technical direction

The current proposed pipeline is:

```text
Native MuseScore source
        ↓
Native MuseScore importer
        ↓
ACN normalized score model
        ↓
layout engine
        ↓
SVG scene/rendering
        ↓
preview + PDF
```

Direct native import is required: no user export step and no MusicXML intermediate. The importer isolates MuseScore file structures from the normalized ACN model and renderer. Individual voices within a shared source staff can be selected for separate ACN scores.

Persistence is confirmed as readable, indented `.acn.json` with an explicit format version. The detailed schema remains open. The proposed editor loads that file into a semantic object model, derives layout, and displays SVG elements directly in the browser without requiring an HTML canvas. Semantic edits regenerate the affected display; saving preserves editable data, while SVG/PDF exports preserve the rendered score. See `docs/ARCHITECTURE.md` for the in-memory lifecycle and all five user-supplied editor examples.

## Current implementation milestone

The user authorized proceeding with a batch-first Node.js + TypeScript prototype. The first task is a page of blank tenor staffs with a pitch index at the beginning; it needs no input file and no web UI.

Implemented: `npm start -- --blank` produces `output/blank-tenor-page-1.svg`, with five C3–G+4 staffs on US Letter paper and one pitch index. Each staff defaults to four equal-width blank measures, numbered 1, 5, 9, 13, and 17 above the first measure of each staff. `default-layout.json` now supplies editable page and typography settings; select another file with `npm start -- --blank --layout path/to/score.acn-layout.json`. The command overwrites SVG output plus a single multipage PDF (`output/blank-tenor.pdf`). PDF rendering uses vector SVG content directly, with embedded installed font matches. PNG generation has been removed at the user’s request. `pages` controls blank-page count; `pitchIndexPages` selects every/even/odd pages (default odd). The current user layout has four pages. Every SVG adds `-page-N` to the output base, including page 1; the PDF keeps the base name. Measure numbering continues across pages. Pitch mapping, settings validation, layout, SVG serialization, and file writing are separate modules. `npm test` checks the pitch mapping and page layout. All geometry and exact colors are provisional review defaults; see README for commands and configuration locations.

Native import is now implemented as the next increment. The user selected **Tenor** from `docs/examples/If Ye Love Me - Tallis - Original.mscz` (MuseScore XML 3.01, program 3.5.0). `npm start -- -i "docs/examples/If Ye Love Me - Tallis - Original.mscz" -p Tenor --beat 1/4 -o output/if-ye-love-me-tenor.acn.json` generates a preliminary version 0.1 semantic score. `-s`/`--inspect` lists parts; `-v`/`--voice` selects a voice. The source contains Sopraan, Alt, Tenor, and Bas, plus an embedded extracted part which is not imported as a fifth part.

Verified tenor import: 27 measures, 76 notes, 4 rests, 69 lyric syllables, 4 ties, 2 slurs, F3–G4 pitch range. Rehearsal marks and repeats/endings come from the top staff. All measure timelines are exact whole-note fractions and fill their measures. The original files are unchanged. The native importer is intentionally limited to the MuseScore 3 subset documented in README; unsupported semantic structures fail explicitly.

The user chose **four ACN beats per measure** for this 4/4 piece: one ACN beat equals a quarter note (`transcription.beatUnit = {"numerator": 1, "denominator": 4}`). Reproduce that choice using `--beat 1/4` (`-u 1/4`) when importing. Musical rendering is now implemented: `npm start -- --render output/if-ye-love-me-tenor.acn.json` loads and validates the saved score, then writes two SVG pages and one vector PDF. The working score now writes out the repeat in full: source measures 1–26, then 14–25, then 27 (second ending). Its 39 measures occupy nine systems: five on page 1 and four on page 2, with no repeat signs or ending brackets. Following the user’s correction, displayed and internal measure numbers both increase consecutively from 1 to 39; the second pass starts at measure 27. The working file no longer sets `sourceNumber`. Second-pass copies have unique event IDs ending in `-pass2`, with their ties/slurs remapped. Rehearsal letters C/D appear as C'/D' on the second pass. Copied measures record `repeatOf`, referencing their earlier ACN measure; this semantic provenance triggers a prime on rehearsal letters without changing consecutive measure numbering. This is a saved-score edit; fresh imports still contain repeats. Centered word spacing inside capsules accounts for neighboring half-word widths and counts divider clearance once, bringing “keep”/“my” in measure 3 close to “love”/“me” in measure 2. Gray word dividers have extra clearance on each side (`wordDividerPadding: 4` before justification), including between “love” and “me” in measure 2. Music fits measures automatically by width, including five measures on some lines. `musicMeasuresPerSystem` is `"auto"` by default; a positive whole number sets an optional maximum. `measuresPerSystem` retains the four-measure blank-score default. Matching start/end capsule clearances trim excess trailing space before fitting measures. The blank-page `pages` setting is ignored for music. Both pages were visually inspected. Regression tests cover exact rendered durations, pitch placement, rests, word/syllable separation, half dots, melismas, repeats, pagination, layout inheritance, and CLI output. Saved-score editing and the agent editor are not implemented. MIDI and MuseScore 4 support remain deferred.

Each saved score now requires a sibling **`{name}.acn-layout.json`** containing `leftTitle`, `centerTitle`, `rightTitle`, and `centerSubtitle`, plus any score-wide overrides of **`default-layout.json`**. Empty strings hide title fields. Import initializes this companion from source headers and the selected part, preserving an existing file on reimport. `.acn.json` no longer stores title/composer fields; rendering uses layout settings only. `--layout` applies additional partial overrides after the required companion. Missing companions fail before rendering. The working score has been migrated without changing its musical content.

The initial music renderer uses documented provisional heuristics for spacing, lyric baselines, adjacent half-dot pairing, repeat-boundary capsule breaks, and page continuations. See the prototype notes in ACN-SPEC; these are not newly confirmed notation rules. Next: review Tallis with the user and refine those choices before expanding the supported notation subset.

Continue resolving notation questions when they affect the next increment rather than blocking the prototype on every edge case. Grouping for music “in 3” and other unresolved rules remain open in `docs/ACN-SPEC.md`.

The sans-serif default is now bundled Roboto, replacing Noto Sans because the user wants a capital “I” without top/bottom bars. Lyrics use the real Medium (500) face, with Regular/Medium/SemiBold/Bold available through `lyricFontWeight`. This supersedes the ineffective 0.15-unit text outline. SVGs embed the used faces and PDF/text measurement use the same files; font-family aliases prevent the PDF converter from collapsing intermediate weights to Regular or Bold.

All syllables of a word now share a baseline below their lowest required lyric position, including across measures and systems. This aligns “for–ev–er” in 15–16 and 18–19, and the unfolded copies in 28–29 and 31–32. Hyphens and extensions follow the word baseline; unrelated neighboring words keep their existing positions.

Ordinary barlines between same-word syllables within one capsule are centered between the adjacent dots. Two-dot sung capsules crossing a normal barline now also tighten after system justification when the lyrics permit, retaining the centered barline. Dot spacing respects the beat spacing, any syllable gap, and measured lyric/hyphen widths. This balances and compacts “for”/“ev” in measures 15–16 and 28–29 through the same rules used for all scores.

Lyric placement is now general: start one pitch space below the lowest capsule belonging to the syllable; align the syllables of each word and its extensions to their lowest required baseline. Unrelated lower notes no longer impose a measure-wide baseline. This automatically raises “ev’n” in both 19 and 32 and keeps the lyrics close in 22–23 and 35–36. No word text, event ID, or measure number controls these decisions.

Two-dot note pairs use compact spacing automatically, and each two-dot word/syllable group centers under its own pair, including within a larger shared capsule and at a system continuation. Longer groups retain first-dot centering. Per-lyric `alignment` and `capsuleGap` fields have been removed from the model and renderer and are rejected by validation. Tests exercise the rules with arbitrary words, event IDs, measure numbers, and transposed pitches, in addition to the Tallis regression examples.

Implementation requirements from the user must become common rules applicable to any score. Do not implement review feedback by adding per-piece lyric overrides or matching specific words/measures. Record unresolved generalization choices in the specification.

Presentation overrides are permitted only at score-wide scope, in a sibling `{name}.acn-layout.json` inheriting `default-layout.json` (or an explicitly selected file with the same settings schema). No per-lyric, measure, or system overrides belong in `.acn.json`. The required working-score file is `output/if-ye-love-me-tenor.acn-layout.json`; it holds the four title fields and inherits all other settings.

Horizontal spacing now reserves the inner extent of compound barlines and distributes surplus line width by measure duration. Within each measure, only musical intervals stretch; measured text and capsule padding remain fixed. This reduces excess spacing in text-heavy measures and gives held-note measures more room. In the reviewed output, the last measure grows from about 126 to 142 SVG units while retaining 12 units between its capsule and the inner final-bar stroke. These are common rules, not measure-specific settings. Both output pages were visually checked; all 34 tests pass.

### Line color modes

`lineColorMode` is a score-wide layout option, defaulting to `standard`. `monochrome` changes red/blue staff lines to the existing black while preserving gray lines and all geometry. Both blank and musical rendering use it, including the pitch index. `pitch-based` uses the confirmed palette C `#B22222`, E `#008000`, and G+ `#0000FF` in every octave, keeping gray lines unchanged. All three modes are implemented.

### Note color modes

`noteColorMode` defaults to `monochrome`, with `pitch-based` available independently of line colors. The exact twelve-color palette supplied in the user's image is recorded in ACN-SPEC and `src/pitch.ts`. It applies to full and half sung dots by pitch class in every octave; rest dots stay white. In this mode, all capsules (including the time-signature example) use lighter gray `#d9d9d9` for contrast, while Monochrome retains `#bfbfbf`. Internal word dividers lighten to `#999999` in Pitch-based note mode; Monochrome retains `#666666`. Accessible SVG descriptions reflect the selected note mode. Shared defaults and existing score settings retain monochrome notes unless explicitly overridden.

When Pitch-based notes are combined with Monochrome lines, E and G+ staff lines use medium gray (`#999999`) instead of black, while C lines stay black. Standard and Pitch-based line palettes keep their assigned colors; light-gray lines and other notation are unchanged.

In Pitch-based note mode, each pitch-label oval in the pitch index uses its pitch color with white lettering. The C3 and Middle C boxes use the C color and white lettering too. Monochrome note mode retains white label backgrounds and dark text; the gray index panel and its geometry are unchanged.

### Breath marks

Breaths render as large black commas to the right of the preceding capsule in either note color mode. Sung events can set `breathAfter: true`; this is musical content, not a layout override. The renderer ends the capsule and reserves horizontal space without inserting rest duration. The working score has 11 breaths transcribed from `docs/examples/If Ye Love Me - Tallis - Tenor.pdf`: after “er,” in ACN measures 13, 16, 19, 29, and 32; after “truth” in 20, 22, 25, 33, 35, and 37. The PDF shows different last-breath positions on the two passes: source measure 25 on the first pass (ACN 25), but source measure 24 on the second (ACN 37). Do not automatically copy that first-pass mark to ACN 38 or add one to ACN 24. Native MuseScore breath import remains future work.

### Fermata rendering

The final “truth.” (measure 39) now has `fermata: true`. The common renderer centers a large black vector arch and dot above the containing capsule segment, with translucent white backing. Saved-score validation accepts the optional boolean on sung notes. Native MuseScore fermata import remains future work.

### D-note contrast

The pitch-based D color is now dark gold `#A38300` (formerly `#CCA400`) to improve contrast against light gray capsules. The shared palette also updates D labels in the pitch index in every octave.

### First PDF transcription: Rachmaninov

The user reorganized score files into `<piece>/input` and `<piece>/output` folders. These now live in the external score library (see "Score library" below), not in the repository; do not restore the old source/output copies.

`acn-scores/Rachmaninoff - Bogoroditse Devo/output/bogoroditsye-devo-tenors.acn.json` is a visually transcribed draft from the seven-page PDF, with a required title companion. The user selected English lyrics and explicitly requested both Tenors on one shared pitch grid. This supersedes the old separate-score constraint. There are 28 measures and 122 quarter beats per voice; primary Tenor 1 has 109 events, Tenor 2 has 110. Differing rhythms in measures 23 and 25 are retained.

`pdf-reading.json` (formerly under `transcription/`, now at the piece folder root) contains the source reading and both underlays; `review.json` records checks, ambiguities, and remaining markings. Fourteen hairpins per voice are now encoded; their endpoints are visually inferred and recorded in `hairpinAudit` for review. The measure-2 tenuto is not yet encoded. The English source appears to print “Sav-vior” in measure 24; preserve it for review rather than silently correcting the source. A three-page combined SVG/PDF draft has now been generated and visually checked. Both timelines share beat positions; matching unisons and lyrics merge. Saved-score validation checks both timelines. This is assisted transcription, not a general automatic PDF importer.

### Meter-change rendering

Dotted time-signature capsules now appear under the first measure of each new meter, centered below the measure and clear of its lyrics. Opening and later pitch-index examples use the local meter, not an incomplete measure duration. Rachmaninov now uses eighth-note ACN beats: eight dots at the initial index, twelve below measure 20, and eight below measure 26. Marker height participates in pagination and pushes later staffs down when needed. This is included in the combined-voice rendering.

### Hairpin dynamics

Optional `hairpins` arrays on the primary and additional voices store crescendo/diminuendo spans with rational measure/onset endpoints. Validation rejects missing measures, out-of-measure endpoints, and nonpositive spans (including equivalent positions across a barline). Rendering places wedges above the highest pitch in the span, on translucent white backing, with continuous opening across systems/pages and clearance from dynamic/fermata backgrounds. Rachmaninov has 14 spans per voice, transcribed from the Tenor staff; endpoint interpretation remains recorded for review. The combined-voice PDF has also been visually checked.

### Upper slur/tie arcs

Explicit tie/slur spans now render as black tapered curves above the covered capsules. Both ties and slurs cover the full dot groups of their endpoint events: from the first dot of the starting event through the last dot of the ending event. Arcs continue across systems/pages, clear dynamic/fermata/hairpin backgrounds, and place enclosing arcs above shorter arcs. This is a common rendering rule; no source-specific layout exceptions were added. Arcs are also included in the combined-voice draft.

Divisi arc placement: lower voices now curve below their capsules, between notes and lyrics. Unison/upper arcs remain above. Classification uses simultaneous pitches; iterative layout reserves lower-arc clearance for shared lyrics and pagination. This supersedes the earlier always-above arc rule.

Shared divisi hairpins are merged by kind and musical endpoints as complete symbols (both strokes plus backing). When voice-specific arc clearance places copies at different heights, retain the higher complete wedge rather than merging individual lines, which could leave an extra stroke. Regression coverage exercises differing voice pitches and arc clearance.

### Score library (outside the repository)

Scores are no longer tracked in git. The user keeps them in a Dropbox folder, linked from the repository root as the symlink `acn-scores/` (gitignored as `/acn-scores`). The tracked `scores/` directory was removed in commit `8de5e42`. Each piece has its own folder named `<Composer> - <Title>`. Inside it, the source PDF or `.mscz` goes in the folder root or `input/`, and the generated `.acn.json`, `.acn-layout.json`, SVG and PDF files go in `output/`. For PDF transcriptions, `pdf-reading.json` and `review.json` sit at the piece folder root. The library also holds pieces not yet converted, such as Aspaas *As the Dark Awaits the Dawn*, Edwards and Wigmore *No Small Wonder*, and Rutter *Donkey Carol*, plus the user's earlier Messiah tenor work in MuseScore and PowerPoint.

Known breakage from the move:

- `tests/musescore.test.mjs` and `tests/music-layout.test.mjs` still read `scores/Tallis - If Ye Love Me/input/If Ye Love Me - Tallis - Original.mscz`, which no longer exists. Those tests will fail until the fixture is restored inside the repo (for example under `docs/examples/` or `tests/fixtures/`) or the path is updated. The file is now at `acn-scores/Tallis - If Ye Love Me/input/`, but tests should not depend on the gitignored symlink.
- README still describes the Rachmaninov trial under `scores/Rachmaninov - Bogoroditsye Devo/` with records under `transcription/`.

### PDF transcription workflow

Scores are converted by an AI agent reading the source PDF. There is still no automatic PDF importer. Precedents:

- **Output files:**
  - `output/<name>.acn.json` with `source.format: "PDF"`, the source file's sha256 and `importNotes`;
  - the required `output/<name>.acn-layout.json` (four title fields plus score-wide overrides);
  - `pdf-reading.json` with the measure-by-measure reading;
  - `review.json` with checks, choices, uncertainties and unencoded markings.
- **Repeats:** follow the Tallis precedent. Write them out with consecutive measure numbers, use `repeatOf` on second-pass measures (which primes rehearsal letters, e.g. A′), and give events unique IDs. The renderer shows one lyric verse per event, so unfolding is also how verses 2+ are carried.
- **Scanned PDFs:** when the PDF has no text layer, the agent reads pitches against the staff lines from 300 dpi page renders, checking each borderline notehead at higher zoom. Repeated passages give a useful cross-check. Watch for page skew and beams being mistaken for staff lines.

### Second PDF transcription: Rutter *Star Carol* (Tenor)

Created 2026-11-21 in `acn-scores/Rutter - Star Carol/` from `Rutter - Star Carol - Original.pdf`. The source is a 6-page scan with 71 printed measures and no printed measure numbers. The files are:

- `output/star-carol-tenor.acn.json`, the score. It has:
  - 90 ACN measures, 319 notes, 38 rests and 25 ties/slurs;
  - range D3–F#4 inside the standard C3–G+4 staff;
  - 4/4 with two sharps, a quarter-note ACN beat, and opening tempo "Brightly" with half note = 136.
- `output/star-carol-tenor.acn-layout.json`: titles "Star Carol" / "John Rutter" / "Tenor", with monochrome lines and pitch-based notes.
- `pdf-reading.json` and `review.json`.

Transcription choices:

- **Voice selection changes with the texture.**
  - Verses 1, 2 and 4 and the harmonised refrains: the tenor is the stems-up voice of the shared T.B. staff and sings the S.A. text line.
  - The "ALL VOICES" passages: the tenor is the treble melody an octave lower.
  - Verse 3: the tenor has its own staff, sung on "Ah".
- **Repeat unfolded:** printed 1–25 (verse 1), 5–23 (verse 2, `repeatOf`), 26–27, then 28–71, giving ACN 1–90.
- **Rehearsal B** appears only on the first-time bar (ACN 24), where the box is printed; the second pass (ACN 45) has no letter.
- **Not encoded:** accents, staccato and tenuto marks, because ACN has no representation for them yet.

Open uncertainties for user review:

- printed m34: shared-stem chord, A3 taken as tenor over F#3;
- printed m22/45/66 on "son": G3 taken as tenor, briefly crossing below the bass's A3;
- printed m40, "this": C#4, read with low confidence;
- whether the m6 tie also applies on the verse-2 pass.

Status: the score has not been rendered or visually reviewed. Node.js was not installed in the session that created it. The score passed a Python reimplementation of the `parseScore` validation, but has not been checked with the project's own validator. Next: install Node 22+, run `npm test` (after fixing the fixture paths above), render with `npm start -- --render "acn-scores/Rutter - Star Carol/output/star-carol-tenor.acn.json"`, and review the pages with the user.
