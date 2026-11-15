# Set logging and weekly comparisons

Open **Workout → an exercise → Log sets**. Record each finished set with hold duration in seconds, external load in kilograms, reps, or reps plus load. Timed weighted holds support an optional external load too. A blank load alongside reps means bodyweight. Saving keeps the form open for the next unused set number. Today's entries can be edited or removed; older sessions are read-only.

**Progress → Training → Weekly set progress** compares Monday-based calendar weeks. The default shows this week so far against the complete preceding week and explicitly marks the current week as incomplete. The picker also compares the last completed week with the week before it.

- Hold cards compare best single-set hold and total logged hold time, grouped by the same exercise, workout day and external load.
- Load cards compare heaviest logged external load, displaying reps at that load alongside it. A heavier load with fewer reps is not presented as a like-for-like strength gain.
- Bodyweight rep-only cards compare best reps.
- Set and session counts provide recording context. Missing records remain unknown, not zero. More total hold time may reflect extra sets rather than a longer individual hold.

Per-set data is stored separately from workout completion. It never checks off exercises, reopens completed days, changes workout statistics or overwrites legacy best-set records. Earlier best-set records remain in a collapsed section in Training and beside the original exercise. Weekly set totals begin with the new individual-set logs; old best sets are not fabricated into complete sessions.

Set numbers are 1–30 per exercise/day, reps 1–1000, external load 0–1000 kg, and hold duration above 0 up to 3600 seconds. Each account can read and modify only its own entries. Re-saving a set number updates that entry instead of duplicating it. Account deletion removes the new set records. A capped weekly read shows an incomplete-overview message rather than partial totals; exercise history displays the latest 6 weeks (up to 60 older entries in the UI).

No Android rebuild is required: the existing Preview app loads the updated web interface. No AI or new product dependency is used.
