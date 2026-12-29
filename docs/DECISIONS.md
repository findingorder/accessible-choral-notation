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

**Later (user, Rutter Gloria):** mm. 1–40 are one traditional tacet bar (“40”), even though rehearsal 1 falls at m. 21. Common rule: a rehearsal mark does not split the opening run of rests before the first sung note; later runs still split at rehearsal marks. Gloria uses `multiMeasureRests: true` score-wide (user's choice), so its later long rests are also multi-measure rests.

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

## D-039 — Explicit system breaks; Gloria cues

**Decision:** At the user's request, Rutter Gloria starts a new stave at m. 193 ("All voices"). The user chose to allow explicit breaks rather than a common rule: a measure may carry the semantic flag `newSystem: true`, like a MuseScore system break. It is the only measure-specific layout field and is used only where the user asks.

**Consequence:** AGENTS.md now names this exception. Packing stops before a `newSystem` measure; `musicMeasuresBelowFit`, the lone-final-measure rule, and multi-measure rests respect the break. Gloria also gained cue staves (Soprano mm. 105–111 and 129–149; Altos and Basses mm. 185–192, printed alto pitch), and cue slurs now clear the stems and beams beneath them (Gloria mm. 186–188).

## D-040 — Half-height rest staves under cues

**Decision:** At the user's request, an ACN staff below a cue stave whose measures are all rests is drawn at 50% of its usual height (Rutter Gloria mm. 185–192).

**Consequence:** Each system has a vertical scale (1 or 0.5). It applies to pitch rows, barlines, rest dots and the system's height, so later staves move up. Dot and capsule sizes are unchanged; positions scale about a capsule's top edge, so it touches the same pitch line as on a full staff (user: the G3 rest's top at the G+3 line, as in m. 193). A staff carrying the pitch index is never compacted (implementation choice, since the index needs full rows). Two existing cue tests now use sung tenor measures to keep testing full-height cued staves.

## D-041 — Bass-clef cue staves

**Decision:** At the user's request, Rutter Gloria shows the basses at rehearsal 10 (mm. 203–206) on a bass-clef cue stave, with the last lyric ending in an ellipsis ("o, ...") because the cue stops mid-phrase.

**Consequence:** `Cue.clef` may be `"bass"`; the engraver positions notes from the G2 bottom line and draws the F clef. The clef-only-on-the-first-cue-stave rule gains an implementation-choice exception: a stave whose clef differs from the previous cue stave's shows its clef. The ellipsis is lyric text, not a rendering rule.

## D-042 — No condensed single rest measures in Gloria

**Decision:** The user does not want any "× 3" rest measures in Rutter Gloria; each rest measure is drawn as a capsule with its three dots.

**Consequence:** New `condenseRests` value `"multi"`: no rest measure is condensed to one dot and a count, but runs of three or more whole-measure rests anywhere still form multi-measure rests with `multiMeasureRests: true`. Gloria's layout uses it. `"opening"` and `"all"` are unchanged.

## D-043 — Accents

**Decision:** At the user's request, the three sung notes of Rutter Gloria mm. 219 and 221 carry the traditional ">" accent, as in the original.

**Consequence:** New semantic flag `accent: true` on sung events, validated as a boolean. Rendered as a ">" just above the capsule over the note's first dot; a dynamic on that note rises above it. Geometry is provisional, and clearance against arcs and hairpins is not yet handled. Gloria encodes accents only where requested (`>` in its token format).

## D-044 — Singer's text stays beneath a cue

**Decision:** At the user's request, Rutter Gloria m. 205's "poco a poco cresc." sits just above the ACN staff's top line, between it and the bass cue, instead of above the cue.

**Consequence:** Common rule: in a cued measure, the singer's expression and tempo words stay beneath the cue; the cue (with everything lifted above it) rises by one text row, plus the rehearsal-box lift when that measure has a rehearsal letter. Rehearsal letters, measure numbers, dynamics, hairpins and arcs still move above the cue. O Holy Night m. 27 "Begin Build" now also sits beneath its cue; its PDF has not been re-rendered.

## D-045 — Gloria tenor divisi with cues and multi-measure rests

**Decision:** At the user's request, Rutter Gloria shows Tenor 1 and Tenor 2 on one staff in mm. 224–227 and 231–232 (the measures where the printed tenor line divides), using the existing shared-grid divisi rendering.

**Consequence:** The score now has two voices: Tenor 1 (upper notes) as the primary voice, and Tenor 2 (the earlier lower-note reading) as an additional voice, identical elsewhere. The ban on cues with additional voices is lifted. Multi-measure rests now work in divisi scores, merging only measures where every voice rests. Other divided passages (mm. 252–254) remain single-voice (lower note) until requested.

## D-046 — Second system below a pitch index with a rehearsal letter moves down

**Decision:** The user asked for the staff starting at Rutter Gloria m. 227 to move down: first so that *ff*, [11] and "227" don't cover its first note (F4), then so that [11] sits beside the *ff* rather than pushed up above it, and finally so that "227" and [11] sit the same distance above the top line as on any other staff.

**Consequence:** These are common rules. On a page with a pitch index:
- When the second system's first measure has a rehearsal letter, the system moves down until its opening marks need no lowering under the index time signature, so they keep their usual places.
- A rehearsal box there steps right past a dynamic in its row instead of rising, so it can't rise back over the time signature.
- Without a rehearsal letter, the Star Carol m. 6 lowering stays. The system moves down only if the lowered marks would cover the first note.
- The lowering pass also catches a mark that straddles the previous staff's bottom line.

Among the existing scores, Gloria page 5 (m. 227) and Tallis If Ye Love Me page 1 (m. 5, [A]) change. Star Carol is unchanged.

## D-047 — Dynamic modifier words

**Decision:** The user asked that Rutter Gloria m. 221's "più" move right and down to sit next to the measure number, with the *f* moved down and a little right to make room. The user then confirmed the style: "più f" stays together and is entirely in the same bold italic as any other dynamic.

**Consequence:** Common rule: a dynamic whose text has a modifier word before its letters ("più f", "sub. p") draws the word in the same bold italic as the letters, just before them. The backing square is sized to the letters alone, so the letters keep the usual dynamic height. The previous square, sized to the whole text, lifted "più f" well above the staff. At a system start, the word and letters move together beside the measure number. Bracketed dynamics ("(f)") are unchanged. Affected: Gloria mm. 221 and 249. Go Where I Send Thee m. 75 ("sub. p") follows the same rule. (Its layout file did not load until the merge with origin/main brought in `cueLeadInRests`.)

## D-048 — Tempo and expression text keeps one height beside a rehearsal letter

**Decision:** The user asked that "poco rall." (Rutter Gloria m. 244) and "a tempo" (m. 245, beside [12]) sit exactly the same distance above the top line as each other and as every other tempo marking in the score.

**Consequence:** Common rule: in the row a rehearsal letter shares with tempo/expression text, only the letter's frame is lifted to clear the staff. The text keeps the usual height and no longer shares the letter's baseline. This replaces the earlier common-baseline rule (Star Carol A, "Refrain – all voices", is now 4 units lower). The opening tempo word printed above the page-1 pitch index (Gloria "Allegro vivace", Star Carol "Brightly") is a separate placement and is unchanged.

## D-049 — Words qualifying a hairpin

**Decision:** The user pointed out the missing "molto" above the crescendo hairpin in Rutter Gloria mm. 254–255.

**Consequence:** Hairpins gain an optional `text` in the score model, validated as a non-empty string. The renderer centers it in plain italic just above the wedge of the hairpin's first system, with a white backing. It is placed after every pass that moves wedges, so it follows them. Gloria's `reading.py` HAIRPINS tuples accept an optional sixth element for it.

## D-050 — Chained arcs sit side by side

**Decision:** The user asked that the ties in Rutter Gloria mm. 255 to the end be shortened so they appear side by side, not staggered.

**Consequence:** Common rule: an arc ending on a note that the next same-side arc starts from stops 3 units before that note's middle, and the next arc starts 3 units after it. They no longer overlap, so they stay on one row. Unchained arcs still span from the first dot to the last dot. Among existing scores, only Gloria changes: mm. 45–47 and mm. 255–261.

## D-051 — Section titles and restarted numbering (Rutter Gloria Finale)

**Decision:** The user asked for the Gloria's abridged ending to follow movement I. Movement I mm. 261–270 stay as they were. Then a new system carries the subtitle "Finale". It starts at printed bar 155 (rehearsal [32] Più mosso), with a traditional tacet through bar 162. ACN begins at bar 163 and runs through rehearsal [35] Più mosso, followed by a final tacet to the end at bar 265. The "Ah" chords are shown as Tenor 1 + Tenor 2 divisi for now; the user will revise some of them.

**Consequence:** Measures gain an optional `section` title, validated as a one-line non-empty string. A section measure begins a new system with a centered bold title above it. Displayed numbering restarts from its `sourceNumber`, so the Finale shows the printed bar numbers 155–265. ACN `number` stays unique and increasing (269–379 in Gloria). Multi-measure rests do not cross a section. The user then asked that mm. 261–268 not be stretched to the full width, so the last system before a section keeps its natural width, like a final system.

## D-052 — Narrower multi-measure rests

**Decision:** The user asked to squeeze the page before mm. 261–262 so they would not start a new page, and said the tacet measures could be much narrower.

**Consequence:** Common rule: a multi-measure rest bar is 60 units long instead of 120. Gloria reflows. The opening 40-bar tacet and every later rest bar are narrower, and mm. 261–262 now end the m. 255 staff in the middle of page 6. The `NEW_SYSTEM` break at m. 261, added in D-051, was removed. A rest whose rehearsal letter and text would run into a dynamic opening the next measure on its staff widens just enough to clear it (Finale m. 155). O Holy Night and No Small Wonder keep their staff breaks; only their rest bars are narrower. The user then asked that every multi-measure rest sit on the A+ row, centered vertically, instead of on the preceding sung note's row. Its end strokes were then shortened from two capsule heights to 1.4, 70% of the original (user); the count stays where it was.

## D-053 — No lone measure before a forced break; fuller pages spread out

**Decision:** The user objected to m. 192 standing alone on a staff before the m. 193 break. They asked for m. 177 to be squeezed onto the previous page so that the 7-bar rest through m. 192 share one staff. They then asked that pages which cannot hold another staff spread their staves instead of leaving blank space at the bottom.

**Consequence:** Two common rules.
- Before a `newSystem` or section measure, a lone remaining measure is avoided by moving the next staff's first measure back onto the previous staff, which may squeeze its measures up to 10%. A rest bar's widening only removes a measure when the widening itself overfills a staff.
- The sparse-page rule now applies to any page before the last with fewer than `systems` staves, not just pages of three or fewer.

Effects:
- Gloria loses a staff. Page 5 again opens at m. 221, with [11] at m. 227 on its second staff. Page 6 opens with the Finale, and the music ends on page 7.
- Gloria pages 1–3, As the Dark Awaits the Dawn page 2 and O Holy Night page 3 spread their staves.
- No other score's pagination changes.

## D-054 — Multi-measure rests as soft breaks; measure numbers beneath cues

**Decision:** The user asked for page 3's first staff to be squeezed, especially the rest measures 138–140, to take m. 142. Then m. 149 could join the second staff and the 11-bar rest could start the third. They also asked that measure numbers over cued measures stay directly above the ACN staff. Where a number meets a cue word, the first cue note and word move right (for example "Lau-" at m. 129), without adding space between the cue and the ACN staff.

**Consequence:** Common rules:
- The lone-measure rule of D-053 also treats a multi-measure rest as a break.
- When a staff must be squeezed, its whole-measure rests give up width first.
- Measure numbers are no longer lifted above cues. A cue that opens a staff starts its first word right of the number.

A general squeeze of rest measures during packing was tried and rejected: even at 5% it reflowed page 2. Effects:
- Gloria page 3 now has the staves 136–142, 143–149 and 150 (the 11-bar rest)–167.
- In the Finale, [33] m. 179, [34] m. 203 and [35] m. 220 now begin staves.
- O Holy Night and No Small Wonder keep their staff breaks.

## D-055 — Nothing of the ACN staff above a cue

**Decision:** The user asked that the *f* at Rutter Gloria m. 131 move into m. 130, just left of the sung "Lau" note, and that the m. 133 slur go below its capsule. In general nothing from the ACN staff should float above the cue stave.

**Consequence:** Common rules for cued measures:
- A dynamic on a note sits just left of that note's capsule, level with it, but only when its usual place above the note would meet the cue. The user pointed out that m. 141 *mf* has room above its note.
- Ties and slurs touching a cued measure curve below the capsules. They use the lower-arc mechanism; only divisi scores feed it back into lyric placement so far.

Gloria m. 131 and the ties at mm. 132–137 change. Boxed rehearsal numbers ([5], [7], [9], [10]) may stay above the cue (user). At the user's request they sit a little farther above the cue's top line than their usual distance above an ACN staff (6 units more), and step right of the cue's part name. No other score has marks over a cue.

## D-056 — Rests after a multi-measure rest

**Decision:** The user asked that the rest capsule after the 7-bar rest at Gloria m. 178 (mm. 185–192) sit on the multi-measure rest's A+ row. Of the other places where this would apply, they chose mm. 105–107 but not mm. 129–130, because those begin a new staff. Layout rules stay common to all scores. Other scores are simply not re-rendered until the user goes back to edit them (user).

**Consequence:** Common rule: whole-measure rests after a multi-measure rest take its A+ row until singing resumes. Any of them that land on a later staff go back to the last sung note's row after pagination. Partial-measure rests are unaffected. O Holy Night mm. 27–29 also follow this rule when that score is next rendered.

## D-057 — Arcs hug the notes over shorter arcs; hairpins meet slightly higher dynamics

**Decision:** The user asked for the large slur in Rutter Gloria mm. 194–196 to sit closer to the notes. They also pointed out the missing diminuendo over "am." in m. 199, and asked that it be level with the *mp* it points to.

**Consequence:** Common rules:
- An arc that must clear a shorter arc rises only as far as its own curve meets that arc's curve. Before, it rose as if its whole span were as low as its lowest end. This changed one arc on Gloria page 4, two in the Finale (mm. 199–201), and two in Star Carol.
- A hairpin rises level with a dynamic at its end that stands up to 12 units higher, unless it pairs with a neighboring hairpin. Bogoroditse Devo m. 12's *pp*, raised far over a slur, still leaves its hairpin low.

Affected hairpins: Gloria mm. 199, 211, 250–251 and 254; No Small Wonder page 2; Bogoroditse Devo page 2 (two hairpins). Only the Gloria was re-rendered. Gloria's `reading.py` gains the m. 199 diminuendo. This answers the earlier numbering question by following the printed numbers within the new section. Gloria's `reading.py` adds `NEW_SYSTEM` m261 so that the end of movement I keeps its earlier staff breaks.

## D-058 — Leaps of a minor third split a word's lyric baseline

**Decision:** A syllable exactly a minor third above its word's lowest syllable also takes its own height when it is reached by a leap of a minor third or more between neighboring syllables, rather than stepwise (user, Star Carol m. 6: "Beth-lee" on G3 rises above "hem," on E3). Syllables more than a minor third above the lowest still always split (D-033).

**Consequence:** Tallis mm. 18–19 "for-ev-er" (A3–B3–C4, stepwise) keeps one baseline. A two-syllable word with a direct minor-third leap (e.g. A3–C4) now splits. The threshold remains provisional.

## D-059 — White syllable dividers at four-beat groups; a slur through a tie replaces the tie arc

**Decision:** From the user's Star Carol review: in m. 70, "Ma" (beats 1–4) and "ry!" (beats 5–8) on one D capsule are separated by a white vertical line. Common rule (user's choice): a same-pitch syllable of the same word that begins on a four-beat group boundary gets a white divider, like rest beat groups; other same-word syllable changes keep only their small gap. Every "Ma-ry" is slurred over the whole word; in m. 70 the slur runs through the tie into m. 71, and a slur ending on a tie's last note replaces the tie arc so one arc covers the word.

**Consequence:** Star Carol mm. 67 and 70 get white dividers. The slurs are semantic score edits (`part.spans`); the tie is kept in the data. Tie arcs not ending where an enclosing slur ends are unchanged.

**Later (user, Star Carol m. 6′):** "glo-ry," is slurred over the whole word, from the tied "glo" through "ry,". The tie-arc rule now covers a slur sharing either the tie's first or last note.

## D-060 — Bass-clef cues, chord cues, clefs when they change, and a lead-in rest

**Decision:** For Go Where I Send Thee (André Thomas, tenor), the user chose:
- eighth-note ACN beats (4/4 and 2/2 = 8 dots, 4/2 = 16);
- a traditional multi-measure rest for the tacet mm. 1–15, a full rest in m. 16, then the Bass on a small traditional stave (mm. 17–18);
- a cue stave's clef is shown when it changes (first cue stave, then whenever the clef differs from the cue stave before);
- the divided Sopranos and the Altos in mm. 59–60, singing the same rhythm together, as one Soprano & Alto stave of chords.

**Consequence:** Cues may now be `clef: "bass"`, and cue events may carry `chord` pitches. The common renderer draws chords with one stem, stacked accidentals and a tie per held pitch. The clef rule leaves O Holy Night and As the Dark Awaits the Dawn unchanged (all cues there are treble). The full m. 16 is the new score-wide setting `cueLeadInRests` (default 0, so O Holy Night's confirmed 26-bar rest still runs up to its cue). A rendering fix came from this score: a dynamic moved off a measure number no longer lands on expression text placed beside it (m. 75 “sub. p” / “cresc.”). The Baritone Solo is not cued. Open questions are in the piece's `review.json`.

## D-061 — Staccato

**Decision:** The user asked what the dots over Go Where I Send Thee m. 35 "the door" mean (staccato) and chose to show them as a small dot above the note's capsule.

**Consequence:** New semantic flag `staccato: true` on sung events, validated as a boolean. Rendered as a small black dot just above the capsule, centered over the note's dots (the user asked for it halfway between the two dots of a quarter note); with an accent, the dot sits below the ">". A dynamic on the note rises above both. Go Where I Send Thee encodes the printed tenor staccatos in mm. 35, 39, 48, 52, 53 and 56. Tenuto remains unencoded. No other score has staccatos.

## D-062 — Quarter-note beats in Go Where I Send Thee; modifier words clear arcs; `dotGap`

**Decision:** The user found the 4/2 measures from m. 41 far too wide and, after a trial at 85% scale with tighter spacing, chose one ACN beat per quarter note instead (four dots in 4/4 and 2/2, eight in 4/2). This replaces the eighth-note beat of D-060.

**Consequence:** The score's `transcription.beatUnit` is 1/4; eighth notes are half dots. Its layout keeps full size with `beatSpacing: 14`, which fits the music on four pages (mm. 78–80 end page 4 instead of standing alone on page 5). Two common changes came out of the trial: a dynamic's modifier word ("sub. p") now clears an arc together with its letters, so it rises above a slur ending under it (m. 75 after the m. 74 slur); and a new score-wide setting `dotGap` (default 6) sets the smallest edge-to-edge gap between beat dots. No score overrides `dotGap`.

## D-063 — Dots follow the beats; every half dot mates within its beat

**Decision:** The user asked for Go Where I Send Thee m. 19 ("One for the lit-tle bit-ty": eighth, syncopated quarter, six eighths) to be drawn so every eighth note has a mate: "One" flat side right, "for" as two half dots with flat sides facing out, "the" flat side left, and so forth.

**Consequence:** Common rule: an event's dots are cut at beat boundaries, so a note starting on a half beat begins with a half dot (and one ending on a half beat ends with one), with full dots for the whole beats between. Half dots pair only with the other half of their own beat. Among existing scores only Rutter Gloria Finale mm. 194–198 (6/8 dotted quarters after a beat-and-a-half) are also affected; Gloria was not re-rendered (its approved PDF stands until the user returns to it).

## D-064 — White dividers in held notes at four-beat groups

**Decision:** The user asked for a white vertical line in the capsule between each set of four dots in Go Where I Send Thee mm. 42 and 50 ("door!", eight beats in 4/2).

**Consequence:** Common rule, matching the existing rest dividers: in a measure whose beat count is a multiple of four, a sung note crossing a four-beat group boundary (or a same-pitch continuation without a new syllable) gets a white divider there. Compound meters are excluded, since their beats group in threes. In Go Where I Send Thee this also marks mm. 58, 66, 73 and 77–79. When next rendered, Star Carol (mm. 49, 50, 54), Bogoroditse Devo (mm. 10, 14–18, 27, 28) and O Holy Night (mm. 32, 33, 46, 47, 78, 81, 83) gain dividers too; they were not re-rendered.

## D-065 — Tenuto

**Decision:** The user asked what the dash over Go Where I Send Thee m. 48 "don't" is (a tenuto) and asked to add tenutos to ACN, centered over the capsule and a little larger than in the original, like the staccato marks.

**Consequence:** New semantic flag `tenuto: true` on sung events, validated as a boolean. Rendered as a short black line (12 × 1.8 units) centered over the note's dots, its center as high above the capsule as a staccato dot's center (the user raised it to match). Articulations stack upward: staccato, tenuto, accent; a dynamic on the note rises above them. Go Where I Send Thee encodes the two printed tenor tenutos, m. 48 "don't" and m. 53 "for". No other score has tenutos.

## D-066 — Fall

**Decision:** The user asked for the squiggly fall on "I" in Go Where I Send Thee m. 51 to be drawn as a line descending for the full duration of the capsule, with the lyric lowered to make room.

**Consequence:** New semantic flag `fall: true` on sung events, validated as a boolean. Rendered as a filled wavy line beneath the capsule from the note's first dot to its last, descending 14 units. That note's lyric position moves down to clear it; word baselines then follow the usual rules. Go Where I Send Thee encodes the falls in m. 51 and the identical m. 55. No other score has falls.

## D-067 — Fermata centers over its held note

**Decision:** Refines D-022. The user asked for the fermata in Go Where I Send Thee m. 79 to be centered over the entire 8-beat breve. That capsule begins with the same-pitch notes of m. 78, so centering on the whole capsule put the mark near the m. 79 barline. A fermata now centers over the held note's own stretch of its capsule: from the capsule edge (or the held note's first dot) to its last dot (or the capsule edge). A note alone in its capsule is unaffected. Fermatas over rests keep their rule.

**Consequence:** Of the current scores only Go Where I Send Thee m. 79 changes (checked by rendering every score's layout before and after).


## D-068 — Enclosed high syllables keep the word baseline

**Decision:** Refines D-033 and D-058. A run of syllables that would rise above its word's baseline stays on the shared baseline when lower syllables enclose it on both sides, so it touches neither end of the word. Raised syllables at the start or end of a word still take their own height.

**Reason:** User, Bogoroditse Devo m. 20 "RAH-du-i-sya": "i" on E4, a major third above "du" on C4 and followed by "sya" on D4, rose alone and broke the word. The user asked for every syllable to stay level with "du".

## D-069 — Text beside a dynamic shares its baseline

**Decision:** Tempo or expression text that moves right to clear a dynamic (ACN-SPEC §7) also moves up or down to the dynamic's baseline, unless that would put it on a note.

**Reason:** User, Bogoroditse Devo m. 21: "explosivo" beside *ff* sat lower than the dynamic's letters. Star Carol m. 11' ("lightly" beside *p*) follows the same rule.

## D-070 — One-off lyric raise

**Decision:** At the user's request, a lyric may carry `raise`, a number of pitch spaces by which that syllable moves up after automatic placement. Like `newSystem` (D-039), it is a one-off exception to score-wide layout, used only where the user asks.

**Reason:** User, Bogoroditse Devo m. 24: "spa" should sit about halfway between "KOH" and "SAH". The user chose a one-off over a general rule. AGENTS.md now names both exceptions.

## D-071 — Unstress mark

**Decision:** The user asked how to notate a de-emphasized syllable (Rutter Gloria m. 77, "vo-lun-TA-tis.") and asked to see the unstress mark in the score. New semantic flag `unstress: true` on sung events, validated as a boolean. It is drawn as a small black cup, open at the top (12 × 5 units, about a tenuto's width), centered over the note's dots. Articulations stack upward: staccato, tenuto, unstress, accent. Size and gap are provisional, pending the user's review.

**Consequence:** Gloria mm. 77 and 123 "tis." and mm. 169 and 177 "bi" carry the mark in both voices. No other score uses it.

## D-072 — Breath marks drawn as short caesuras

**Decision (user, 2026-12-13):** Every breath mark (`breathAfter`), including parenthesized ones, is drawn as a short caesura: a single black stroke slanting up to the right, in place of the large black comma of D-021. Placement and semantics are unchanged: it follows its capsule (or sits below a directly following rest), ends the capsule, reserves room, and sounds as a breath in MIDI.

**Consequence:** Only breath commas change; no other text is affected. Scores are re-rendered only when the user works on them (re-rendered: Bogoroditse Devo, O Holy Night, No Small Wonder; Manz and Tallis still show commas until next rendered).
