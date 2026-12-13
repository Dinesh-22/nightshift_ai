# Dashboard design system v1

Use the [product journeys](PRODUCT_DESIGN.md) as the component inventory. Visual priority runs from outcome to reason to evidence. Use calm neutral surfaces, one blue primary action and status accents only where meaning changes. No decorative charts, marketing panels or artificial activity.

## Tokens and layout

Define primitive palette values as CSS variables. Map them to the semantic roles below for light and dark, then alias roles to component tokens in Tailwind and shadcn/ui. Components never select palette values directly. Default to OS preference, provide system/light/dark choice.

| Role | Light | Dark | Application |
| --- | --- | --- | --- |
| canvas | #F6F8FA | #101419 | page |
| surface | #FFFFFF | #181E26 | panels, dialogs |
| text | #17212D | #F1F5F9 | body |
| secondary | #475569 | #B6C2D1 | labels, timestamps |
| boundary | #64748B | #8493A8 | controls |
| action, focus, running | #164BC5 | #92B9FF | primary fill and links |
| on-action | #FFFFFF | #101419 | primary text |
| verified | #11643B | #6DE4AA | successful check |
| caution | #884500 | #FFBF69 | attention, uncertain usage |
| danger | #AE2035 | #FFA1AC | failed, destructive |

Primary button background aliases action, label aliases on-action. Hover adds an inset on-action outline, active adds a second inset line. Secondary uses surface/text/boundary. Destructive uses danger text and border on surface. Focus is a 2 px action ring with 2 px surface gap. Disabled controls remain readable and give a nearby reason. Busy controls keep width and expose aria-busy. Inputs use visible labels and linked errors. Use radius 6 px on controls and 10 px on dialogs.

Use system sans, system monospace for IDs and code, tabular numerals for money and time. Type size/line height in px at default zoom, expressed as rem in implementation, is 24/32 page, 18/26 section, 16/24 body, 14/20 table, 12/18 metadata. Weights 400, 500 and 600. Spacing scale 4, 8, 12, 16, 24, 32, 48 px. Minimum action target 44 × 44 px. Table rows at least 48 px.

At 1200 px and up use a 224 px rail, 32 px gutters and max 1280 px content. At 768–1199 use a collapsible navigation drawer and 24 px gutters. Below 768 use a single column with 16 px gutters, stacked evidence, full-width forms and a focus-safe action bar. Convert history rows to labeled lists, wrap identifiers, allow horizontal scroll only inside code or dense tables. Keep cancellation reachable without covering content.

## Interaction contract

| Component | Required variants and semantics |
| --- | --- |
| State badge | Text and icon. Clock for queued, play for running, checklist for verifying, check for succeeded, warning for blocked, cross for failed, hourglass for timed_out, pause for paused, stop for canceled. Draft and interrupted attempt have distinct neutral labels |
| Budget summary | Numeric known and reserved values, units and scope. Meter only for enforceable known limits. Warning with unknown count and explanation |
| Timeline | Ordered list, UTC datetime with local display, expandable details, polite batched status announcements. No forced scrolling |
| Check row | Name, outcome, duration, exit or signal, digest and disclosure. Distinguish unrun from passed |
| Confirmation | Titled dialog, consequence and explicit action verb. Focus the safe action, trap focus, Escape dismisses, restore invoking focus |
| Task form | Fieldsets, error summary linking to invalid fields, preserve input on conflict, no silent substitution or requeue |

Target WCAG 2.2 AA. Validate contrast ≥4.5:1 for body and ≥3:1 for controls, visible focus, logical tab order, skip link, route focus, 200% zoom and 320 px reflow. Use native elements before custom widgets. No color-only states. Suppress nonessential 120 ms transitions with reduced motion. Test both themes at 360, 768 and 1440 px, keyboard-only and screen-reader smoke, with long IDs, no data, failed checks, reconnect and uncertainty. Production loads backend data only. Demo fixtures always carry a persistent label.
