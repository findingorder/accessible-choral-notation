# Liturgical Dates on Covers

**Status:** Implemented in `src/liturgical.ts`; tested in `tests/liturgical.test.mjs`. Decision record: D-034 in `docs/DECISIONS.md`, which supersedes D-030.

A cover's dedication can contain `{year}` and `{date}`. `{year}` becomes the year in Roman numerals (`MMXXVI`). `{date}` becomes a phrase that places the day in the church year, following the seasons of the **1928 (American) Book of Common Prayer**:

```text
This year of our Lord *{year}* {date}
→ This year of our Lord MMXXVI on the Saturday
  in the Last Week of Trinitytide
```

The cover setting `date` selects the day: `"today"` (the day of rendering, the default) or a fixed `YYYY-MM-DD`, which keeps a cover stable across re-renders.

## Source

The season structure and rules come from the 1928 Book of Common Prayer, as transcribed by the Society of Archbishop Justus (justus.anglican.org/resources/bcp/1928/). That transcription describes itself as "formatted as the original". Two files were used:

- `Calendar&Tables_1928.pdf`: "Tables and Rules for the Movable and Immovable Feasts", the Table of Feasts, the Table of Fasts, and the Tables of Precedence.
- `Propers.pdf`: "The Collects, Epistles and Gospels to be used throughout the Year". This gives the names of the Sundays and holy days and the season headings.

### Season headings in the book

The Collects are grouped under ten printed headings, in this order:

1. ADVENT SEASON
2. CHRISTMASTIDE
3. EPIPHANY SEASON
4. PRE-LENTEN SEASON
5. LENTEN SEASON
6. PASSIONTIDE
7. EASTERTIDE
8. ASCENSIONTIDE
9. WHITSUNTIDE
10. TRINITY SEASON

These headings appear only in the Propers. The Calendar and Tables of Precedence do not name seasons.

### Rules for the movable feasts (quoted)

> EASTER DAY, on which the rest depend, is always the First Sunday after the Full Moon, which happens upon or next after the Twenty-first Day of March; and if the Full Moon happen upon a Sunday, Easter Day is the Sunday after.
>
> But NOTE, That the Full Moon, for the purposes of these Rules and Tables, is the Fourteenth Day of a Lunar Month, reckoned according to an ancient Ecclesiastical computation, and not the real or Astronomical Full Moon.
>
> Advent Sunday is always the nearest Sunday to the Feast of St. Andrew, whether before or after.
> Septuagesima Sunday is Nine Weeks before Easter.
> Sexagesima Sunday is Eight Weeks before Easter.
> Quinquagesima Sunday is Seven Weeks before Easter.
> Quadragesima Sunday is Six Weeks before Easter.
> Rogation Sunday is Five Weeks after Easter.
> Ascension Day is Forty Days after Easter.
> Whitsunday is Seven Weeks after Easter.
> Trinity Sunday is Eight Weeks after Easter.

Other relevant provisions:

- **Rogation Days:** "The three Rogation Days, being the Monday, Tuesday, and Wednesday before Holy Thursday, or the Ascension of our Lord."
- **Sundays after Trinity:** the Propers provide 24 of them plus "The Sunday next before Advent". The rubric reads: "If in any year there be twenty-six Sundays after Trinity, the service for the Sixth Sunday after the Epiphany shall be used on the Twenty-fifth Sunday. If there be twenty-seven, the service for the Sixth Sunday after the Epiphany shall be used on the Twenty-sixth, and the service for the Fifth Sunday after the Epiphany on the Twenty-fifth. If there be fewer than twenty-five Sundays, the overplus shall be omitted."
- **Sundays after the Epiphany:** up to six are provided.

## Computing the dates

All dates are calendar days; times and time zones play no part. Fixed points:

| Day | Rule | Implementation |
| --- | --- | --- |
| Easter Day | First Sunday after the ecclesiastical full moon on or after 21 March | Gregorian computus (anonymous Gregorian algorithm), `easter(year)` |
| Advent Sunday | Nearest Sunday to St. Andrew (30 November) | The fourth Sunday before Christmas, which always falls 27 November – 3 December, so the two rules agree |
| Septuagesima | Easter − 63 days | |
| Sexagesima | Easter − 56 | |
| Quinquagesima | Easter − 49 | |
| Ash Wednesday | Easter − 46 | |
| First Sunday in Lent | Easter − 42 | |
| Passion Sunday (Fifth Sunday in Lent) | Easter − 14 | |
| Palm Sunday | Easter − 7 | |
| Rogation Sunday (Fifth Sunday after Easter) | Easter + 35 | |
| Ascension Day | Easter + 39 (the book's "Forty Days", counting Easter Day) | Always a Thursday |
| Whitsunday | Easter + 49 | |
| Trinity Sunday | Easter + 56 | |
| The Epiphany | 6 January | |
| Christmas Day | 25 December | |

## Seasons

Each season begins on the first day listed under its heading in the Propers. It ends the day before the next season begins.

| Season (book heading) | Name used on covers | Begins | Ends |
| --- | --- | --- | --- |
| ADVENT SEASON | Advent | Advent Sunday | 23 December (24 December is "Christmas Eve") |
| CHRISTMASTIDE | Christmastide | Christmas Day, 25 December | 5 January |
| EPIPHANY SEASON | Epiphanytide | The Epiphany, 6 January | Saturday before Septuagesima |
| PRE-LENTEN SEASON | Pre-Lent | Septuagesima Sunday | Tuesday before Ash Wednesday |
| LENTEN SEASON | Lent | Ash Wednesday | Saturday before Passion Sunday |
| PASSIONTIDE | Passiontide | Passion Sunday | Easter Even |
| EASTERTIDE | Eastertide | Easter Day | Wednesday before Ascension Day |
| ASCENSIONTIDE | Ascensiontide | Ascension Day | Saturday before Whitsunday |
| WHITSUNTIDE | Whitsuntide | Whitsunday | Saturday before Trinity Sunday |
| TRINITY SEASON | Trinitytide | Trinity Sunday | Saturday before Advent Sunday |

Seasons are named in their "-tide" form, at the user's direction ("Trinitytide", not "Pentecost"). Advent, Pre-Lent, and Lent keep their plain names; "Adventtide" and "Lententide" are rare. That choice is provisional.

## Weeks

A liturgical week begins on Sunday. Within a season, the weekdays after the season's Nth Sunday fall "in the Nth Week" of it, so week numbers match the book's Sunday names: the Fifth Week of Epiphanytide begins on the Fifth Sunday after the Epiphany. The week before Advent is "the Last Week of Trinitytide", whatever its number.

Weekday phrases put the day and the week on separate lines, as on the user's original covers: `on the Saturday` / `in the Last Week of Trinitytide`. Sundays and named days take one line.

## Phrases

### Advent

| Day | Phrase |
| --- | --- |
| Sundays | on the First (… Fourth) Sunday in Advent |
| Weekdays | on the Thursday / in the Third Week of Advent |

### Christmastide

| Day | Phrase |
| --- | --- |
| 24 December | on Christmas Eve |
| 25 December | on Christmas Day |
| 26 December – 5 January | on the Second (… Twelfth) Day of Christmas |

The Sundays after Christmas Day and the Circumcision (1 January) are not named; the Twelve Days take precedence in the phrase.

### Epiphanytide

| Day | Phrase |
| --- | --- |
| 6 January | on the Feast of the Epiphany |
| Days before the first Sunday after it | on the Thursday after the Epiphany |
| Sundays | on the First (… Sixth) Sunday after the Epiphany |
| Weekdays | on the Tuesday / in the Second Week of Epiphanytide |

### Pre-Lent

| Day | Phrase |
| --- | --- |
| Sundays | on Septuagesima Sunday · on Sexagesima Sunday · on Quinquagesima Sunday |
| Weekdays | on the Tuesday / in the Week of Sexagesima |

### Lent

| Day | Phrase |
| --- | --- |
| Ash Wednesday | on the first day of Lent (the user's confirmed wording, kept from the earlier rules) |
| Thursday–Saturday after it | on the Thursday after Ash Wednesday |
| Sundays | on the First (… Fourth) Sunday in Lent |
| Weekdays | on the Wednesday / in the Fourth Week of Lent |

### Passiontide

| Day | Phrase |
| --- | --- |
| Fifth Sunday in Lent | on Passion Sunday |
| Weekdays after it | on the Wednesday / in the First Week of Passiontide |
| Sunday before Easter | on Palm Sunday |
| Monday–Wednesday | on the Monday (Tuesday, Wednesday) before Easter |
| Thursday | on Maundy Thursday |
| Friday | on Good Friday |
| Saturday | on Easter Even |

### Eastertide

| Day | Phrase |
| --- | --- |
| Easter Day | on Easter Day |
| Monday–Saturday after | on the Tuesday in Easter Week |
| Sundays 1–4 | on the First (… Fourth) Sunday after Easter |
| Fifth Sunday | on Rogation Sunday |
| Weekdays | on the Tuesday / in the First (… Fifth) Week of Eastertide |

The Rogation Days (Monday–Wednesday before Ascension) fall in the Fifth Week of Eastertide and are not named separately.

### Ascensiontide

| Day | Phrase |
| --- | --- |
| Ascension Day | on Ascension Day |
| Friday–Saturday after | on the Saturday after Ascension Day |
| Sunday | on the Sunday after Ascension Day |
| Weekdays after it | on the Tuesday / in Ascensiontide |

### Whitsuntide

| Day | Phrase |
| --- | --- |
| Whitsunday | on Whitsunday |
| Monday–Saturday after | on the Tuesday in Whitsun Week |

### Trinitytide

| Day | Phrase |
| --- | --- |
| Trinity Sunday | on Trinity Sunday |
| Weekdays after it | on the Tuesday / in the Week of Trinity Sunday |
| Sundays | on the First (… Twenty-Seventh) Sunday after Trinity |
| Weekdays | on the Tuesday / in the First (…) Week of Trinitytide |
| Sunday before Advent | on the Sunday next before Advent |
| Weekdays before Advent | on the Saturday / in the Last Week of Trinitytide |

Sundays after Trinity are numbered by date. When a year has 25–27 of them, the later ones keep their numbers on covers, even though the book borrows the Epiphany propers for them.

## Worked examples (2026, Easter 5 April)

| Date | Phrase |
| --- | --- |
| 11 January | on the First Sunday after the Epiphany |
| 1 February | on Septuagesima Sunday |
| 18 February | on the first day of Lent |
| 22 March | on Passion Sunday |
| 4 April | on Easter Even |
| 10 May | on Rogation Sunday |
| 14 May | on Ascension Day |
| 24 May | on Whitsunday |
| 31 May | on Trinity Sunday |
| 21 November | on the Saturday / in the Twenty-Fourth Week of Trinitytide |
| 22 November | on the Sunday next before Advent |
| 28 November | on the Saturday / in the Last Week of Trinitytide |
| 29 November | on the First Sunday in Advent |

## Change from the earlier rules

Before D-034, covers followed the 1979 Prayer Book seasons, as on the user's PowerPoint covers ("in the Twenty-Fifth Week after Pentecost", "in the Fifth Week after Epiphany"). Under the 1928 rules:

- "after Pentecost" becomes "of Trinitytide". Trinity Sunday is the first Sunday after Pentecost, so Trinitytide week numbers are **one lower** than the old Pentecost numbers: 16 November 2023 was "the Twenty-Fourth Week after Pentecost" and is now "the Twenty-Third Week of Trinitytide".
- Epiphanytide ends at Septuagesima, nine weeks before Easter, not at Ash Wednesday. The three weeks between them are Pre-Lent.
- Lent hands over to Passiontide on Passion Sunday, two weeks before Easter.
- Ascensiontide and Whitsuntide are distinct seasons.
- Sundays take the 1928 names ("Sunday in Advent", "Sunday after the Epiphany", "Sunday next before Advent").

## Provisional choices

These are implementation choices awaiting the user's confirmation:

- Plain names for Advent, Pre-Lent, and Lent rather than "-tide" forms.
- "in Ascensiontide" for weekdays after the Sunday after Ascension Day.
- "in the Week of Trinity Sunday" and "in the First Week of Passiontide".
- "Christmas Eve" for 24 December, inside the Advent Season.
- Holy days (the Circumcision, saints' days, Ember and Rogation Days) are not named.
