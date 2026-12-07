# Project Decisions

This file records decisions already made so future work does not repeatedly reopen them without reason.

## D-001 — Build a separate ACN generator rather than modifying MuseScore

**Decision:** Create an external application/toolchain that consumes a score authored in MuseScore and renders Accessible Choral Notation.

**Reason:** Adapting MuseScore's engraving system directly would be disproportionately complex for the goal. ACN has a sufficiently different visual grammar that a dedicated renderer is more tractable.

## D-002 — Specification before implementation

**Decision:** Formalize ACN as a written notation specification before substantial coding begins.

**Reason:** The existing notation was created visually and intuitively in PowerPoint. A renderer requires explicit deterministic rules and should not encode guesses.

## D-003 — MuseScore remains the preferred authoring environment

**Decision:** Do not build a replacement score-entry system in the first phase.

**Reason:** MuseScore already solves score entry and provides the semantic musical information the ACN generator needs.

## D-004 — Import native MuseScore files directly

**Decision:** Import the native MuseScore format directly. Do not require the user to export from MuseScore, and do not use MusicXML as an import intermediate.

**Status:** Supersedes the earlier MusicXML import recommendation at the user's explicit direction. Native parsing remains isolated behind the normalized ACN model.

## D-005 — Use a normalized ACN score model

**Decision:** Parsing/import and rendering must be separated by a clean internal model.

**Reason:** This limits source-format coupling and makes future importers possible.

## D-006 — TypeScript + SVG is the leading implementation direction

**Decision:** Unless later evidence suggests otherwise, plan to implement the application/renderer in TypeScript with SVG as the primary vector representation.

**Status:** Directional, not yet irreversible.

## D-007 — First scope is one monophonic vocal part

**Decision:** Solve soprano/alto/tenor/bass part rendering one line at a time before attempting a combined SATB score or instrumental notation.

**Clarification:** The user selects a MuseScore source file and a part to import. Each part has its own ACN score. Multiple parts on the same staff are unsupported; Tenor 1 and Tenor 2 must have separate scores. If these are encoded as voices within a shared source staff, the user can select either voice for its separate ACN score.

## D-008 — Confirmed ACN sound/silence rule

**Decision:** Black dots represent sung sound; white dots represent rests/silence.

## D-009 — Semantic editing with an AI agent

**Decision:** Build an editor that lets the transcriber work with pitches, beats, lyrics, and other musical concepts. The intended interaction is to tell an AI agent what change is desired.

**Reason:** Transcribers need to edit the music and notation without manipulating individual SVG elements.

**Consequence:** SVG remains the rendering/output format. The application needs a persistent editable ACN project model from which it regenerates the score. Editing includes musical changes after import, extending the earlier layout-override concept. MuseScore remains the preferred source authoring tool.

**Status:** Product direction confirmed; agent implementation, detailed document schema, and editing workflow details remain to be designed. Persistence format is established in D-010. Specification-first development still applies.

## D-010 — Persist editable scores as JSON

**Decision:** Save each editable ACN score as readable, indented JSON using the **`.acn.json`** extension. Include an explicit format version.

**Reason:** JSON suits the nested musical content and layout settings of an application-managed score document.

**Scope:** This is ACN's native persistence format. MuseScore files are imported directly; SVG and PDF remain generated outputs. The detailed JSON schema and in-memory representation remain to be designed.

## D-011 — Begin with a standalone batch renderer

**Decision:** Proceed with Node.js + TypeScript and SVG in a command-line batch process, without a web UI. The first increment generates a page of blank tenor staffs with a pitch index at the beginning and requires no input file.

**Scope:** Start with provisional, documented presentation defaults and refine them through visual review. Native MuseScore import, `.acn.json` persistence, and separate rendering of saved documents are subsequent increments. MIDI remains a possible future importer, not an implemented or committed format. The agent-driven editor remains a later product direction.

## D-012 — Shared defaults and partial score layouts

**Decision:** Rename `layout.json` to **`default-layout.json`**. A score must have a neighboring **`{name}.acn-layout.json`** containing all four title fields plus the layout settings that override those defaults. `--layout` applies additional overrides after that required sibling. See D-016 for title storage; this supersedes the original optional-companion and metadata-fallback behavior.

## D-013 — Music determines its own page count

**Decision:** The `pages` option controls blank generation only. When rendering music, ignore it and generate exactly the pages needed for the content, with no extra blank systems on the last page. Retain SVG page images and a combined vector PDF; do not generate PNG output.

## D-014 — Generalize engraving feedback

**Decision:** Implement review requirements as common notation/layout rules for any score. Specific measures identify examples and regression cases, not exceptions to encode in score data or renderer branches.

**Consequence:** Word-relative lyric height, pair centering, and compact two-dot spacing are derived automatically. The working Tallis score no longer contains per-lyric alignment or clearance overrides. Repeat expansion and musical transcription choices remain semantic score edits.

## D-015 — Score-wide layout overrides only

**Decision:** The only presentation overrides are partial, score-wide overrides of `default-layout.json`, stored in `{name}.acn-layout.json` (for example `if-ye-love-me-tenor.acn-layout.json`). No per-lyric, measure, or system layout overrides belong in the semantic score.

**Consequence:** Remove the provisional lyric `alignment` and `capsuleGap` fields and reject them when reading saved scores. The renderer derives individual placements from common rules. This supersedes earlier proposals for local layout preferences in the editor.

## D-016 — Required score layouts own the titles

**Decision:** Every saved score has a companion `{name}.acn-layout.json`. Store `leftTitle`, `centerTitle`, `rightTitle`, and `centerSubtitle` there, using empty strings for omitted fields. Do not store displayed title/composer fields in `.acn.json` or derive titles from that file during rendering.

**Consequence:** Import creates the companion from native source headers and the selected part, preserving an existing companion on reimport. Other settings remain partial score-wide overrides of shared defaults. Rendering requires the companion even when `--layout` supplies additional overrides. Part identity and copyright remain semantic metadata. Older saved title/composer fields must be migrated; the working Tallis score is migrated.

## D-017 — Prime rehearsal letters in unfolded repeats

**Decision:** Append a single quote to rehearsal letters repeated because a repeat has been unfolded. Keep the original occurrence unchanged.

**Consequence:** Copied measures retain semantic `repeatOf` provenance referring to an earlier ACN measure. The common renderer uses that provenance to decorate rehearsal letters without modifying their saved text or inferring repeats from duplicate labels, event IDs, or piece-specific measure numbers.

## D-018 — Three staff-line color modes

**Decision:** Add score-wide `lineColorMode`: `standard` preserves current colors; `monochrome` changes red and blue lines to black; `pitch-based` uses the user-supplied colors C `#B22222`, E `#008000`, and G+ `#0000FF` in every octave. Gray lines retain their current color.

**Status:** All three modes are implemented. Standard remains the default.

## D-019 — Independent note color modes

**Decision:** Add `noteColorMode` with `monochrome` (default, current black sung dots) and `pitch-based` (the exact twelve hex colors supplied by the user, listed in ACN-SPEC). This is a score-wide option independent of `lineColorMode`.

**Consequence:** Color full and half sung dots by pitch class in every octave. Rest dots remain white. Capsules use a lighter gray in Pitch-based note mode for better contrast (`#d9d9d9`; Monochrome retains `#bfbfbf`). Internal word dividers likewise lighten to `#999999` in Pitch-based note mode (Monochrome: `#666666`). Other notation retains its current colors, including the black dots of unpitched beat examples. Use the supplied hex values rather than substituting CSS color-name values.

## D-020 — Keep C prominent with colored notes and monochrome lines

**Decision:** In Pitch-based note mode, horizontal staff lines that would otherwise be black become dark gray, except C lines, which stay black. With Monochrome lines this changes E and G+ to `#999999`; the Standard and Pitch-based line palettes keep their assigned colors. Bar lines, lyric continuations, and light-gray staff lines retain their existing colors.

## D-021 — Breath marks after capsules

**Decision:** Breath marks are large black commas placed to the right of the capsule after which the breath is indicated.

**Consequence:** Store `breathAfter: true` on the sung event. The common renderer ends the capsule and reserves space for the mark without changing durations, adding a timed rest, or changing lyric punctuation. The first requested annotation is after “er,” in measure 13 of the working score. Exact size and clearance are rendering choices for review.

## D-022 — Fermatas above capsules

**Decision:** Draw a large fermata above its capsule, centered horizontally on the capsule.

**Consequence:** Store a semantic `fermata` flag on the sung event (later also on a rest, for O Holy Night m. 75). Derive position from capsule geometry using common rules, without changing musical time or adding score-specific renderer conditions.

## D-023 — Divided Tenors on a shared pitch grid

**Decision:** For the Rachmaninov PDF transcription, use the English singing translation and include Tenor 1 and Tenor 2 together on one pitch grid, with simultaneous capsules where they divide. This explicitly supersedes D-007's separate-score restriction for divided voices of the selected part.

**Consequence:** Preserve independent voice timelines, including differing rhythms. The primary voice remains in `part.measures`/`part.spans`; `part.additionalVoices` stores the other named, numbered voices with their own measures and spans. All voices share measure numbers, durations, and meters; event IDs are unique across voices. Shared-grid rendering remains to be implemented and must fail explicitly rather than omit a voice.

## D-024 — Assisted PDF transcription

**Decision:** Begin PDF-to-ACN work with an agent-assisted, visually checked transcription. Do not describe it as an automatic optical music recognition importer.

**Consequence:** PDF provenance uses `source.format: "PDF"`, the file hash, and PDF version. Keep a review record of source ambiguities and unsupported markings. The first example has changing meters and divided voices; these are preserved as data even though the current renderer cannot display them.

## D-025 — Dotted time signatures at meter changes

**Decision:** Keep the opening dotted time signature beneath the first pitch index. Whenever the meter changes, place a new dotted time signature beneath its first measure. Rachmaninov uses four, six, then four dots.

**Consequence:** Derive dot count from the meter and chosen ACN beat unit, including for pickup measures. Keep the marker clear of lyrics and reserve its vertical space in pagination.

**Later review (user, As the Dark Awaits the Dawn):** With so many meter changes, the dots are too busy. Each change capsule now shows the beat count, a times symbol, and one dot, at the same full width. The index's beat example keeps all its dots.

## D-026 — Traditional slurs and ties above notes

**Decision:** Slurs and ties look like traditional curved notation but always appear above the notes because lyrics occupy the space below.

**Consequence:** Render saved tie/slur spans as upper arcs, preserving their musical endpoints and continuation across systems/pages.

## D-027 — Eighth-note ACN beats for Rachmaninov

**Decision:** Use `transcription.beatUnit = 1/8` for this score. Its 4/4 measures have eight ACN beats and its 6/4 measures twelve. Preserve all original durations, onsets, and meters. The incomplete opening still has its actual duration, while its index displays the full eight-dot signature. This supersedes the earlier four/six-dot choice for this transcription.

## D-028 — Unfolded repeats keep original measure numbers with primes

**Decision:** Measures copied by unfolding a repeat display their original measure numbers, primed per instance (`14`, `14'`, `14''`). Measures after the repeat resume the original numbering. Rehearsal letters take the same primes. This supersedes the consecutive display numbering previously used for Tallis, and extends D-017.

**Consequence:** The renderer derives display labels from `repeatOf` provenance (or an explicit `sourceNumber`), without editing saved scores. Internal measure `number` values remain unique and consecutive.

## D-029 — Generated front covers

**Decision:** Generate the front cover from the score's `.acn-layout.json` `cover` settings (text and one color), reproducing the user's PowerPoint cover template instead of composing each cover by hand.

**Consequence:** The full PDF starts with the cover page, followed by the music; the cover is also written as a standalone SVG/PDF. Generic defaults live in `default-layout.json`; personal text stays in the score layout. The flourish is a bundled indexed PNG recolored by palette. Cover fonts come from the user's installed fonts and are embedded in the PDF, not committed. Geometry is provisional.

## D-030 — Liturgical dates on covers

**Status:** Superseded by D-034 (1928 Prayer Book seasons).

**Decision:** Cover dates are calculated, in the user's style after the 1979 Book of Common Prayer seasons. Weeks begin on Sunday; "the Nth Week after Epiphany/Pentecost" begins on the Nth Sunday after it; the weeks before Ash Wednesday and Advent are the "Last Week after …"; Ash Wednesday is "the first day of Lent". Easter uses the Gregorian computus.

**Consequence:** These rules reproduce every dated example cover from its save date. The Thou Art Holy cover's "Seventeenth Week after Trinity" matches the 17th week after **Pentecost** (the 16th after Trinity), so counting is from Pentecost. Names for Advent, the Twelve Days of Christmas, Epiphany, Holy Week, Easter, Ascension, Pentecost week, and Trinity Sunday are provisional until the user confirms them. `{date}` defaults to the day of rendering; a fixed `date` keeps a cover stable.

## D-031 — Clef chart and copyright notice at the end of the score

**Decision:** End each rendered score with the reference PDF's clef-comparison chart and copyright notice, including the ACN logotype. With a front cover, it fills the back cover (an unnumbered final page after an even page, inserting a blank page if needed). Without a cover, place it at the foot of the last page if there is room, or on the otherwise-blank even page after an odd last page; omit it otherwise. Use the score's color settings and the current year.

**Consequence:** The logotype and acorn are the user's high-resolution originals (`assets/cover/`), and the CC badge is a raster extracted from the reference PDF; the music and clefs remain vector. The notice text matches the reference, including its repeated license sentence, pending the user's review. Geometry is provisional.

## D-032 — Traditional multi-measure rests for long tacets

**Decision:** At the user's request, No Small Wonder's 18 tacet opening measures use one traditional multi-measure rest symbol (a thick bar with "18" above) rather than 18 condensed capsules.

**Consequence:** Implemented as the common score-wide setting `multiMeasureRests` (default off, so Star Carol's confirmed per-measure capsules are unchanged). It merges runs of condensed whole-measure rests, keeps original measure numbering, and breaks runs at rehearsal marks, repeats, and special barlines.

## D-033 — Word baselines split for wide spreads and staff breaks

**Decision:** Syllables of one word share a baseline only within a staff, and only while no syllable is more than a minor third above the word's lowest. Higher syllables take their own height; a word broken across staffs is aligned separately on each staff.

**Reason:** User review of No Small Wonder (mm. 22, 26, 36, 38): lyrics far below their own dots were hard to read. Supersedes the cross-system part of the earlier word-baseline rule (Tallis 15–16). The 3-semitone threshold is provisional.

## D-034 — Cover dates follow the 1928 Prayer Book seasons

**Decision:** Express cover dates with the seasons of the 1928 (American) Book of Common Prayer, which groups its Collects under ADVENT SEASON, CHRISTMASTIDE, EPIPHANY SEASON, PRE-LENTEN SEASON, LENTEN SEASON, PASSIONTIDE, EASTERTIDE, ASCENSIONTIDE, WHITSUNTIDE, and TRINITY SEASON (Society of Archbishop Justus transcription). Seasons use "-tide" names (Epiphanytide, Trinitytide); Advent, Pre-Lent, and Lent keep their plain names. Sundays use the book's names ("the Twenty-Fourth Sunday after Trinity", "Septuagesima Sunday", "the Sunday next before Advent").

**Consequence:** Supersedes D-030's 1979 seasons. Weeks still begin on Sunday: "the Nth Week of Trinitytide" begins on the Nth Sunday after Trinity, and the week before Advent is "the Last Week of Trinitytide". Advent Sunday is the nearest Sunday to St. Andrew (30 November). "On the first day of Lent" is kept for Ash Wednesday. The wording of the plain-named seasons, Passiontide weekdays, Ascensiontide weekdays, and the week of Trinity Sunday is provisional. Full rules, sources, and phrase tables: `docs/LITURGICAL-DATES.md`.

## D-035 — Bogoroditse Devo re-transcribed from the original rehearsal score

**Decision:** The user supplied the original rehearsal score (two-page scan with handwritten phonetic underlay). It replaces the earlier draft made from a downloaded MuseScore-engraved edition. At the user's direction: phonetic underlay as handwritten; title *Bogoroditse Devo*; cover color #1E4D9B; eighth-note ACN beats; tempo and other markings translated to English; the red handwritten "2nds → ALTOS" note in mm. 14–20 ignored. Both Tenors share one pitch grid and divide only where the printed Tenor staff divides (m. 20 beat 6 – m. 25).

**Consequence:** The earlier English and Church Slavonic drafts were archived, not deleted, under `acn-scores/Rachmaninoff - Bogoroditse Devo/Archive/`. Two common layout fixes came from review: hairpins ending at a system break no longer claim the next system's dynamic, and rehearsal letters rise above dynamics raised into their row (see ACN-SPEC, hairpin and direction placement).

## D-036 — Bogoroditse Devo layout review: two pages, lower arcs and hairpins

**Decision:** At the user's request, the score fits on two music pages: at most four measures per system, `capsuleEndPadding` 5 and `beatSpacing` 16 (later 15, D-037) as score-wide overrides. Breaks fall at 1–3, 4–7, 8–11, 12–15, 16–19 | 20–22, 23–24, 25–28. The requested 23–25 grouping cannot coexist with 1–3 under score-wide settings. Common rules adopted from review: arcs peak low over a higher inner note; marks clear an arc's actual height over their span; a hairpin's dynamic is not lifted into a rehearsal letter or tempo text (otherwise unchanged); paired hairpins take their lowest common clear height; a dynamic moves right off a measure number; twelve-beat subdivision lines are dotted.

**Consequence:** See ACN-SPEC (hairpin placement, arcs, measure numbers, twelve-beat subdivision). No Small Wonder m. 43 is unchanged by the user's choice.

## D-037 — Lyric alignment by capsule; smoother apex arcs; wedge-based hairpin clearance

**Decision:** From the user's second Bogoroditse Devo review:
- A syllable is centered under its first dot only when that dot is a capsule by itself. Two-dot syllables stay centered under their pair (counted within the measure). Otherwise the text's left edge aligns with the first dot's left edge.
- A syllable on beat 7 of a twelve-beat measure clears the dotted line.
- A midway hyphen that would sit on a capsule drops to the lower baseline.
- Apex arcs are two smooth curves with curvature matched at the peak, slightly higher. A near end falls gently and may stay above its note.
- Hairpins clear arcs by their wedge, with clearance growing with the opening.
- A single dynamic higher than its hairpin no longer lifts it.
- A hairpin chained to one joined with a dynamic comes level with it.

**Consequence:** This supersedes the "centered under the first dot" rule from *If Ye Love Me* m. 1: there "If" (three dots) now starts at its dot. One-dot syllables inside shared capsules (Tallis "keep my", Star Carol "Beth-le") also start at their dots. Bogoroditse Devo uses `beatSpacing` 15 so that page 2 keeps the 20–22 | 23–24 | 25–28 breaks.

## D-038 — Soloist cues in traditional notation above the ACN staff

**Decision:** For O Holy Night (Clydesdale), show the soloist's line before tenor entrances in traditional notation on a very small stave above the tenor's ACN staff (user). Start with one 26-measure rest; mm. 27–30 show tenor rest capsules with the soloist above; mm. 31–33 show only the tenor. One ACN dot is an eighth note.

**Consequence:** New semantic `part.cues` (spelled pitches, traditional durations, lyrics, ties/slurs) and a common cue engraver (`src/cue-layout.ts`, glyphs from Noto Music in `src/cue-glyphs.ts`). Cued measures are never condensed. The cover's `otherParts` line now appears when a score has cues. The same "cue only the rest measures leading into an entrance" pattern was applied to the score's later entrances, pending review. Geometry is provisional.

**Later review (user):** Soloist staves are gray. The clef appears only on page 1. Key signatures are not drawn; accidentals replace them (approved from the assistant's recommendation). Page 1's three staves are spread apart, with extra bottom margin. Cued rests never connect to sung capsules (mm. 38, 41). Mm. 50–54 are labeled “Women”, not “Soloist”.

**As the Dark Awaits the Dawn (user):** mm. 1–10 show only the Soprano/Alto line, with no ACN staves; the ACN index precedes m. 11. Implemented as the score-wide setting `openingCuesAlone`, so the choice of measures stays in `part.cues` and no measure-specific layout is needed.

## D-039 — Leaps of a minor third split a word's lyric baseline

**Decision:** A syllable exactly a minor third above its word's lowest syllable also takes its own height when it is reached by a leap of a minor third or more between neighboring syllables, rather than stepwise (user, Star Carol m. 6: "Beth-lee" on G3 rises above "hem," on E3). Syllables more than a minor third above the lowest still always split (D-033).

**Consequence:** Tallis mm. 18–19 "for-ev-er" (A3–B3–C4, stepwise) keeps one baseline. A two-syllable word with a direct minor-third leap (e.g. A3–C4) now splits. The threshold remains provisional.

## D-040 — White syllable dividers at four-beat groups; a slur through a tie replaces the tie arc

**Decision:** From the user's Star Carol review: in m. 70, "Ma" (beats 1–4) and "ry!" (beats 5–8) on one D capsule are separated by a white vertical line. Common rule (user's choice): a same-pitch syllable of the same word that begins on a four-beat group boundary gets a white divider, like rest beat groups; other same-word syllable changes keep only their small gap. Every "Ma-ry" is slurred over the whole word; in m. 70 the slur runs through the tie into m. 71, and a slur ending on a tie's last note replaces the tie arc so one arc covers the word.

**Consequence:** Star Carol mm. 67 and 70 get white dividers. The slurs are semantic score edits (`part.spans`); the tie is kept in the data. Tie arcs not ending where an enclosing slur ends are unchanged.

**Later (user, Star Carol m. 6′):** "glo-ry," is slurred over the whole word, from the tied "glo" through "ry,". The tie-arc rule now covers a slur sharing either the tie's first or last note.

## D-041 — Bass-clef cues, chord cues, clefs when they change, and a lead-in rest

**Decision:** For Go Where I Send Thee (André Thomas, tenor), the user chose:
- eighth-note ACN beats (4/4 and 2/2 = 8 dots, 4/2 = 16);
- a traditional multi-measure rest for the tacet mm. 1–15, a full rest in m. 16, then the Bass on a small traditional stave (mm. 17–18);
- a cue stave's clef is shown when it changes (first cue stave, then whenever the clef differs from the cue stave before);
- the divided Sopranos and the Altos in mm. 59–60, singing the same rhythm together, as one Soprano & Alto stave of chords.

**Consequence:** Cues may now be `clef: "bass"`, and cue events may carry `chord` pitches. The common renderer draws chords with one stem, stacked accidentals and a tie per held pitch. The clef rule leaves O Holy Night and As the Dark Awaits the Dawn unchanged (all cues there are treble). The full m. 16 is the new score-wide setting `cueLeadInRests` (default 0, so O Holy Night's confirmed 26-bar rest still runs up to its cue). A rendering fix came from this score: a dynamic moved off a measure number no longer lands on expression text placed beside it (m. 75 “sub. p” / “cresc.”). The Baritone Solo is not cued. Open questions are in the piece's `review.json`.
