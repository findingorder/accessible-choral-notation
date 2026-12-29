# Accessible Choral Notation Specification

**Status:** Draft 0.1  
**Purpose:** Capture the notation rules precisely enough that software can render ACN deterministically from semantic score data.

This document intentionally separates **confirmed rules** from **observations and open questions**. A visual pattern in the reference score is not normative until its meaning has been confirmed by the notation's creator.

---

## 1. Scope

The first specification target is a **single monophonic choral part**.

Each ACN score contains one selected part. Multiple parts are not placed on the same staff; Tenor 1 and Tenor 2, for example, must have separate scores.

The reference implementation is the tenor part of Handel's *But Thanks Be to God*, stored at:

`reference/But Thanks Be to God.pdf`

The initial software need not support the full universe of traditional music notation. It should first support the musical constructs actually needed to reproduce the reference score faithfully.

---

## 2. Core visual model

### 2.1 Pitch axis — confirmed

Vertical position represents pitch.

ACN uses a stable pitch map rather than requiring the reader to decode pitch through a traditional clef. The reference pages include pitch-name labels and landmark labels such as `Middle C` / octave-numbered C references.

### 2.2 Time axis — confirmed at the conceptual level

Horizontal position represents musical time.

Horizontal spacing may expand to accommodate lyrics; dot positions are therefore not required to follow strictly proportional time spacing. Reference example: PDF page 2, measure 26, “thanks be to”. The exact spacing algorithm remains to be specified.

### 2.3 Sound and silence — confirmed

- **Sung dots are black in the default Monochrome note mode, or pitch-colored in Pitch-based note mode.**
- **White dots are rests.**

This is a fundamental semantic distinction and should remain visually immediate.

### 2.4 Horizontal gray capsules — partially specified

#### Confirmed

- A horizontal gray capsule encloses one or more sequential notes at the same pitch.
- Capsules centered on pitch spaces reach the adjacent horizontal pitch lines with no white gap along their straight upper and lower edges.
- The capsule ends before the pitch changes. A new pitch starts a new capsule.
- Sung dots indicate sound; white dots indicate rests. Sung dots are black by default; optional pitch colors are specified below.
- Long rest sequences use vertical white lines to divide the capsule into beat groups, as described in section 4.
- Capsules may span across barlines; a measure boundary does not by itself require a new capsule.
- When a barline separates syllables of the same word within one capsule, center it between the adjacent dots so their distances from the barline are equal (Tallis measures 15–16, “for”/“ev”).
- Two-dot sung capsules crossing an ordinary barline on the same system should be compact when their lyrics permit. Avoid adding excess spacing from the adjoining measures; preserve the syllable gap, lyric/hyphen clearance, and centered barline. This is a general rule, illustrated by Tallis measures 15–16 and 28–29. The prototype tightens these pairs after system justification, leaving longer text the space it needs.
- When a capsule continues at the same pitch onto a new system (staff line), its outgoing segment extends all the way to the right edge of the measure at the end of the current system, with **square corners** at that edge.
- The incoming segment starts at the left edge of the first measure on the next system, also with **square corners** at that edge, and continues at the same pitch.
- Individual beat dots do not by themselves indicate a new articulation; a sustained note may contain multiple beat dots.
- Vertical lines must be distinguished by function: **measure bars** work as in traditional notation, **white internal dividers** group rest beats, and **dark gray internal lines** mark lyric word boundaries. The earlier generic break-indicator rule is withdrawn; do not interpret every vertical line as a measure bar or assign it an articulation or breath meaning.
- When a single-pitch capsule contains two lyric words, a **dark gray vertical line inside the capsule** marks where the word break occurs. Reference example: PDF page 3, **measure 56**, between “thanks” and “be”.
- Leave extra space on both sides of a gray word divider, as between “love” and “me” in Tallis measure 2. The renderer's provisional `wordDividerPadding` default adds 4 SVG units per side before system justification; this adds no musical time.
- Same-pitch notes within one word (a single capsule split by a hyphen) stay as compact as same-pitch notes split by a word divider. Their anchor dots are separated by half of each syllable's width plus the hyphen width and 5 SVG units of clearance on each side. The hyphen is centered between the two syllables. When rhythm rather than text sets the spacing, the extra dot gap is the same as for a word divider (`2 × wordDividerPadding`), not a full beat. The same hyphen clearance applies when the word crosses a barline. This is a general rule, illustrated by Star Carol measure 6 (“Beth-le-”) and measure 8 (“low-ly”).
- When a word boundary coincides with a measure boundary, the barline serves as the word separator: omit the additional gray divider and its extra padding. Example: “and”/“I” across Tallis measures 5–6. The same-pitch capsule remains connected through the barline.
- Adjacent centered words should have comparable readable spacing, as “keep”/“my” in Tallis measure 3 compared with “love”/“me” in measure 2. When reserving room within a capsule, use the neighboring half-word widths and count divider clearance only once.
- A **gap between sung dots within a single-pitch capsule** can indicate a boundary between syllables of the same word. This gap is **not a rest**. Reference example: PDF page 4, **measure 73**, between “Je” and “sus”. **Provisional sizing rule:** leave the space that one dot would occupy between the surrounding two dots, as though one dot position were omitted. This visual gap does not add a beat or rest.
- White dots retain their confirmed meaning of rest/silence; a capsule does not imply singing through them.
- When singing resumes at the same pitch after a rest within a capsule, it continues in that same capsule. One capsule can therefore contain sung sound, a rest, and more sung sound at the same pitch.
- A rest **at the end of a sung capsule** goes in its own **separate all-rest capsule**. A rest **inside a capsule, between sung portions at the same pitch**, stays in that capsule. This distinction qualifies the earlier half-beat note/rest example: sharing a capsule applies to an internal rest, not a trailing rest.
- **Exception (requested by user for O Holy Night mm. 38 and 41):** a rest that includes a measure cued with another part does not connect to the sung capsules before or after it, even at the same pitch. Extending this to every cued rest is the renderer's common rule. Rests without a cue are unchanged.
- In that sung–rest–sung sequence, the white rest dot alone indicates the interruption; no additional interruption mark is added before singing resumes.
- **All-rest capsules use the same vertical position as the previous sung capsule.** At the beginning of a score, before any sung capsule, they use the vertical position of the **first sung capsule**. This placement is for visual convenience only; the rests' vertical position has no pitch meaning.

#### Still to specify

- whether any conditions require a new capsule between sequential notes at the same pitch;
- how musical duration maps to capsule length;
- how full and half dots are arranged for durations spanning multiple beats or combining whole and half beats;
- how source-score ties and repeated notes are distinguished within capsules, and how melismas affect capsule and lyric layout;
- capsule/barline drawing order where they overlap, exact geometry of continuation edges, and whether the same system-continuation treatment applies across page boundaries.

---

## 3. Pitch grid

The reference score displays a continuous vertical pitch region with horizontal guide lines and labeled pitch references at the left edge of selected systems.

### Confirmed

- Pitch is read directly from vertical placement.
- The pitch grid is intended to avoid traditional clef-dependent decoding.
- The staff represents a 12-tone chromatic scale. Successive pitch positions (lines and spaces) represent successive semitones.
- Every successive semitone alternates between a line and a space. This mapping is identical in every octave:
  - **Spaces:** C+, D+, F, G, A, B.
  - **Lines:** C, D, E, F+, G+, A+.
- All chromatic pitches have their own positions; no accidental symbols are needed to alter a note's pitch.
- The same line/space pattern repeats in every octave: each pitch class retains its relative position within the octave's pattern, while higher octaves appear higher vertically.
- In **Standard** color mode, C ("do") is located on a **black horizontal staff line**, in every octave.
- In Standard mode, E is located on a **red horizontal staff line**, in every octave.
- In Standard mode, G+ is located on a **blue horizontal staff line**, in every octave.
- All other horizontal staff lines are **gray**.
- The black, red, and blue lines divide each 12-tone chromatic octave into three regular, predictable groups of four successive pitches:
  - **Black C line:** C, C+, D, D+.
  - **Red E line:** E, F, F+, G.
  - **Blue G+ line:** G+, A, A+, B.
- Each colored landmark line begins its four-pitch group; after the blue group, the pattern repeats at the next octave's black C line.
- The default tenor staff range is **C3 through G+4**, inclusive. Middle C is C4; G+4 is the next chromatic pitch above G4. Octave numbers here identify the range endpoints; exact guide-label formatting remains to be specified.
- The staff range can vary for different voices. Other voice defaults have not yet been specified.

### Line color modes — confirmed

- **Standard:** use the current line colors described above (default).
- **Monochrome:** change red and blue staff lines to black; retain the gray lines.
- **Pitch-based:** use C `#B22222`, E `#008000`, and G+ `#0000FF` in every octave, replacing the Standard black, red, and blue line colors respectively. Gray lines remain gray.
- The score-wide `lineColorMode` setting applies throughout the score and pitch index without changing pitch positions or other notation.

### Note color modes — confirmed

`noteColorMode` is independent of `lineColorMode` and applies score-wide. **Monochrome** is the default and retains black sung dots. **Pitch-based** applies the user's exact palette to full and half sung dots, repeating by pitch class in every octave. Rests remain white. Capsules use a lighter gray in Pitch-based note mode for better contrast (current rendering value `#d9d9d9`, versus `#bfbfbf` in Monochrome). Internal word dividers also lighten in Pitch-based note mode (current value `#999999`, versus `#666666` in Monochrome). Other notation retains its existing colors; time-signature beat-example dots have no pitch and remain black. Earlier black-dot examples describe Monochrome mode.

| ACN pitch | Color |
| --- | --- |
| C | `#B22222` |
| C+ | `#FF8000` |
| D | `#A38300` |
| D+ | `#89BC21` |
| E | `#008000` |
| F | `#008B8B` |
| F+ | `#20B2AA` |
| G | `#6495ED` |
| G+ | `#0000FF` |
| A | `#7F00FF` |
| A+ | `#BA55D3` |
| B | `#FF1493` |

When Pitch-based notes are combined with Monochrome lines, E and G+ staff lines use medium gray (`#999999`) instead of black, while C lines stay black. Standard and Pitch-based line palettes keep their assigned colors; light-gray lines and other notation are unchanged.

In Pitch-based note mode, each pitch-label oval in the pitch index uses its pitch color with white lettering. The C3 and Middle C boxes use the C color and white lettering too. Monochrome note mode retains white label backgrounds and dark text; the gray index panel and its geometry are unchanged.

### Pitch naming — confirmed

- ACN does not use the terms or symbols "sharp" or "flat" for pitch names.
- A `+` after a whole-letter pitch name denotes the next chromatic pitch above it. For example, `A+` is the next pitch after `A`.
- When the next chromatic pitch already has a whole-letter name, use that name. There is no `E+`, because `F` immediately follows `E`; likewise, `C` follows `B` without a `B+` name.
- The repeating ascending pitch-name sequence is **C, C+, D, D+, E, F, F+, G, G+, A, A+, B**, then C in the next octave.
- These names identify dedicated positions on the staff; `+` is part of the pitch name, not an accidental applied to a note.

### Note guide placement — confirmed

- The note guide is the gray block at the left end of a staff, showing the pitch names at their corresponding vertical positions.
- A **vertical black line** runs along the **left edge of the pitch index**.
- The **C3 label at the bottom left of the index** sits inside a **narrow rounded rectangle with a thin black border**. Exact dimensions, corner radius, and border thickness are provisional rendering settings.
- The **Middle C label** also uses a **narrow rounded rectangle**, fitted closely around its text. Exact dimensions remain provisional.
- Pitch-index page placement is configurable as **every page**, **even pages only**, or **odd pages only**, with odd pages as the default. Page parity uses one-based page numbers. On a selected page the index appears on the first system. This explicit setting supersedes the earlier blanket rule requiring an index on each standalone page or facing-page pair. Whether an index may also appear on later systems remains unspecified.

### Reference examples

- PDF page 2, first system: the left-hand pitch legend accompanies the tenor staff.
- PDF page 4: the tenor legend is repeated, and the comparison with traditional clefs shows a broader pitch region.

### To specify

1. How are line and space positions aligned with the centers of capsules and beat dots?
2. What is the physical spacing between adjacent semitone positions?
3. What exact color values should be used for the black, red, blue, and gray staff lines?
4. What thickness should the staff lines have?
5. Color modes and the Pitch-based palette are confirmed above; color-mode selection and staff-line thickness are configurable.
6. Which C pitches receive explicit labels such as `C3`, `Middle C`, etc.?
7. May the note guide also appear on later systems, and how is facing-page versus standalone-page layout selected?
8. Does the pitch map transpose visually for transposing music, or always show sounding/concert pitch?
9. What are the default ranges for other voices, and how is a range selected or changed?
10. How should pitches outside the selected staff range be displayed?

---

## 4. Rhythm and duration

### Confirmed

- Time progresses left to right.
- Sung and rest events are distinguished by black vs. white dots.

### Beat terminology and dot shapes — confirmed

- The transcriber chooses what duration in the source score counts as **one ACN beat**. This is a human judgment that depends on the score's note and lyric density, rather than a fixed mapping from conventional meter or note values.
- ACN describes durations in **beats**, rather than using conventional note-value names such as "quarter note" or "eighth note."
- A **whole beat** is represented by a full circular dot.
- A **half beat** is represented by a semicircular half dot.
- Half dots usually appear as **facing pairs**. This is a usual arrangement, not a requirement that every half dot have a partner.
- **A held note is divided at each four-beat group (confirmed, user, Go Where I Send Thee mm. 42 and 50).** In a simple meter whose measure has a multiple of four beats (e.g. 4/2 at a quarter-note beat), a sung note held across a four-beat group boundary, or continued there at the same pitch without a new syllable, shows a thin white vertical line in its capsule between the fourth and fifth dots, as rest groups already do. Compound meters (6/8, 12/8, 6/4) group their beats in threes and are excluded.
- **Dots follow the beats (confirmed, user, Go Where I Send Thee m. 19).** A note is split where it crosses a beat: each whole beat it covers is a full dot and each part of a beat a half dot. A note that starts halfway through a beat therefore begins with a half dot, which mates with the half dot before it in that beat. In m. 19 (eighth, quarter, six eighths, with a quarter-note beat) “One” has its flat side right, the quarter “for” is two half dots with flat sides facing out (left, then right), “the” faces left, and so on: every eighth has a mate. Two half dots face each other only within one beat. This replaces drawing such a quarter as one full dot off the beat.
- For an **unpaired half dot**, the flat side faces **left at the beginning of a capsule** and **right at the end of a capsule**. If it is the **only dot in the capsule**, or is **inside a capsule with full dots on both sides**, its flat side faces **up**.
- In a facing pair, the **flat edges face one another**.
- Two consecutive half-beat notes at different pitches still form a facing pair: the first half dot has its **flat edge facing right**, and the second has its **flat edge facing left**, even though they occupy different heights in separate capsules.
- A half-beat sung note followed by a half-beat rest also forms a facing pair: the black half dot has its **flat edge facing right**, followed by a white half dot with its **flat edge facing left**. Both dots sit inside the same gray capsule when the rest is internal to a same-pitch sung sequence. Under the subsequently clarified trailing-rest rule, a rest at the end of a sung capsule instead occupies a separate all-rest capsule.
- The reference score uses whole beats and half beats. Rules for other beat subdivisions have not yet been specified.
- Dot shape expresses duration; the established black/white distinction expresses singing versus rest.
- A single note sustained for **2½ ACN beats** is drawn as **two full black dots followed by one black half dot**, all inside one capsule. The final half dot has its **flat edge facing right**. This confirms this duration example; the general rules for other mixed whole-and-half-beat durations remain to be specified.

The general pairing rule remains unresolved. Unpaired half-dot orientation at capsule beginnings and ends, when alone, and inside a capsule with full dots on both sides is confirmed above. Facing-pair orientation across a pitch change is confirmed above.

### Time-signature display — confirmed

- ACN uses an example capsule instead of a numeric time signature.
- The example capsule appears below the gray note guide and shows the number of beats per measure.
- The time-signature example spans the width of the pitch index: its vertical end bars align exactly with the left and right edges of the index. The gray capsule is inset from both bars, leaving visible white space at each end (provisional inset: 4 SVG units).
- Its dots are centered as a group with slightly tighter spacing, without narrowing the capsule (provisional dot span: 90% of the available span after end padding).
- Reference example: PDF page 2, beneath the note guide for the first system.

Full dots represent whole beats using the transcriber's chosen beat unit. At every time-signature change, place a new time-signature capsule below the first measure with the new signature (see the “8 × ●” form below). Count beats from the meter, not the actual duration of an incomplete measure. Thus Rachmaninov starts with four dots below the first-page pitch index, then “6 × ●” below measure 20 and “4 × ●” below measure 26. Change markers are centered below their measures, clear of lyrics; extra vertical space is reserved when needed. Later pitch-index examples use the meter active at that index.

### Optional beat-count labels — confirmed

- The composer, arranger, or transcriber may optionally place beat numbers above individual beats in sequences that are hard to count.
- The numbers appear outside and above the capsules, aligned with the beats they identify.
- Reference example: PDF page 2, measure 29. The `3` and `7` are beat-count labels, not tuplet indications.
- In measure 29, the rest capsule runs from beat **3** through beat **7**. These labels mark its beginning and end to help singers count the tricky rhythm.

### Grouping long rest sequences — confirmed for the current example

- In a **full-measure rest with eight beats**, the capsule contains eight white rest dots and a **vertical white line between beats 4 and 5**, dividing them into two groups of four. Reference example: PDF page 2, **measure 37**. This internal divider groups rest beats; it is not a measure bar.
- In a long sequence of rest beats within an 8-beat measure, a vertical white line breaks the capsule between beats 4 and 5.
- For measures with more beats, the current rule places a vertical white divider between successive groups of four beats in a long rest sequence.
- Reference example: PDF page 2, measure 29.
- In measure 29, the rest begins on beat 3 and crosses the half-measure boundary. Its white divider falls **between measure beats 4 and 5**, after the capsule's first two rest dots. The divider follows the measure's beat grouping, rather than counting four rest dots from the start of the capsule.
- **Pending revision:** This grouping rule must be revisited for scores "in 3" rather than "in 4." Do not assume groups of four apply to every meter.

### Measure numbers in unfolded repeats — confirmed

- Written-out repeats keep the original score's measure numbers in sync. A measure copied by unfolding (`repeatOf`) displays its original's number with **one prime per earlier instance**: the second instance is `14'`, the third `14''`, and so on. Later measures resume the original numbering: the highest original number shown so far, plus one. An explicit `sourceNumber` overrides the derived number and is primed the same way. Internal `number` values remain unique and consecutive. Examples: Tallis 14'–25' then 27; Star Carol 5'–23'.

### Page numbers — confirmed

- Page 1 is always printed on a left-hand page and is not numbered. From page 2 on, every page is numbered at its outer top corner: **even pages upper right, odd pages upper left**. Current geometry is provisional: 14pt serif, centered 28 units from the top edge, aligned to the page margin.

### Fitting page 1 — confirmed

- When page 1 would hold fewer staves than later pages, the space reserved above its first staff for opening marks (opening tempo word, metronome capsule, direction rows) may overlap the title area. Use only as much as needed to fit one more staff. The staff and its measure number stay below the titles; the marks rise to the left, beside the centered and right titles. This requires an empty left title. Reference example: Star Carol, five staves on page 1 with "Brightly" and its metronome beside the title.

### Pages with few staves — confirmed request, provisional rule

- A page before the last that holds fewer than `systems` staves, because the next would not fit, shares its spare height equally between them, leaving 48 SVG units (half an inch) of extra room above the bottom margin. The first staff does not move. Requested for O Holy Night page 1, including the larger bottom margin. The user later extended it to any such page (Rutter Gloria pages 1–3, which hold four staves because of titles and cue staves); before that it applied only to pages of three or fewer staves. The 48-unit value is provisional.

### Second system below a pitch index — confirmed

- A dynamic at the start of a system does not displace that system's measure number. The number stays in its usual position and is painted above the dynamic and other marks. Reference example: Star Carol measure 11 (*p*). If the dynamic's letters would come within 8 units of the number, the dynamic moves right to sit 8 units after it, so it stands apart from the number (Bogoroditse Devo m. 23; gap widened from 2 at the user's request, Star Carol m. 11'; 8 is provisional). Text beside the dynamic moves with it. A dynamic with a modifier word moves as one group, so the word sits next to the number (Rutter Gloria m. 221: "221", *più*, ***f***).
- A dynamic with a modifier word before its letters ("più f", "sub. p") is drawn as two parts. The word belongs to the dynamic, so it uses the same bold italic at the same size, just before the letters on the same row, with its own white backing. Only the letters size the backing square, so they sit at the usual dynamic height above the note instead of rising with a wide square. Bracketed dynamics such as "(f)" are not split. Reference examples: Rutter Gloria mm. 221 and 249 (user). Hairpins, fermatas, and upper arcs still push the number aside.
- Tempo and expression text that would bump into a dynamic moves right, just past it, and is painted in front of dynamics. Reference example: Star Carol measure 11' ("lightly" beside *p*). Text moved beside a dynamic shares the dynamic's baseline, unless that would put it on a note (confirmed, user, Bogoroditse Devo m. 21: *ff* "explosivo").

- On a page with a pitch index, the time signature below the index hangs into the space above the second system. The second system's opening measure number and any other above-staff marks in its first measure (rehearsal letter, tempo/expression text, metronome capsule) are lowered together, just enough to clear it. Lowered text gets the same translucent white backing as lyrics, so it reads over the staff lines. Reference example: Star Carol tenor, measure 6.
- If that measure has a rehearsal letter, nothing is lowered: the second system moves down instead, just far enough that its measure number, rehearsal box and other opening marks keep their usual places above its top line, as on any other staff (user, Rutter Gloria tenor m. 227; also Tallis m. 5). A rehearsal box there that meets a dynamic in its row steps right beside it rather than rising over it (Gloria m. 227: 227, *ff*, then [11]). Elsewhere a rehearsal box still rises above such a dynamic (Bogoroditse Devo m. 9).
- Without a rehearsal letter, the marks are still lowered. If they would then cover the first note, the system moves down just far enough to clear it, by 2 units. A downbeat dynamic doesn't count, because lowered text moves right beside it (Star Carol 11': *p*, "lightly").

### Condensed opening rests — confirmed

- **Only at the beginning of a score**, each whole-measure rest before the first sung note is drawn as its own slightly taller capsule (capsule height + 4) holding **one white dot followed by "× n"**, where *n* is the measure's beat count (e.g. "× 8" in an 8-beat measure). This lets those measures be much narrower. Reference example: Star Carol tenor, measures 1–4 with eighth-note beats.
- **A condensed capsule is centered within its whole measure (confirmed, user)**, not within the left subdivision, even when a time signature below widens the measure. Reference example: O Holy Night m. 59.
- Each condensed measure keeps its own capsule; capsules do not join across barlines. Its share of the line's extra width is that of a single beat.
- By default, whole-measure rests after singing begins keep every rest dot and the white dividers above. The score-wide layout setting `condenseRests: "all"` condenses every whole-measure rest the same way; `"opening"` (the default) condenses only those before the first sung note; `"multi"` condenses none, so every rest measure keeps its full capsule of dots, while runs anywhere may still form multi-measure rests (confirmed, user, Rutter Gloria: no “× 3” measures). Partial-measure rests are never condensed. Star Carol uses `"all"`. Divisi (shared-grid) scores are not condensed yet.

### Multi-measure rests — confirmed

- Long tacet passages may use the **traditional multi-measure rest symbol** instead of one condensed capsule per measure: a thick black horizontal bar with short vertical end strokes (1.4 capsule heights tall, user: Rutter Gloria), with the number of measures in bold serif type above it. It always sits on the A+ (A♯3) row, the middle of the pitch map; unlike other rests it does not follow the preceding sung note's row (confirmed, user, Rutter Gloria). The whole-measure rests right after a multi-measure rest stay on that row too, until singing resumes, but only while they share its staff (confirmed, user, Rutter Gloria mm. 105–107 and 185–192; not mm. 129–130, which begin a new staff). Reference example: No Small Wonder tenor, mm. 1–18 ("18").
- Score-wide layout setting `multiMeasureRests: true` (default `false`) combines every run of **three or more** whole-measure rests that `condenseRests` would condense. A run of two stays as two narrow condensed measures (one white dot and “× n” each): requested by user for O Holy Night mm. 48–49; the general three-measure minimum is the renderer's common rule. The symbol occupies one measure, labeled with the run's first measure number; later measures keep their original numbers. Meter changes and directions inside the run are not shown. A rehearsal mark, repeat, or non-ordinary barline starts a new run (implementation choice following traditional parts), except that a rehearsal mark does not split the opening tacet before the first sung note (confirmed, user, Rutter Gloria mm. 1–40 → one “40” bar, rehearsal 1 at m. 21 not shown). Geometry (60-unit minimum bar, stretched with the measure when a staff is justified; half capsule-height thickness, 20-unit count) is provisional; the user asked for much narrower bars than the original 120 (Rutter Gloria, so mm. 261–262 fit beside mm. 255–260). When a multi-measure rest's rehearsal letter and tempo or expression text would run into a dynamic that opens the next measure on the same staff, the rest widens so its text ends first (Gloria Finale m. 155: [32] "Più mosso" before the *f* of m. 163); if the staff then overfills, its last measure moves to the next staff. In divisi scores a run merges only measures in which every voice has a whole-measure rest, so all voices keep one measure list (Rutter Gloria). Single condensed rests (`"opening"`/`"all"`) are still not applied to divisi scores.

### To specify

1. How is the transcriber's chosen beat unit recorded, and may it change within a score?
2. How are full and half dots spaced, and does their spacing change with rhythmic context?
3. How are durations combining whole and half beats represented?
4. Resolved for arcs: source ties and slurs use traditional curved marks, always above the notes.
5. How are syncopations represented?
6. How are tuplets represented?
7. What are the exact alignment and vertical offset for optional beat-count labels?
8. How is a new articulation at the same pitch indicated when there is no rest?
9. When do adjacent gray shapes touch, overlap, or remain separated?
10. How are incomplete measures other than an opening pickup handled? (Opening pickup: see “Pickup measures” below.)
11. What grouping or other details, beyond the beat dots, are required in the example time-signature capsule?
12. Resolved: time-signature capsules accompany pitch indexes; each meter change is additionally marked beneath its first measure.
13. Which half beats are paired? Unpaired orientation at capsule beginnings and ends, when alone, and inside a capsule with full dots on both sides, and facing-pair orientation across a pitch change, are confirmed above.
14. How are beat subdivisions other than halves represented?
15. How should rest grouping work for scores "in 3" and other meters?
16. Measure 29 confirms that a partial-measure rest crossing the midpoint of an eight-beat measure is divided at that measure boundary between beat groups. How does this extend to other meters and longer rest sequences?
17. What width and height should the white capsule dividers have?

---

## 5. Lyrics

The reference notation integrates lyrics tightly with the sung events.

### Confirmed

- Lyrics appear close below their corresponding pitch capsules.
- **Starting spacing:** one pitch space below the sung dots/capsule is the default before applying word alignment, continuation, and readability decisions. It is not limited to Tallis measures 22–23. The current renderer measures this clearance from the capsule bottom to the top of the lyric text box: `lyricGap: 14` SVG units, one pitch-line space at `semitoneStep: 7`. Later placement decisions may move lyrics farther down.
- All lyrics have **translucent white rectangular backgrounds** for legibility, allowing horizontal pitch lines to remain **faintly visible behind them**. This corrects the earlier opaque-background description. Exact opacity remains to be specified.
- Words may share a baseline for readability, but a measure boundary does not by itself group unrelated words vertically. Determine the starting height from each word’s own notes; a lower neighboring word must not pull a higher word away from its capsule (Tallis “ev’n” in measures 19 and 32).
- All syllables of the same word must share one vertical baseline, including their hyphens and underscore extensions. Keep it below the lowest relevant dots, including across measures; across systems/pages retain the same height relative to the staff. Tallis examples: “for–ev–er” in measures 15–16 and 18–19. Other words may remain closer to their own dots.
  - **Exceptions — confirmed (supersede the cross-system clause above):**
    - A syllable more than a minor third (provisionally 3 semitones of required lyric height) above its word's lowest syllable on the same staff leaves the shared baseline and takes its own height, lining up with neighboring words at that pitch. The other syllables keep the shared baseline; a hyphen between syllables at different heights on one staff sits midway, unless that would put it on a capsule; then it drops to the lower syllable's baseline (Bogoroditse Devo m. 27, “NAH-” over the low C). Reference examples: No Small Wonder m. 22 "won-der" (E3–C4: "der" aligns with "they") and mm. 36/38 "won-der" (B3–G3: "won" rises). A syllable exactly a minor third above the lowest also takes its own height when reached by a leap of a minor third or more between neighboring syllables (Star Carol m. 6 "Beth-lee-hem", G3 G3 E3: "Beth-lee" rise together). Stepwise spreads up to a minor third keep one baseline (Tallis "for–ev–er" in 18–19, A3–B3–C4). Raised syllables enclosed by lower syllables on both sides, touching neither end of the word, stay on the shared baseline (confirmed, user, Bogoroditse Devo m. 20 "RAH-du-i-sya": "i" on E4 between C4 and D4 stays level with "du").
    - A word broken across staffs (systems or pages) shares a baseline only within each staff; each staff's syllables sit under their own notes, and a hyphen before the break stays on its syllable. Reference example: No Small Wonder mm. 26–27, "a-" (A+3) at the end of a staff and "dore;" (F+3) on the next. This replaces the earlier rule that Tallis "for–ev–er" (15–16) keep the same height relative to each staff.
- In Tallis measures 22–23, place lyrics close to their own capsules, about one pitch space below; a low note elsewhere in the measure must not pull all of these lyrics downward. Apply the same placement to their unfolded copies in measures 35–36.
- The lyric baseline may change within a measure when the pitch changes substantially, keeping lyrics close below the corresponding capsules. A single baseline throughout a measure is not mandatory.
- **Placement principle:** make lyrics as close to the dots as reasonably possible while keeping them easy to read. Avoid excessive vertical jumping. Choosing when to keep a shared baseline and when to move it is a **transcriber judgment call**, not a confirmed fixed pitch-change threshold.
- A shared lyric baseline may extend across multiple measures below the lowest note in the passage. Reference example: PDF page 3, **measures 64–67**, where lyrics remain at the same vertical level. In contrast, PDF page 4, **measure 69**, moves lyrics vertically to keep them near their dots. Both are intentional applications of the placement principle.
- Dots may be spaced farther apart to make room for lyric words. Reference example: PDF page 2, **measure 26**, “thanks be to”. This is a layout adjustment, not a change in musical duration.
- When one word or syllable occupies a **two-dot capsule**, center it beneath the pair (Tallis measure 22, “truth,” and its repeated measure 35). This also applies to each two-dot word/syllable group within a shared capsule: Tallis measure 26’s “truth” and “that” each center beneath their own pair. Single-dot syllables keep their individual anchors.
- Otherwise, a lyric syllable is **centered under its first dot only when that dot is a capsule by itself** (user-confirmed, Bogoroditse Devo mm. 27–28). A syllable sung to exactly two dots within its measure stays centered under that pair, as below. In every other case (a syllable held over three or more dots, or a one-dot syllable sharing a capsule with other dots) the text's **left edge aligns with the left edge of its first dot**, e.g. “NAH” and “sheekh.” in Bogoroditse Devo mm. 27–28. This supersedes always centering under the first dot, which was clarified by “If” and “ye” in m. 1 of *If Ye Love Me*: “ye” (a lone dot) stays centered, while the three-dot “If” now starts at its dot. That rule had superseded the earlier capsule-edge alignment. When a syllable spans a sequence of pitches, its text starts at the first dot of that sequence. Choose a vertical position that keeps the lyric **below all dots in that sequence**, and use **uninterrupted underscores for the remainder of the horizontal distance**. The underscore begins immediately at the end of the lyric text, with no intervening space. This supersedes the earlier spaced-hyphen rule for long syllables.
- Apply alignment and compact two-dot spacing as common rules, without score-specific event IDs or saved corrections. Automatic two-dot grouping gives “love” pair centering, starts the longer “me” continuation at its first dot, and centers the two-dot “mand” and “ments” segments (a syllable's pair is counted within its own measure). These choices are derived by the renderer; per-lyric layout overrides are not supported.
- Omit very short continuation underscores, such as the one after “love” in Tallis measure 2. The provisional renderer threshold is `lyricContinuationMinLength: 28` SVG units, applied to the available extension before clipping at a capsule edge; qualifying extensions still begin immediately after the text and are retained if capsule-edge clipping shortens them.
- Exception: retain a trailing underscore when the syllable continues onto the next system, even if the available segment is short. Example: “ments” in Tallis measure 4 signals continuation into measure 5 on the next line.
- When a syllable ends with its sung capsule, cap its continuation underscore at that capsule’s trailing edge, including before a pitch change (Tallis measure 10, “give”).
- When that continuation ends before a rest, its underscore must not extend past the trailing edge of the sung capsule. In Tallis measure 5, the incoming “ments” continuation ends at its sung capsule, before the separate rest capsule.
- If that sequence continues onto the next system, the new system begins with a continuous underscore until the next syllable, at the **same vertical level relative to the staff**. At a system break, the outgoing underscore reaches the right barline and the incoming underscore starts at the left barline, with no white gap (Tallis measures 4–5). Other clearance, underscore thickness, behavior when the staff range changes between systems, and continuation across page breaks remain to be specified.
- When two lyric words occur within one single-pitch capsule, a dark gray vertical line in that capsule indicates the word boundary (PDF page 3, measure 56: “thanks” / “be”).
- A same-pitch syllable of the **same word** that begins on a four-beat group boundary (in a meter whose beat count is a multiple of four) is separated by a **white** vertical line, like rest beat groups (Star Carol mm. 67, 70 “Ma-ry”). Other same-word syllable changes keep only their small gap.
- For different syllables of the same word at one pitch, a gap between sung dots indicates the syllable boundary without indicating a rest (PDF page 4, measure 73: “Je” / “sus”). Provisionally, the gap occupies one omitted dot position between the surrounding dots, as described in section 2.4. Its interaction with the overall time-spacing algorithm remains to be specified.

### Reference examples

- Handel reference PDF, page 2, measure 31: the rising pitch capsules have lyric fragments at different heights within the measure.
- Handel reference PDF, page 4, measure 72 (under `Adagio`): the lyric placement shifts down for `Lord` beneath the lower capsule.

### Observed

- Hyphens and extended syllables are represented in a way that retains normal lyric readability.
- Melismatic passages appear to allow a lyric syllable to span multiple musical events.

### To specify

1. Exact anchoring of a lyric syllable to its note/event.
2. Default gap below capsules and renderer heuristics for balancing proximity with stable, readable baselines, including across measures. Baseline changes are a transcriber judgment call; no fixed pitch-change threshold is confirmed. What general rules and score-wide settings should express this judgment?
3. Translucent white-background opacity and padding, and collision-avoidance rules when pitches descend into lyric space.
4. Hyphen rules for multi-syllable words.
5. Exact clearance, underscore thickness and endpoints for a syllable spanning multiple pitches, behavior when the staff range changes between systems, and continuation across page breaks. Centering the lyric text under its first dot, remaining below the entire sequence, and extending with uninterrupted underscores onto the next system at the same vertical level are confirmed.
6. Rules for elision, apostrophes, punctuation, and repeated words.
7. How much horizontal spacing to add for lyric readability, and how that adjustment affects neighboring dots and measure width. Expanding dot spacing to accommodate words is confirmed.

---

## 6. Measures and systems

### Blank-page default — confirmed

- The blank-score generator defaults to **four measures per system**, with the first measure number above each system (1, 5, 9, 13, 17 on the initial five-system page). This is a blank-page default, not a fixed measure count for imported music. Equal widths within each blank system are a provisional layout choice.

### Observed

- Vertical measure boundaries are retained.
- Measure numbers are displayed.
- The score wraps into systems across the page.

### Confirmed

- A measure number always appears above the first measure of each system (staff line).
- Measure numbers are positioned **above the top line of the ACN staff**.
- Measure numbers use a **serif font**. The renderer requests Times New Roman, matching the reference, with Times and generic serif fallbacks.
- Measure bars are used as in traditional music notation.
- When transcribing a traditional score, attempt to match its measure numbers and rehearsal letters so singers can follow the director's rehearsal instructions using the same references. Handling source-numbering exceptions remains to be specified.
- Measures may vary in width according to the density of beats and lyrics they contain.
- Leave extra space between a starting measure barline and the first new capsule. Capsules continuing across a barline remain connected. The gap after the final capsule should be comparable to the gap before the first capsule (Tallis measure 1: after “ye” and before “If”). The prototype uses `measureStartPadding` and `measureEndPadding`, both 12 SVG units by default.
- Barlines are always **black**.
- Different barline types from traditional notation are supported. The exact supported types and their rendering details remain to be enumerated.

### To specify

1. How beat and lyric density determine measure width, and whether musical duration also contributes to the width calculation.
2. Minimum/maximum measure widths.
3. How many measures should appear per system.
4. Whether explicit MuseScore system/page breaks should be honored.
5. Rules for first/last measures of a system.
6. Enumerate the supported traditional barline types and specify their geometry, including line thicknesses and spacing.
7. Whether measure numbers may also appear above other measures, and their exact alignment and offset above the measure.

---

## 7. Rehearsal, tempo, dynamics, and expression text

The reference score preserves familiar conventional markings including rehearsal letters, dynamics, `rit.`, and `Adagio`.

### Dynamics and other text markings — confirmed

- A textual dynamic marking appears **directly above the dot where it takes effect**. It has a **white, borderless square background** that separates it from the horizontal staff lines; those lines do not show through the background. Reference example: PDF page 2, **measure 25**, the forte (`f`) marking. This supersedes the earlier rule placing all textual dynamics above the top staff line.
- Other text markings, including tempo and expression text such as **`rit.` and `Adagio`**, appear **above the top line of the staff**. Such text rises just enough (2 units, provisional) to clear an upper slur/tie arc or an articulation (accent, staccato, tenuto, unstress) beneath it (user, Rutter Gloria m. 218 "allargando"). A dynamic whose baseline the text shares rises with it, keeping them aligned (Gloria Finale m. 163: *f* sonore). Hairpins follow the separate placement rule below.
- Textual dynamics (`p`, `f`, `ff`, etc.) use bold italic serif type, retaining traditional dynamic styling.
- Lyrics follow the separate placement rules in section 5.

Opening metronome tempo appears above the first-page pitch index: a capsule of black dots representing the tempo unit in ACN beats, followed by `= BPM`. It replaces the equivalent textual metronome marking. For example, a quarter-note tempo with eighth-note ACN beats uses two dots. Store `metronome: {unit: {numerator, denominator}, bpm}` on the tempo direction; this is semantic music data.

### Hairpin dynamics — confirmed placement

- Hairpin dynamic markings appear **above the group of dots they apply to**. A hairpin connecting two dynamic markings on the same system sits horizontally between them, aligned with their vertical centers and separated from their letters by a small gap. Keep this row above the arcs.
- A hairpin that starts or ends at a single dynamic marking **points at it**: its tip (or opening) is level with the dynamic's vertical center and stops a small gap (4 SVG units) short of its letters. The pair takes the higher of the two positions (No Small Wonder m. 43, `>` into *mp*). This extends the two-dynamic rule above. **Exception (user-confirmed):** if lifting the dynamic would run it into a rehearsal letter or tempo/expression text above, the dynamic stays just above its own note. The hairpin then keeps its own height and stops short of the letters, and it can pair with a neighboring hairpin (Bogoroditse Devo m. 9, `>` into *pp* under box B).
- **Hairpins span whole capsules (user, Star Carol mm. 11'–12', crescendo over "hem … and"):** an end not attached to a dynamic that falls on the first note of a capsule begins at that capsule's left end; an end that falls where the next capsule begins stops at the right end of the sung capsule before it. Other ends stay at their dot positions.
- A single dynamic that stands only a little higher than a hairpin's own height (up to 12 units, provisional) lifts the hairpin level with it, unless the hairpin pairs with a neighboring hairpin (confirmed, user, Rutter Gloria m. 199, `>` into the m. 200 *mp*). One that stands **far higher** (for example, raised well over a slur) does not pull the hairpin up. The hairpin stays at its own height, still pointing at the dynamic, and may pair with a neighbor (user-confirmed, Bogoroditse Devo m. 12, `>` into the m. 13 *pp*).
- When the affected dots have different pitches, the hairpin is placed vertically **above the highest pitch in the covered span**.
- A word qualifying a hairpin (for example *molto*) belongs to the hairpin in the score model (`text` on the hairpin). It is drawn in plain italic, centered just above the wedge of its first system, with a white backing, and moves with the wedge (user, Rutter Gloria m. 254: *mf* < *molto* *ff*).
- **Paired hairpins are aligned vertically** (confirmed; No Small Wonder m. 48 `< >`). On one system, a hairpin pairs with the previous one when it starts at or after that one ends and no new sung note begins in between (so mm. 29–30 and 31–32 also pair). The pair, or longer chain, takes the lowest common height at which every member clears its own notes, upper arcs, and other markings. A member raised only to clear its partner does not lift the pair. Hairpins joining dynamics keep their dynamic row; a neighbor in the chain comes level with that row when it fits there without collisions (user-confirmed, Bogoroditse Devo m. 8: the `<` aligns horizontally with the `>`). Members that meet are pulled apart symmetrically to leave a clear gap (provisional: 10 SVG units), as between the `<` and `>` in No Small Wonder m. 48.
- Hairpins have a **white, borderless background**. **Tentative direction:** use translucency like the lyric backgrounds, allowing horizontal pitch lines to remain faintly visible. Translucency for hairpins is not yet a final decision; the earlier claim that their backgrounds fully mask staff lines is withdrawn.
- A hairpin ending on the downbeat of a measure that begins the next system (or page) ends at the right edge of its own system; it does not point at that downbeat's dynamic, which stays in its own system (Bogoroditse Devo mm. 20–21 into *ff*, mm. 25–26). Likewise a hairpin only points at a dynamic drawn in its own system, even when another system on the page opens at the same x.
- Implemented prototype: semantic crescendo/diminuendo spans use exact measure/onset endpoints. Draw a black wedge above the highest pitch in the entire span; its opening continues proportionally across system/page breaks. Translucent white backing currently uses `lyricBackgroundOpacity`. Wedges move above overlapping dynamic/fermata backgrounds. Exact clearance, dimensions, and background opacity are rendering choices for review. Native MuseScore hairpin import remains future work.

### Pickup measures — confirmed (user, Manz *E'en So, Lord Jesus, Quickly Come*)

An opening pickup (anacrusis) is kept as an ACN measure with only its actual length, so a cue of another part's pickup can be shown above it (the sopranos' “Peace”). It counts as measure 1, so the next measure is numbered 2, but **no measure number is displayed on the pickup**. Semantic flag: `pickup: true` on the first measure, which must be shorter than its meter. A system starting with the pickup is unnumbered.

### Breath marks — confirmed

A breath mark is a **short caesura — a single black stroke slanting up to the right — to the right of the capsule** after which the breath is indicated (user; this replaced the earlier large black comma, D-072). It remains black in either note color mode. The semantic event flag `breathAfter: true` marks the sung event after which to breathe; it does not insert a timed rest or change the lyric's punctuation. A breath ends its capsule, even when the next note has the same pitch. Layout reserves horizontal room for the stroke before the next capsule or barline, keeping it with the preceding capsule at system/page breaks. The stroke's middle is level with the middle of the capsule it follows (confirmed, user). Its geometry (height 1.4 × capsule height, width 0.45 × its height, stroke 2) and clearance (4 SVG units) are provisional rendering choices.

The working Tallis score has a breath after “er,” in measure 13.

**Breath before a rest (confirmed, user, Bogoroditse Devo m. 14):** when the event directly after a breath is a rest, the caesura (with any parentheses) is centered horizontally below that rest's capsule, starting 4 units below the capsule, instead of to the right of the sung note; it reserves no horizontal room. Condensed and multi-measure rests keep the ordinary placement. The vertical offset is provisional. Other affected score: O Holy Night m. 80 (not yet re-rendered).

**Parenthesized breaths (confirmed, user, Manz *E'en So, Lord Jesus, Quickly Come* mm. 3, 11, 31):** where the source marks a breath in parentheses, ACN shows the same caesura enclosed in parentheses. Semantic value `breathAfter: "parenthesized"`. Its musical meaning is not defined by ACN; it reproduces the source marking. Otherwise it behaves like any breath: it ends the capsule, reserves room (now including both parentheses), and sounds as a breath in MIDI. The parentheses are centered vertically on the stroke; their size (1.1 × the stroke's height) and exact offset are provisional.

### Rehearsal markers — confirmed

- Rehearsal markers from the score used by the conductor may optionally be included in the ACN part.
- They use the rehearsal identifiers in the conductor's score (letters or numbers). Every rehearsal marker is drawn inside a **rounded square**, regardless of how the source score frames or styles it (boxed, circled, or unframed). The square grows horizontally only when the identifier is wider than it (for example `A'`). Provisional geometry: 24-unit square, 4-unit corner radius, 1.2-unit black stroke, white fill, identifier centered at 20-unit size. The row holding a framed letter sits 4 units higher so the frame clears the staff.
- They are placed **above and near the beginning of the corresponding measures**.
- When a rehearsal letter is repeated by unfolding a repeat, append the same primes as its measure number (below): `C'` on the second instance, `C''` on the third, and so on. The original occurrence retains its original letter. Copied measures carry semantic `repeatOf` provenance; the renderer adds the prime without changing the saved direction text. Reusing a letter elsewhere does not by itself indicate an unfolded repeat.

### Working principle

Do not redesign conventional markings that are already accessible and unambiguous unless ACN has a specific reason to do so.

### To specify

- exact alignment and gap above the target dot for dynamics, and square-background size and padding;
- final size, alignment, and vertical offset for framed rehearsal markers (current values are provisional);
- exact horizontal anchoring and vertical offset above the staff for tempo and expression text;
- precedence/collision rules among these labels;
- which native MuseScore text/direction categories should be imported.

---

## 8. Page furniture and metadata

The reference PDF includes title/composer/part information, copyright/licensing text, and an explanatory pitch-grid comparison.

The first renderer should distinguish score-semantic output from optional publication furniture.

### Confirmed title storage

- Import initializes center title from the source title, right title from the composer, and center subtitle from the selected part; left title starts empty. All four fields live in the required companion `.acn-layout.json`, and only that layout supplies the displayed headers.
### To decide

- Whether legal/licensing text is template-based.
- Whether the pitch legend/comparison diagram is generated automatically or maintained as a static publication element.

---

## 9. Accessibility goals

The notation should optimize for a singer who needs to follow one vocal line accurately without first mastering traditional clef-based notation.

Design goals include:

- direct pitch mapping;
- direct visual representation of time;
- immediate distinction between singing and silence;
- strong alignment between lyrics and musical events;
- minimal symbolic indirection;
- predictable visual grammar across pages and pieces.

These are design goals, not substitutes for exact rendering rules.

---

## 10. Specification process

For each rule we add, capture:

1. **Semantic meaning** — what musical fact is being represented.
2. **Visual encoding** — how ACN represents it.
3. **Layout rule** — how it is positioned and sized.
4. **Edge cases** — how unusual examples behave.
5. **Reference example** — a page/measure from a known score when possible.

The specification is ready to drive implementation only when the core pitch, rhythm, rest, lyric, and measure rules can be applied without relying on the creator's visual intuition.


## 11. Current prototype choices — provisional, for review

The Tallis tenor renderer implements confirmed rules with the following **implementation heuristics**, not additional normative notation rules:

- Whole/half-beat durations expand to full dots followed by a half dot when needed. Adjacent half dots pair in chronological order, including across pitch changes; the wider pairing rule remains unresolved.
- Consecutive same-pitch notes share a capsule, including ties. Explicit source ties and slurs are drawn as traditional arcs above the notes. An arc normally runs from its first note's first dot to its last note's last dot. Where one arc ends on the note the next arc (on the same side) starts from, as in a chain of ties, both stop 3 units short of that note's middle, so the arcs sit side by side on one row instead of staggering (user, Rutter Gloria mm. 255–261; also mm. 45–47). Ordinary barlines do not break capsules. Repeat starts/ends and starts of alternate endings terminate capsules to avoid suggesting continuation across playback jumps. Page breaks currently use the same square-ended continuation as system breaks.
- One omitted dot position is reserved at a same-pitch syllable change. Word boundaries get dark gray dividers when they occur within a system; a new system starts without a redundant boundary divider. Widths expand for measured lyric text. Music measures are packed greedily by their required width, without a four-measure limit or compression below the dot/lyric minimum widths. `musicMeasuresPerSystem` defaults to `"auto"`; a positive whole number imposes a maximum. `measuresPerSystem` controls blank scores only.
- Horizontal justification first reserves minimum widths for dots, lyrics, capsule padding, and barlines. Remaining line width is shared among measures in proportion to musical duration, rather than their text-driven minimum widths. Within a measure, extra width stretches musical intervals between the first and last dots; it does not multiply the fixed lyric/capsule clearances. Single-dot measures center their content in the extra width. Two-dot capsules crossing barlines still compact afterward when lyrics permit.
- End padding is measured from the innermost stroke of a final, double, or repeat barline, so compound barlines do not consume the capsule’s end clearance. These rules give held-note measures room without disproportionate word spacing in neighboring measures (review example: measures 36–39).
- Lyrics begin one pitch space below the lowest capsule in their own sung sequence. Syllables belonging to the same word then share the lowest required baseline, including continuations across systems/pages. Unrelated words do not inherit another word’s height. Vertical pagination uses these final lyric positions. Notes without new lyric text continue the previous syllable until a rest, new syllable, or repeat boundary. General phrase-level smoothing beyond word alignment remains a transcriber judgment; no fixed threshold for it has been established.
- Capsule height 14 (matching the two-semitone distance between adjacent lines), dot radius 3.8, capsule end padding 10 (from the full-dot edge), beat spacing 18, lyric size 14, lyric font weight 500 (Roboto Medium, using a real intermediate weight), lyric gap 14 (one pitch-line space at the default staff spacing), and lyric background opacity 0.85 are editable defaults in SVG units. Baseline, padding, and lyric-extension placement algorithms remain provisional. Sustained syllables use continuous vector underscore lines with translucent white backgrounds; ordinary syllable separators use a single hyphen.
- Capsules are painted over pitch lines; black measure bars are painted over capsules. Conventional two-pass repeat bars, double/final bars, and numbered ending brackets use provisional geometry. Final barlines match the reference PDF’s ending on page 4: a thin stroke followed by a stroke six times as thick, with stroke centers nine thin-stroke widths apart. The thick stroke’s outer edge aligns with the staff end. These proportions scale with `barLineWidth`; at the default 0.8, the thick stroke is 4.8 SVG units and center spacing is 7.2. The reference’s vector strokes measure 0.5 and 3 PDF points with 4.5 points between centers. Textual dynamics have opaque square backgrounds; tempo/expression and rehearsal text go above the staff. A rehearsal letter and the textual tempo/expression marks of the same measure share one row, saving vertical space: the letter comes first, followed by the text, with 12 SVG units between items (Star Carol rehearsal A, “Refrain – all voices”). Only the letter's frame is raised to clear the staff; the text beside it stays at the usual text height, so every tempo and expression word in a row is the same distance above the top line, with or without a rehearsal letter (user, Rutter Gloria mm. 244–245: “poco rall.” and [12] “a tempo”). This replaces the earlier shared baseline with the letter. Metronome capsules away from the opening pitch index take their own row. When a dynamic, hairpin, or fermata has been raised into the rehearsal row (for example, the dynamic ending a hairpin), the rehearsal letter keeps its horizontal position and rises above it with its frame (provisional; Bogoroditse Devo m. 9, *pp* under box B). General collision avoidance for dense combinations of directions/endings remains future work.
- The beat-example capsule repeats with each displayed pitch index. This renderer supports changing meters with 1–16 whole ACN beats per measure, and event durations/onsets in whole or half beats. It rejects unsupported subdivisions, multiple lyric verses, and pitches outside C3–G+4. An entirely silent score needs a rest-position rule and is not rendered yet.
- Output page count is derived from the music, as requested by the user. `pages` applies only to blank scores. Staff count and spacing remain configurable, with only needed systems drawn on the last page.

Every saved score requires `{name}.acn-layout.json`, containing all four title fields plus any score-wide partial overrides of `default-layout.json`. Displayed titles are not stored in the music JSON. Per-lyric `alignment` and `capsuleGap` fields have been removed and are rejected on input. There are no measure/system layout exceptions in `.acn.json`. Examples in this specification are regression cases, not conditions in the renderer.

Beat-count annotations and automatic source system-break handling are not yet implemented. These limitations do not change the confirmed notation rules above.

### Tallis repeat transcription

The user requested writing out the repeat rather than displaying repeat signs. The working Tallis score follows source measures 1–26, then 14–25, then the second ending at 27: 39 measures in performance order. Unfolded measures display the original measure numbers, primed by instance: 1–26, then 14'–25', then 27. (This supersedes the earlier consecutive 1–39 display; internal `number` values stay unique and consecutive.) Rehearsal letters are retained. This is a piece-specific transcription choice, not a change to the native importer’s repeat preservation.

### Fermatas — confirmed

A large fermata appears above the capsule it applies to, centered horizontally on that capsule. When the held note shares its capsule with earlier or later notes (a same-pitch note continuing across a barline), the fermata centers over the held note's own stretch of the capsule instead, its full duration (confirmed, user, Go Where I Send Thee m. 79: over the 8-beat breve, not the whole capsule that begins in m. 78). Store `fermata: true` on the sung event or rest (a fermata over a rest: confirmed by user, O Holy Night m. 75, above the six-dot rest capsule); the hold does not change its notated duration. For a capsule continuing across systems, the mark belongs to the segment containing the annotated event. A whole-measure rest with a fermata keeps its dots rather than condensing, and a held rest inside a sung capsule centers the mark over its own dots (renderer choices). The renderer draws one black vector arch and dot per marked capsule segment, independent of note color mode. Current size (two capsule heights wide), clearance (7 SVG units), and translucent white backing are provisional rendering choices. The final “truth.” in the working score carries this marking. Native MuseScore fermata import remains future work.

**Short fermata (confirmed, user, No Small Wonder m. 47 beat 4):** `fermata: "short"` marks a brief hold. It is drawn in the same place and size as the ordinary fermata, but as the traditional pointed (triangular) arch over its dot. MIDI holds it 1.35 times its length (ordinary: 1.75); the arch thickness and hold factor are provisional.

**Fermata on a tied note (confirmed, user, Manz m. 38 "be"):** a fermata on the last note of a tie chain holds the whole tied note. Its arch is centred over the full chain's stretch of dots, not just the final note.

### Accents — confirmed concept, provisional geometry

**Confirmed (user, Rutter Gloria m. 219):** accented notes show the traditional ">" as in the original score. Store `accent: true` on the sung event (rests cannot carry it). The prototype draws a black ">" (9 × 6 units) 3 units above the capsule, centered over the note's first dot, with a light white backing. A dynamic on an accented note moves up above the accent. Clearance against arcs, hairpins and higher neighbouring capsules is not yet handled; tenuto is drawn as described below. **Unstress (user, Rutter Gloria m. 77 "tis."):** `unstress: true` on a sung event draws the traditional unstress mark, a small black cup open at the top (12 × 5 units, provisional), centered over the note's dots, 3.5 units above the capsule. Articulations stack upward: staccato, tenuto, unstress, accent; a dynamic on the note rises above them.

### Staccato — confirmed concept, provisional geometry

**Confirmed (user, Go Where I Send Thee m. 35 "the door"):** a staccato is a small dot above the note's capsule. Store `staccato: true` on the sung event (rests cannot carry it). The prototype draws a black dot (radius 2.5 units, smaller than a sung dot's 3.8) 4.5 units above the capsule (user: larger and a little higher than the first 1.8-unit dot 3 units above), centered over the note's dots (halfway between the two dots of a two-dot note; user, m. 35), with a white backing. On a note that also has an accent, the staccato dot sits nearer the capsule and the ">" above it, as in traditional notation. A dynamic on the note moves up above its articulations. Clearance against arcs and hairpins is not yet handled.

### Tenuto — confirmed concept, provisional geometry

**Confirmed (user, Go Where I Send Thee m. 48 "don't", m. 53 "for"):** a tenuto is a short horizontal line above the note's capsule, centered over the note's dots and a little larger than in print. Store `tenuto: true` on the sung event (rests cannot carry it). The prototype draws a black line 12 × 1.8 units whose center is as high above the capsule as a staccato dot's center (7 units; user), with a white backing. Articulations stack upward from the capsule: staccato, tenuto, accent. A dynamic on the note moves up above them. Clearance against arcs and hairpins is not yet handled.

### Fall — confirmed concept, provisional geometry

**Confirmed (user, Go Where I Send Thee m. 51 "I"):** a fall (the voice sliding down off the note, printed as a wavy line descending from the notehead) is a wavy line descending beneath the note's capsule across its full duration, from its first dot to its last. Store `fall: true` on the sung event. The prototype draws a black wave (amplitude 1.8, stroke 1.3) starting 2 units below the capsule and falling 14 units. The note's lyric moves down so it clears the line by 3 units; other words are unaffected.

### Divided voices — updated scope

The user requests Tenor 1 and Tenor 2 together on one pitch grid, using simultaneous capsules, rather than separate staffs or separate scores. Independent voice rhythms must be preserved. The Rachmaninov example uses English lyrics, eighth-note ACN beats, a four-dot incomplete opening measure, 4/4 through measure 19, 6/4 in measures 20–25, and 4/4 again from measure 26. The shared-grid prototype aligns beat positions across voices, merges coincident unisons, and aligns matching lyrics below both voices. Source meters remain unchanged: their dotted examples now contain 8, 12, and 8 dots respectively. Dense divisi engraving remains subject to visual review.

### Slur and tie placement — confirmed

Slurs and ties retain their traditional curved appearance. In unison and upper voices they appear above the notes. In divisi, lower-voice arcs appear below their capsules and above the lyrics. This supersedes the earlier always-above rule. Both ties and slurs extend from the first dot of their starting event to the last dot of their ending event, covering all dots represented by the connected notes. Render the explicit semantic spans; do not infer extra arcs from lyric syllables or shared capsules. The prototype uses black tapered curves above the covered capsules, with enclosing slurs above shorter arcs. A tie enclosed by a slur that shares its first or last note is not drawn separately; the slur covers it (Star Carol m. 70 “Ma-ry!” slurred through its tie into m. 71; m. 6′ “glo-ry,” slurred from the tied “glo”). Arc endpoints follow the pitches of their respective notes with equal vertical clearance above the capsules. Different endpoint pitches therefore produce a sloped arc; its arch clears the full capsule envelopes, including padded leading and trailing edges, as well as intervening notes. Arcs occupy the closest position to the notes on their assigned side. When an inner note stands above both endpoints, the arc instead peaks directly over that note (the middle of a run of equally high notes), just above its capsule. It is drawn as two smooth curves meeting level at the apex, a little above that capsule (provisional: 7 units). Their handles at the apex are scaled so both sides bend equally there, so the peak has no sharp corner. Only dot centers are cleared, so a capsule corner may be slightly clipped. An end near the peak need not drop all the way to its note: it still ends over that note, but falls from the apex no more steeply than a provisional average slope of 0.12, so it may sit higher above the note (user-confirmed, Bogoroditse Devo m. 4). This applies when the arc both starts and ends on the system. Dynamics, hairpins, fermatas, and other markings belong above the arcs. They clear the arc's actual height over their own horizontal span, not its peak, so a mark touching an arc's low end stays low (Bogoroditse Devo mm. 16, 22). A hairpin clears an arc by its visible wedge, not its translucent backing. The clearance grows with the wedge's opening at each point: a closed tip may come within 2 units of the arc, while an open end keeps half its opening again in addition (user-confirmed, Bogoroditse Devo m. 12 lower and m. 16 higher). Overlapping symbols and their backgrounds move upward together. An arc displaced by a shorter arc rises only as far as its own curve needs to clear that arc's curve, not as if its whole span were as low as its lowest end (confirmed, user, Rutter Gloria mm. 194–196: the slur from "glo" over the tie into m. 196 stays close to the notes). Spans continue across systems/pages. Exact arch height and clearance remain rendering choices for review.

Time-signature change capsules span the full width of their measure. Their two vertical end lines align with the beginning and ending barlines, retaining the small white gaps between the capsule and its end lines. This applies to every score.

**Time-signature change capsules show the ACN beat count, a times symbol, and one dot (“8 × ●”) (confirmed, user)**, instead of the count followed by every dot, to reduce visual busyness. The capsules keep their full measure width. Centering the group and its size are provisional. This supersedes the count-plus-all-dots form. Pitch-index beat examples retain all their dots and no count.

**Tie chains under one slur (user, Rutter Gloria Finale mm. 167–168, 175–176, 183–184, 191–192):** a held pitch written as a chain of tied notes draws one arc per tie, side by side (Gloria mm. 255–261). Where the score has a slur spanning exactly that chain (every consecutive pair it covers is tied), the slur's single arc replaces all of the chain's tie arcs. The ties remain in the data, so the note is still held in MIDI.

### Connectors — confirmed appearance, meaning open

**Connectors (user, Rutter Gloria Finale mm. 165–166, both tenor voices):** a span `{"kind": "connector", "from": …, "to": …}` joining two consecutive sung notes is drawn as a simple straight black line from the right end of the first capsule (at its center height) to the left end of the next, with a filled arrowhead at the second capsule. Across a system break, each half runs to the system edge at the midpoint height and only the second half carries the arrowhead. Where a unison note divides, a connector in each voice from the shared capsule draws the traditional divisi diverging arrow (user, Gloria Finale mm. 164–165). A connector ends its capsule, so where one voice keeps the pitch (Gloria Finale mm. 173–174) its arrow runs level across the gap; it does not end a sustained syllable's underscore. A connector may end on a rest: when that rest is drawn by the first voice (below), the arrow points at the rest's first dot (Gloria Finale m. 168, Tenor 2 up to Tenor 1's rest). Stroke width (1.2), arrowhead size (6 × 5 units), and the break treatment are provisional. **Open question:** ACN does not yet define the connector's musical meaning (for example glissando or portamento); MIDI ignores it.

### Twelve-beat measure subdivision

Display full twelve-ACN-beat measures as two six-beat groups separated by a light gray dotted vertical line (dots twice the barline width, gaps twice the dot length), so it is not mistaken for a measure bar. Preserve the original measure number, source meter, duration, and event times. At the change into this grouping, show one “6 × ●” capsule below the first half, aligning its end lines with the opening barline and subdivision barline. Pitch-index examples in this meter also show the six-beat group. A syllable starting on the seventh beat keeps its text clear of the dotted line: its dot moves right as needed (Bogoroditse Devo m. 24, “SAH”). This supersedes the full-width twelve-dot change indicator; other meter-change indicators retain their existing behavior.

**12/8 dotted-quarter groups (confirmed, user, O Holy Night mm. 34–45):** in a full 12/8 measure, each six-beat half is further divided into two three-beat groups by a shorter dotted line of the same style, between dots 3–4 and 9–10, stopping two staff spaces (four semitones) short of the top and bottom staff lines. These measures have no white rest dividers; the dotted lines group the rests. Rests shrunk to one dot or drawn as multi-measure rests get no group lines. Twelve-beat measures in other meters (Bogoroditse Devo 6/4, eighth-note beats) are unchanged.

**Shared divisi rests (confirmed, user, Rutter Gloria Finale mm. 168–169):** a rest in a lower voice that falls entirely within rests of the first voice is not drawn; only the first voice's rest capsule appears, and the lower rest takes its row (for connectors). Lower-voice rests while the first voice sings are unchanged. When a lower voice's connector leads into such a rest, the first voice's rest continues its preceding sung capsule, so the arrow lands in that capsule's continuation (user, Gloria Finale mm. 168, 176, 184, 192).

Lower-voice arc placement is determined by overlapping sounding pitches, not voice numbering. Shared lyrics move below the lower arcs as needed; all syllables of a word retain a shared baseline. Arc clearance participates in pagination, including spans crossing systems or pages.

For a sustained syllable, use text clearance at its lyric-bearing note and continuation-stroke clearance at later notes. Lower continuation notes need not reserve the full height of text that does not appear beneath them. Keep the word and its extension on one baseline, below all capsules with the configured clearance. Lower divisi arcs still take precedence over lyric placement.

With automatic measure packing, the final system is not stretched across the page (confirmed for any number of measures; No Small Wonder mm. 47–48). Each of its measures uses the typical (median) width of earlier measures with the same ACN beat count and duration, bounded below by its content requirements. Its pitch lines end at the final barline rather than continuing across unused page width. If those widths would overfill the line, it is justified like other systems. A hairpin ending at the last barline of a system stops at its capsule, like any other measure-end hairpin; only a hairpin continuing onto the next system runs to the staff edge.

Score-wide `musicMeasuresBelowFit` (default 0) leaves that many measures for the next staff after automatic packing fills each staff, keeping at least one; the remaining measures are justified wider. A final staff that already holds the remaining measures is unchanged. No Small Wonder uses 1 because its music spills onto page 2 anyway.

**Explicit system breaks (confirmed, user, Rutter Gloria m. 193):** a measure with `newSystem: true` always begins a new system. Packing is otherwise unchanged; `musicMeasuresBelowFit` does not move measures off a staff that ends at such a break, the lone-final-measure rule does not pull a measure across it, and a multi-measure rest does not continue across it. This is the only measure-specific layout field, used only at the user's request.

**One-off lyric raise (confirmed, user, Bogoroditse Devo m. 24):** a lyric may carry `raise`, a number of pitch spaces by which that syllable is moved up (negative moves it down) after all automatic placement. Hyphens and extensions follow it. It is not a rule and is added only where the user asks for a one-off; Bogoroditse Devo m. 24 "spa" has `raise: 1.5`, halfway between "KOH" and "SAH".

**Sections (confirmed, user, Rutter Gloria Finale):** a measure may carry `section`, a one-line section title such as "Finale". It is musical content, not a layout override. That measure always begins a new system, with the same packing consequences as `newSystem`. The title is centered above the system in bold serif type, 18 units, with 34 extra units of space above the staff. Measure numbering restarts there: the displayed number is the measure's `sourceNumber` (or 1), without the repeat primes, and later measures count on from it. A multi-measure rest never continues across a section start.

**No lone measure before a forced break or a multi-measure rest (confirmed, user, Rutter Gloria mm. 142, 177):** suppose the measures from a staff's start up to a `newSystem` measure, a section measure, or a multi-measure rest need two staffs only because of their first measure. Then that first measure joins the end of the previous staff, whose measures may be squeezed up to 10% below their minimum widths. The squeeze comes first from that staff's whole-measure rests, down to 80% of their width (Gloria mm. 138–140), and then from all its measures by duration. (Gloria: m. 142 joins mm. 136–141, so mm. 143–149 share a staff and the 11-bar rest begins the next.) The rest then share one staff. (Gloria: m. 177 ends the m. 167 staff, so the 7-bar rest through m. 192 share one staff under the Altos and Basses cue instead of leaving m. 192 alone before m. 193.) The 10% limit is provisional. The last system before a section is not stretched across the page; like the final system, its measures take their typical widths and its staff ends at the barline (user, Gloria mm. 261–268).

Automatic system packing avoids a lone final measure by moving the preceding measure onto the final system when both fit, without measure-specific breaks or renumbering.

### Cue staves for other parts — confirmed concept, provisional geometry

**Confirmed (user, O Holy Night):** to help the singer with entrances, portions of another part (the soloist) may be shown in **traditional notation on a very small stave above the ACN staff**. The singer's own part keeps its ACN rest capsules with white dots underneath. A cue covers only the chosen measures; elsewhere only the ACN staff is printed (O Holy Night mm. 27–30 cued, 31–33 tenor only).

- Semantic data: `part.cues[]`, each `{ name, clef: "treble" | "bass", measures: [{ measure, keySignature, events }], spans }`. Cue events use spelled sounding pitches (`step`, `alter`, `octave`), with optional `chord` pitches sounding with `pitch` (one stem, one lyric), traditional durations (plain or single-dotted whole through sixteenth, or a whole-measure rest), and lyrics. Each cue measure must fill the ACN measure of the same number. Cues are musical content, not layout overrides; they never sound in MIDI.
- A measure with a cue keeps all its rest dots (it is not condensed or merged into a multi-measure rest), so cue notes line up with the ACN beats.
- **Cue staves are gray (confirmed, user).** The renderer applies one gray to the whole cue, including lyrics and label; that extension and the shade `#808080` are provisional.
- **A cue stave is labeled with the part it shows (confirmed, user).** One score may cue different parts in different measures: O Holy Night mm. 27–41 are labeled “Soloist” and mm. 50–54 “Women”.
- **Opening measures may show only the other part (confirmed, user, As the Dark Awaits the Dawn mm. 1–10):** the Soprano/Alto line is printed without ACN staves, the ACN index comes just before m. 11, and the tenor's ACN continues from there. Score-wide layout setting `openingCuesAlone: true` (default `false`) applies this to the run of whole-measure rests that opens a score, as far as each has a cue. Lines fill the page width. Provisional: since no ACN time-signature capsule is present, traditional time signatures are printed at the start and at each meter change; each line has its first measure's number and the part name; the opening metronome stays above the first line as an ACN capsule; other directions in those measures are not shown.
- **An all-rest ACN staff under a cue is half height (confirmed, user, Rutter Gloria mm. 185–192).** When a staff has a cue and every one of its measures is rest, its pitch rows, barlines and rest dots are drawn at 50% of the usual vertical spacing (dots and capsules keep their size; a capsule's **top edge** touches the same pitch line as on a full staff, e.g. a G3 rest's top at the G+3 line as in m. 193), and the following staves move up by the space saved. A staff carrying the pitch index keeps full height, since the index needs every row (implementation choice). A staff with any sung note keeps full height.
- **The soloist's clef appears only on page 1 (confirmed, user), on its first stave.** The renderer shows it on the first cue stave in the score only; a later cue from a different part in the same clef does not add one (O Holy Night m. 50, Women). This supersedes showing it on the first stave of every page.
- **A clef reappears when it changes (confirmed, user, Go Where I Send Thee; Rutter Gloria m. 203).** Cues may be in treble or bass clef. A cue stave shows its clef when it is the first cue stave or its clef differs from the cue stave before it (Go Where I Send Thee: Bass m. 17, Alto m. 21, Bass m. 61; Gloria: Basses m. 203 after treble cues); a later stave in the same clef shows none (Soprano m. 23, Soprano & Alto m. 59).
- **Bass-clef cues (confirmed, user, Rutter Gloria mm. 203–206, Basses).** A cue may use `clef: "bass"`; notes are placed from the G2 bottom line, with the Noto Music F clef. A cue that stops mid-phrase may end its last lyric with an ellipsis, written into the lyric text ("o, ...").
- **Simultaneous parts share one cue stave as chords (confirmed, user, Go Where I Send Thee mm. 59–60):** the divided Sopranos and the Altos, in identical rhythm, are one “Soprano & Alto” stave of three-note chords. Rendering (provisional): one stem, away from the head farthest from the middle line; heads a second apart move across the stem; accidentals stack in columns (a new column within a sixth); dots for every head; a tie for each pitch held into the next chord, upper half curving up and lower half down.
- **Lead-in rest before a cue (user, Go Where I Send Thee m. 16):** the score-wide setting `cueLeadInRests` (default 0) keeps that many whole-measure rests just before a cued measure in full, with every rest dot, outside any condensed rest or multi-measure rest. With 1, the tacet mm. 1–15 are one multi-measure rest and m. 16 is a full rest bar before the Bass cue. O Holy Night keeps its confirmed 26-bar rest running up to the cue (default 0).
- **Soloist staves show no key signature (confirmed, user).** Altered notes carry accidentals instead, once per pitch per measure, with a natural if cancelled later in that measure. The original's key signature stays in the score as `keySignature` but is not drawn (O Holy Night mm. 50–54, A major in the original).
- Prototype rendering (provisional): 4.5-unit staff spaces; treble clef (where shown) just left of the first cued barline, with the part name in small italics above; noteheads at their ACN beat positions, nudged apart only to keep noteheads, accidentals and lyrics clear; beams by beat (dotted quarter in compound meters; two eighth pairs in one half of a 4/4 bar join); accidentals by traditional rules within the measure; slurs clear the stems and beams of the notes beneath them (Rutter Gloria mm. 186–188); italic serif lyrics (9 pt) under the cue stave with hyphens and extender lines. Cued measures widen when the cue needs more room. A system with a cue moves down by the cue's height. **Nothing of the ACN staff should rise above the cue stave (confirmed, user, Rutter Gloria). In a cued measure, a dynamic on a note stays above it as usual when it clears the cue's stave, notes and words (m. 141 *mf*). If it would meet the cue, it sits just left of that note's capsule instead, level with it, reaching back into the previous measure if need be (m. 131 *f* before "Lau"). Ties and slurs touching a cued measure curve below the capsules (m. 133).** Boxed rehearsal numbers are the one exception: they sit above the cue, 6 units farther above its top line than their usual distance above an ACN staff, and step just right of the cue's part name when they would meet it (confirmed, user, Gloria [5], [9], [10]; the 6 units are provisional). Any other mark that still meets the cue (hairpins, fermatas) also moves above it; no current score has one. **Measure numbers stay just above the ACN staff, as on any staff, beneath the cue (confirmed, user, Rutter Gloria). When a cue opens the staff, its first word and note move right just enough to clear the number; the cue does not rise (Gloria mm. 129 "Lau-", 143).** **The singer's own expression and tempo words in a cued measure stay just above the ACN staff's top line, between it and the cue stave (confirmed, user, Rutter Gloria m. 205 "poco a poco cresc.")**; the cue rises by one 20-unit text row (plus the rehearsal-box lift if that measure has a rehearsal letter) to make room. An opening tempo word printed above the pitch index is unaffected. This also moves O Holy Night m. 27 "Begin Build" below its cue.
- Cues work together with divisi (additional voices; Rutter Gloria). Not yet supported: clefs other than treble and bass (including treble-8), tuplets, two independent rhythms on one cue stave, more than one cue part in the same measure, dynamics in cues, key changes inside a cue run (a new run starts instead).
