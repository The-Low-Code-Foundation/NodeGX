---
title: "Charts"
---

Four visual nodes. **Bar Chart**, **Line Chart** and **Sparkline** draw from an array;
**Gauge** draws one number as an arc.

## Wire it up in ninety seconds

1. Drop a **Static Data** node on the canvas and put an array in it:

   ```json
   [
     { "month": "Jan", "revenue": 32 },
     { "month": "Feb", "revenue": 48 },
     { "month": "Mar", "revenue": 41 },
     { "month": "Apr", "revenue": 67 }
   ]
   ```

2. Drop a **Bar Chart** and wire `Static Data → Items` into `Bar Chart → Series`.
3. Set **Value Key** to `revenue` and **Label Key** to `month`.

That is the whole chart. The same three steps work with an **Array** node, with a
query result, or with anything else that publishes an array.

A **Line Chart** is wired the same way: `Items → Series`, Value Key, Label Key.

If the rows are plain numbers (`[3, 1, 4, 1, 5]`), leave **Value Key** empty.

## The ports that are decisions, and the ones that are not

Everything you would want to change from the graph is a port: the colours, the
gaps, the radius, the baseline, the ceiling, whether labels show. They default to
your project's design tokens (`var(--primary)`, `var(--space-2)`,
`var(--radius-sm)`), so a chart looks like the rest of your app without being
told to.

What is deliberately **not** a port is any rule about what the numbers mean. There
is no "red when negative" and no number formatting. Those are decisions, they
belong in the graph where they are visible, and an **Expression** or **Function**
node makes them there — then wires the answer into `Bar Colour` or into the row
data itself.

### Scale

**Auto Scale** is on by default: the tallest bar is the largest number. Turn it
off and set **Baseline** and **Ceiling** by hand when two charts have to be read
against each other — with Auto Scale on, two charts of different data have two
different ceilings and comparing their bar heights means nothing.

With Auto Scale on, Baseline and Ceiling are still honoured as a floor and a
ceiling the data may widen, never narrow.

### Gaps

A row whose value is not a finite number draws **nothing** at that position, not
a zero. A zero is a claim about the data; a gap is a claim about our reading of
it. The sparkline joins the line straight across a gap.

### The Line Chart and gaps

The Line Chart puts each point at the centre of its column, so the label under it
lines up without anything being measured. Unlike the Sparkline, it **breaks the
line at a gap** instead of joining across it: with a label under every point, a
line drawn through a missing month would show a reading nobody took. A point with
gaps on both sides is drawn as a dot.

## The Gauge

Wire a number into **Value**. The arc runs from **Start Angle** to **End Angle**,
in degrees clockwise from twelve o'clock: the default `-135 → 135` is a classic
dial, `-90 → 90` is a half dial (and the gauge is then only half as tall), and
`0 → 360` is a full ring. **Thickness** is a percentage of the gauge's width, so
the ring keeps its proportions at any size.

| Value | What you see |
|---|---|
| between Minimum and Maximum | the arc that far round |
| above Maximum | a full arc, and the real number in the middle |
| below Minimum | no arc, and the real number |
| not a number (empty, `NaN`, `"abc"`) | no arc, and **Empty Text** (`—`) |
| Minimum equal to Maximum | no span to divide: empty at that value, full above it |

The number is shown as it arrives. To add a unit or round it, make that decision
in the graph (a **String Format**, an **Expression**) and wire the result into
**Value Text**.

This is the meter issue #39 built from a `Circle` with a wired arc, which the
export refused: a Circle's arc is worked out when the app is generated, so a value
that arrives later has nowhere to go. The Gauge works its arc out when it draws.

## What a screen reader hears

The Bar Chart and the Line Chart are each an image whose name reads the numbers
out, with their labels ("Bar chart, 4 bars: Jan 32, Feb 48, …", "Line chart, 4
points: …"). The Sparkline has no labels, so its name is the numbers alone, in
order ("Sparkline, 4 points: 32, 48, 41, 67"). A gap is read as "no value", never
as a zero. The Gauge is a `meter`: its name is **Label**, and its value and scale
are read out. All four take an **Accessible Label** for when you would rather say
what the chart means ("Revenue doubled since January").

## What the Bar Chart sends back

| Output | What it is |
|---|---|
| **Bar Selected** | A signal, when somebody clicks a bar |
| **Selected Index** | Which bar, from 0 |
| **Selected Value** | The number that bar was drawn from |
| **Selected Label** | The label under it |

The three values are published before the signal fires, so a graph that reads
Selected Value off the signal finds the new value already there.

The Line Chart sends back the same three values and a **Point Selected** signal,
in the same order, when somebody clicks a point's column. Wire its Selected Value
into a Gauge and the dial shows the month you picked.

## It exports

A chart built out of Groups with a wired `width` does not survive a React export:
a wired structure port means the rendered shape is not static, and the export
refuses the node rather than emit something that would be wrong. That is
[issue #39](https://github.com/The-Low-Code-Foundation/NodeGX/issues/39), and it
is why this kit exists.

These nodes are not subject to that refusal. A kit node's wired inputs become
ordinary React props and this file is copied into the exported repo and run
there — so the chart you see in the editor preview, in a deploy and in an
exported Next.js app is the *same source*, not three implementations kept in
step by hand.

⚠️ **The cost, stated plainly:** a kit is not in the node picker until somebody
installs it. If you have not installed this one, there is still no chart node.

## Editing it

`index.js` is hand-written, in one file, with no build step. Open it and change
it — it is yours after install. `types/node-kit.d.ts` sits next to it, so any
editor that speaks TypeScript autocompletes the port definitions with no npm
install and no tsconfig.

Two things in there are load-bearing and easy to undo by accident:

- **No `frame:` and no `inputCss`.** Both would give the node the editor's shared
  Layout ports — which the React export does not read. A size set through one
  would apply in the editor and be absent from the export. Size arrives on
  `Chart Height` / `Chart Width`, which are ordinary `inputProps`, so the two
  renders cannot disagree.
- **Nothing measures itself.** No bounding boxes, no `ResizeObserver`. The bars
  are percentage heights, the sparkline and the line chart are a stretched
  `viewBox` with `vector-effect: non-scaling-stroke`, and the gauge is a `viewBox`
  whose height follows from its width — so all four are correct on the first frame
  at whatever width the box happens to be, including in a server-rendered page,
  where there is no box to measure yet.
