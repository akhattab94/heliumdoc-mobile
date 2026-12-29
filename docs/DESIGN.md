# Design principles

Follow this for every screen. Colours live in `theme.config.js`; `design.md` in the repo root holds the original screen list. If they disagree with this file, this file wins.

## Principles

1. **One main action per screen.** On the way to a booking it is always the next step to a confirmed time.
2. **Show the deciding facts early:** specialty, next free time, total price, distance, languages spoken.
3. **Calm and plain.** People may be ill or worried. Short words, no jargon, no alarm colours except for a real emergency.
4. **Say what happened and what to do next.** This applies to errors, empty lists and waiting states.
5. **Forgive.** Patients can go back, change or cancel without losing what they typed.

## Colour

Use tokens (`bg-primary`, `text-muted`), never hex codes in a component.

| Pair | Contrast | Use |
|---|---|---|
| foreground on background | 14.0 | All body text |
| primaryDark `#0F766E` with white | 5.5 | Buttons and teal text at normal size |
| muted on background | 4.6 | Secondary text |
| primary `#0D9488` with white | 3.7 | Large text and icons only |
| error `#EF4444` with white | 3.8 | Large text and icons only |
| warning `#F59E0B` with white | 2.2 | Icons only, never text |

Normal text needs at least 4.5 and large text at least 3. Colour never carries meaning alone; add a word or an icon.

## Type, space and touch

- Sizes: 32, 24, 20, 16, 14, 12. Body is 16. Nothing a patient must read is below 14.
- Spacing: 4, 8, 16, 24, 32. Cards use a 12 to 16 px radius.
- Every touch target is at least 44 by 44 px.
- Time slots, dates and filters must look tappable: a border or fill, plus a clear selected state.
- Text still fits when the phone's text size is set larger.

### `Pressable` ignores `className`

`lib/_core/nativewind-pressable.ts` switches off `className` on every `Pressable`. Classes put there do nothing, which leaves buttons with no background. Use `TouchableOpacity`, where classes work.

### Web pages are pre-built

A pre-built page does not know the screen width, the time, or the parameters in its link. Size with classes rather than `Dimensions`, and wait for `useHydrated()` before showing anything that depends on a parameter. `Alert.alert` does nothing on the web, so show messages on the screen.

## Arabic and right-to-left

- Every string a patient sees comes from a translation file, in both languages.
- Use `start` and `end`, not `left` and `right`. Back and next arrows flip; clocks, logos and phone numbers do not.
- Arabic runs taller. Allow a line height of at least 1.6.
- Show a doctor's Arabic name when the app is in Arabic (`nameAr`), falling back to the English one.

## Dates, times and money

- Show the clinic's local time, whatever the phone is set to.
- Write the weekday with the date: "Sun 4 Jan, 5:30 PM".
- Prices show the currency and the full total before the patient confirms.

## Finished means

Checked on a 390 px wide phone, in light and dark, in English and Arabic, with loading, empty, error and long-name states. Run the `verify` skill with `--ui` and look at the screenshots.
