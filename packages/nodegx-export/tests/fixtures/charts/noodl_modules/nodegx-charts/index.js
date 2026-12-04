// @ts-check
/**
 * NodeGX Charts — a node kit that draws charts from an array.
 *
 * ── Why this is a kit and not two core nodes ────────────────────────────────
 *
 * Issue #39: *"the parts of my dashboard that were actually charts were the
 * parts that did not survive export."* There is no chart node, so a chart is
 * assembled out of Groups whose `width` or `height` is wired — and a wired
 * structure port is exactly what the React export refuses, because the
 * rendered shape is then not static.
 *
 * A kit node has no such problem, and the reason is worth knowing before you
 * edit this file. A kit node is `role: 'custom'`: the export dispatches it
 * before it ever asks a visual node's "is this structure static" question, so
 * it never reaches the refusal. Its wired inputs are emitted as ordinary React
 * props and its own code is copied into the exported repo and run there. The
 * chart below therefore runs the SAME source in the editor preview, in a
 * deploy, and in an exported Next.js app — one implementation, three places,
 * by construction rather than by three people keeping three copies in step.
 *
 * GH39-LINEARC (2026-12-03) added the other two nodes #39 asked for: a **Line Chart**,
 * which reads a series exactly as the Bar Chart does, and a **Gauge**, whose arc is
 * worked out from a WIRED value when it draws — the meter #39 built from a Circle,
 * which the export refused because a Circle's arc is fixed when the app is generated.
 *
 * ⚠️ **The honest cost, and it is why this is a decision and not a fix:** a kit
 * is not in the node picker until somebody installs it. For anyone who has not,
 * *"there is no chart primitive"* is still true.
 *
 * ── The rule this file is written to follow ─────────────────────────────────
 *
 *   Ports are the product. JavaScript is the escape hatch.
 *
 * Every decision a person building a dashboard should be able to make is a
 * PORT: the colours, the spacing, the baseline, the ceiling, the labels. What
 * is deliberately NOT a port is any rule about what the numbers MEAN — no
 * thresholds, no "red when negative", no formatting. Those are decisions, they
 * belong in the graph where they are visible, and an Expression or Function
 * node makes them there.
 *
 * Colour and spacing ports default to design tokens rather than hex and pixels,
 * so a chart inherits the project's design system instead of fighting it.
 *
 * ── Two things this file deliberately does NOT use ──────────────────────────
 *
 * 1. **No `frame:`, and no `inputCss`.** Both would give the node the editor's
 *    shared Layout ports, which live in `inputCss` — and the export reads
 *    `inputProps` and `inputs` and *not* `inputCss` (`parse/kitSource.ts`
 *    `readDefinition`). A size set through a Layout port would therefore apply
 *    in the editor and be absent from the export: the same chart, two sizes.
 *    Size arrives on `chartHeight` / `chartWidth`, which are `inputProps`, so
 *    the two renders cannot disagree.
 * 2. **No measurement.** Nothing here reads a bounding box or installs a
 *    `ResizeObserver`. The bars are percentage heights in a flex row and the
 *    sparkline is a `viewBox` with `preserveAspectRatio="none"`, so both are
 *    correct at whatever width the box happens to be, on the first frame, with
 *    no layout pass to wait for. A chart that has to measure itself to be right
 *    is a chart that is wrong in a server-rendered page.
 */
(function () {
  // ✅ D19 — React is a global the runtime installs before this file runs. Read
  // it bare; never `window.React`. A server render (SSR/SSG) and a cloud
  // function have no `window`, so a kit that reaches for one throws at import,
  // is missing from the server-rendered HTML, and shows up only after the
  // browser hydrates — a mismatch that is silent unless you look for it.
  var h = React.createElement;

  // ── the one piece of shared reading ──────────────────────────────────────
  //
  // 🔴 Written once and used by both nodes on purpose. Two chart nodes that
  // each decided for themselves what "the numbers" are would eventually
  // disagree about a null, and the two charts on one dashboard would then
  // disagree about the same row. FLD-015 §4 AC5 is the same rule one level up:
  // two implementations of one piece of maths is the defect, not the tidy-up.

  /**
   * The numbers a `series` holds, in order.
   *
   * `series` is whatever the graph sent: a Static Data array, an Array node's
   * Items, a query result. Rows may be plain numbers or objects. `valueKey`
   * names the field when they are objects; when it is empty the row itself is
   * read as the number. Anything that is not a finite number becomes `null` —
   * a gap, not a zero, because a zero is a claim about the data and a gap is
   * a claim about our reading of it.
   *
   * @param {unknown} series
   * @param {string} valueKey
   * @returns {Array<number|null>}
   */
  function readNumbers(series, valueKey) {
    if (!Array.isArray(series)) return [];
    var key = typeof valueKey === 'string' ? valueKey.trim() : '';
    return series.map(function (row) {
      var raw = row;
      if (key !== '') {
        // An Object node's value lives under `.data`; a plain row is the object
        // itself. Reading only one of the two shapes is how a chart ends up
        // empty in front of somebody whose data is right there in the inspector.
        var bag = row && typeof row === 'object' && row.data && typeof row.data === 'object' ? row.data : row;
        raw = bag && typeof bag === 'object' ? bag[key] : undefined;
      }
      return numberOrGap(raw);
    });
  }

  /**
   * One value read as a number, or `null` — the gap. A number is itself; a string is read as the
   * number it spells (a Text Input sends `"42"`); anything else, NaN and the infinities included,
   * is a gap. Shared by every node here, so a Gauge and a Bar Chart can never disagree about
   * whether `"42"` is forty-two.
   *
   * @param {unknown} raw
   * @returns {number|null}
   */
  function numberOrGap(raw) {
    var n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
    return isFinite(n) ? n : null;
  }

  /**
   * The labels a `series` holds, in order — same rules, and `''` where there
   * is nothing to show.
   *
   * @param {unknown} series
   * @param {string} labelKey
   * @returns {string[]}
   */
  function readLabels(series, labelKey) {
    if (!Array.isArray(series)) return [];
    var key = typeof labelKey === 'string' ? labelKey.trim() : '';
    return series.map(function (row, i) {
      if (key === '') return String(i + 1);
      var bag = row && typeof row === 'object' && row.data && typeof row.data === 'object' ? row.data : row;
      var raw = bag && typeof bag === 'object' ? bag[key] : undefined;
      return raw === undefined || raw === null ? '' : String(raw);
    });
  }

  /**
   * The vertical extent to draw against.
   *
   * 🔴 **`autoScale` is a port and not a heuristic.** A chart that silently
   * decided its own ceiling would move every bar the day a new row arrived, and
   * nothing on the canvas would say why. With it off, `minValue`/`maxValue` are
   * exactly what they say; with it on, they are a floor and a ceiling the data
   * may WIDEN and never narrow.
   *
   * ⚠️ Both default to 0, which is why the shipped defaults read the way the
   * README says: baseline 0, and the largest number in the data at the top.
   * Measured, because it was wrong first — `maxValue` shipped at 100 for one
   * afternoon, and a revenue series of 32..67 drew its tallest bar at 67% of
   * the track while the README promised the top. A default is a claim about
   * every chart nobody configures, which is most of them.
   *
   * A flat series (every number equal) has no extent at all. `hi === lo` would
   * divide by zero, so the span becomes 1 and every bar is drawn at the top —
   * which is what a flat series looks like when it is read correctly.
   *
   * @param {Array<number|null>} numbers
   * @param {boolean} autoScale
   * @param {number} minValue
   * @param {number} maxValue
   * @returns {{ lo: number, hi: number }}
   */
  function extentOf(numbers, autoScale, minValue, maxValue) {
    var lo = Number(minValue);
    var hi = Number(maxValue);
    if (!isFinite(lo)) lo = 0;
    if (!isFinite(hi)) hi = 0;
    if (autoScale) {
      var present = numbers.filter(function (n) {
        return n !== null;
      });
      if (present.length > 0) {
        lo = Math.min.apply(null, present.concat([lo]));
        hi = Math.max.apply(null, present.concat([hi]));
      }
    }
    if (!(hi > lo)) hi = lo + 1;
    return { lo: lo, hi: hi };
  }

  /** Where `n` sits between `lo` and `hi`, as 0–1, clamped. */
  function fractionOf(n, lo, hi) {
    var f = (n - lo) / (hi - lo);
    return f < 0 ? 0 : f > 1 ? 1 : f;
  }

  /**
   * The DOM handoff every visual kit node needs: it is what lets the editor
   * highlight this node on the canvas, and what the shared bounding-box
   * outputs measure. A hook, on purpose — if the page ever had a second React
   * this line would throw rather than misbehave quietly.
   *
   * ⚠️ `noodlNode` is absent in an exported app (the export's shim hands the
   * component its props and nothing else), which is why the call is guarded
   * rather than assumed.
   */
  function useNoodlElement(props) {
    var el = React.useRef(null);
    React.useEffect(function () {
      props.noodlNode && props.noodlNode.setDOMElement(el.current);
    }, []);
    return el;
  }

  /** The placeholder an empty series draws — never an empty box with no explanation. */
  function emptyState(props, ref, text) {
    return h(
      'div',
      {
        ref: ref,
        className: props.className,
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: props.chartHeight,
          color: props.labelColor,
          fontSize: props.labelSize
        },
        'data-chart-empty': ''
      },
      text
    );
  }

  /**
   * A chart's accessible name: the author's Accessible Label when there is one, the numbers read out otherwise.
   * Whitespace alone is no label — an author who cleared the field did not mean "say nothing".
   */
  function spokenName(ariaLabel, generated) {
    return typeof ariaLabel === 'string' && ariaLabel.trim() !== '' ? ariaLabel : generated;
  }

  // ── Bar Chart ────────────────────────────────────────────────────────────

  function BarChartComponent(props) {
    var el = useNoodlElement(props);
    var numbers = readNumbers(props.series, props.valueKey);
    var labels = readLabels(props.series, props.labelKey);

    if (numbers.length === 0) return emptyState(props, el, props.emptyText);

    var extent = extentOf(numbers, props.autoScale, props.minValue, props.maxValue);

    var bars = numbers.map(function (n, i) {
      // 🔴 The height is a PERCENTAGE of the track, not a pixel count. That is
      // what makes the bar right without measuring anything: the track is
      // `chartHeight` tall in both the editor and the export, and a percentage
      // of it needs no layout pass to be correct.
      var pct = n === null ? 0 : fractionOf(n, extent.lo, extent.hi) * 100;
      var onSelect = function () {
        if (props.onBarSelect) props.onBarSelect(i, n, labels[i]);
      };

      return h(
        'div',
        {
          key: i,
          style: { flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'stretch' },
          'data-chart-column': String(i)
        },
        h(
          'div',
          {
            style: {
              height: props.chartHeight,
              display: 'flex',
              alignItems: 'flex-end',
              backgroundColor: props.trackColor,
              borderRadius: props.barRadius
            }
          },
          h('div', {
            style: {
              width: '100%',
              height: pct + '%',
              backgroundColor: n === null ? 'transparent' : props.barColor,
              borderRadius: props.barRadius,
              cursor: props.onBarSelect ? 'pointer' : 'default'
            },
            onClick: onSelect,
            // Read by the drive, and by anybody debugging a chart whose bars
            // are the wrong height: the value the bar was drawn from is in the
            // DOM beside the height it was drawn at.
            'data-chart-bar': String(i),
            'data-chart-value': n === null ? '' : String(n)
          })
        ),
        props.showValues
          ? h(
              'div',
              {
                style: {
                  fontSize: props.labelSize,
                  color: props.valueColor,
                  textAlign: 'center',
                  marginTop: props.labelGap
                }
              },
              n === null ? '' : String(n)
            )
          : null,
        props.showLabels
          ? h(
              'div',
              {
                style: {
                  fontSize: props.labelSize,
                  color: props.labelColor,
                  textAlign: 'center',
                  marginTop: props.labelGap,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                },
                'data-chart-label': String(i)
              },
              labels[i]
            )
          : null
      );
    });

    // What a screen reader hears — the Line Chart's rule (GH39-CHARTSA11Y): the row is one image whose name reads
    // every bar out, with its label, and an author who would rather say what the bars MEAN says it on Accessible Label.
    var spoken = spokenName(
      props.ariaLabel,
      'Bar chart, ' + numbers.length + (numbers.length === 1 ? ' bar: ' : ' bars: ') +
        numbers
          .map(function (n, i) {
            var label = labels[i];
            return (label ? label + ' ' : '') + (n === null ? 'no value' : String(n));
          })
          .join(', ')
    );

    return h(
      'div',
      {
        ref: el,
        className: props.className,
        style: { display: 'flex', alignItems: 'flex-end', gap: props.barGap, width: '100%' },
        role: 'img',
        'aria-label': spoken,
        'data-chart': 'bar'
      },
      bars
    );
  }

  /** @type {import('./types/node-kit').ReactNodeDefinition} */
  var BarChart = {
    name: 'nodegx.charts.BarChart',
    displayNodeName: 'Bar Chart',
    docs: 'Draws one bar per row of an array. Feed it a Static Data node, an Array, or a query result, and set Value Key to the field holding the number.',
    color: 'visual',
    allowChildren: false,
    noodlNodeAsProp: true,
    usePortAsLabel: 'valueKey',

    getReactComponent: function () {
      return BarChartComponent;
    },

    initialize: function () {
      var self = this;
      this._internal.selectedIndex = -1;
      this._internal.selectedValue = 0;
      this._internal.selectedLabel = '';
      // Installed onto `props` rather than declared in `outputProps` because
      // one click has to publish three values AND fire a signal, and the order
      // matters: a graph that reads Selected Value off the signal must find the
      // new value already there.
      this.props.onBarSelect = function (index, value, label) {
        self._internal.selectedIndex = index;
        self._internal.selectedValue = value === null ? 0 : value;
        self._internal.selectedLabel = label === undefined || label === null ? '' : String(label);
        self.flagOutputDirty('selectedIndex');
        self.flagOutputDirty('selectedValue');
        self.flagOutputDirty('selectedLabel');
        self.sendSignalOnOutput('barSelected');
      };
    },

    inputProps: {
      series: {
        type: 'array',
        displayName: 'Series',
        group: 'Data',
        description: 'The rows to draw. Wire a Static Data, an Array or a query result here.'
      },
      valueKey: {
        type: 'string',
        displayName: 'Value Key',
        group: 'Data',
        default: '',
        description: 'Which field on each row holds the number. Leave empty when the rows are plain numbers.'
      },
      labelKey: {
        type: 'string',
        displayName: 'Label Key',
        group: 'Data',
        default: '',
        description: 'Which field holds the label under each bar. Empty numbers them 1, 2, 3.'
      },

      autoScale: {
        type: 'boolean',
        displayName: 'Auto Scale',
        group: 'Scale',
        default: true,
        description: 'Take the ceiling from the data. Turn it off to pin the scale so two charts can be compared.'
      },
      minValue: {
        type: 'number',
        displayName: 'Baseline',
        group: 'Scale',
        default: 0,
        description: 'The value a zero-height bar stands for. With Auto Scale on this is a floor, not the floor.'
      },
      maxValue: {
        type: 'number',
        displayName: 'Ceiling',
        group: 'Scale',
        default: 0,
        description:
          'The value a full-height bar stands for. Leave it at 0 with Auto Scale on and the ' +
          'largest number in the data becomes the ceiling; set it to pin the scale.'
      },

      chartHeight: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Chart Height',
        group: 'Style',
        default: 160
      },
      barColor: { type: 'color', displayName: 'Bar Colour', group: 'Style', default: 'var(--primary)' },
      trackColor: { type: 'color', displayName: 'Track Colour', group: 'Style', default: 'transparent' },
      barGap: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Bar Gap',
        group: 'Style',
        default: 'var(--space-2)'
      },
      barRadius: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Bar Radius',
        group: 'Style',
        default: 'var(--radius-sm)'
      },

      showLabels: { type: 'boolean', displayName: 'Show Labels', group: 'Labels', default: true },
      showValues: { type: 'boolean', displayName: 'Show Values', group: 'Labels', default: false },
      labelColor: { type: 'color', displayName: 'Label Colour', group: 'Labels', default: 'var(--muted-foreground)' },
      valueColor: { type: 'color', displayName: 'Value Colour', group: 'Labels', default: 'var(--foreground)' },
      labelSize: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Label Size',
        group: 'Labels',
        default: 'var(--text-xs)'
      },
      labelGap: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Label Gap',
        group: 'Labels',
        default: 'var(--space-1)'
      },
      emptyText: {
        type: 'string',
        displayName: 'Empty Text',
        group: 'Labels',
        default: 'No data',
        description: 'Shown instead of an empty box when the series has no rows.'
      },
      ariaLabel: {
        type: 'string',
        displayName: 'Accessible Label',
        group: 'Labels',
        default: '',
        description: 'What a screen reader says for the chart. Empty reads the bars out, with their labels.'
      }
    },

    outputs: {
      selectedIndex: {
        type: 'number',
        displayName: 'Selected Index',
        group: 'Selection',
        get: function () {
          return this._internal.selectedIndex;
        }
      },
      selectedValue: {
        type: 'number',
        displayName: 'Selected Value',
        group: 'Selection',
        get: function () {
          return this._internal.selectedValue;
        }
      },
      selectedLabel: {
        type: 'string',
        displayName: 'Selected Label',
        group: 'Selection',
        get: function () {
          return this._internal.selectedLabel;
        }
      },
      barSelected: { type: 'signal', displayName: 'Bar Selected', group: 'Selection' }
    }
  };

  // ── Sparkline ────────────────────────────────────────────────────────────

  function SparklineComponent(props) {
    var el = useNoodlElement(props);
    var numbers = readNumbers(props.series, props.valueKey);

    if (numbers.length === 0) return emptyState(props, el, props.emptyText);

    var extent = extentOf(numbers, props.autoScale, props.minValue, props.maxValue);

    // 🔴 A 0–100 viewBox with `preserveAspectRatio="none"`, and every stroked
    // element carrying `vectorEffect="non-scaling-stroke"`. That pair is what
    // lets the line be correct at any box size without measuring the box: the
    // geometry stretches and the stroke does not, so a sparkline in a 600px
    // column and the same one in a 90px cell are the same line at the same
    // weight. Drop the vectorEffect and the stroke stretches with the
    // geometry — the line goes fat horizontally and thin vertically, which
    // reads as a rendering bug and is really a missing attribute.
    var span = numbers.length > 1 ? numbers.length - 1 : 1;
    var points = [];
    numbers.forEach(function (n, i) {
      if (n === null) return; // a gap, not a zero — see `readNumbers`
      var x = (i / span) * 100;
      var y = 100 - fractionOf(n, extent.lo, extent.hi) * 100;
      points.push({ x: x, y: y, value: n, index: i });
    });

    if (points.length === 0) return emptyState(props, el, props.emptyText);

    var line = points
      .map(function (p) {
        return p.x.toFixed(3) + ',' + p.y.toFixed(3);
      })
      .join(' ');

    var children = [];
    if (props.fillColor && props.fillColor !== 'transparent') {
      children.push(
        h('polygon', {
          key: 'fill',
          points: points[0].x.toFixed(3) + ',100 ' + line + ' ' + points[points.length - 1].x.toFixed(3) + ',100',
          fill: props.fillColor,
          stroke: 'none'
        })
      );
    }
    children.push(
      h('polyline', {
        key: 'line',
        points: line,
        fill: 'none',
        stroke: props.lineColor,
        strokeWidth: props.lineWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        vectorEffect: 'non-scaling-stroke',
        'data-chart-line': ''
      })
    );
    if (props.showDots) {
      points.forEach(function (p) {
        children.push(
          // 🔴 A `<line>` of zero length, not a `<circle>`. A circle's `r` is in
          // viewBox units, and this viewBox is stretched — so the dot would be
          // an ellipse the moment the box is not square, and `vectorEffect`
          // cannot fix a radius (it only spares the stroke). A zero-length
          // stroked segment with a round cap IS a circle, in stroke units,
          // which the non-scaling stroke keeps round at any box shape.
          h('line', {
            key: 'dot' + p.index,
            x1: p.x.toFixed(3),
            y1: p.y.toFixed(3),
            x2: p.x.toFixed(3),
            y2: p.y.toFixed(3),
            stroke: props.dotColor,
            strokeWidth: dotStrokeOf(props.lineWidth),
            strokeLinecap: 'round',
            vectorEffect: 'non-scaling-stroke',
            'data-chart-dot': String(p.index),
            'data-chart-value': String(p.value)
          })
        );
      });
    }

    return h(
      'div',
      {
        ref: el,
        className: props.className,
        style: { width: props.chartWidth, height: props.chartHeight },
        'data-chart': 'sparkline'
      },
      h(
        'svg',
        {
          width: '100%',
          height: '100%',
          viewBox: '0 0 100 100',
          preserveAspectRatio: 'none',
          // A shape with no labels, so its name is the numbers alone, in order (GH39-CHARTSA11Y).
          role: 'img',
          'aria-label': spokenName(
            props.ariaLabel,
            'Sparkline, ' + numbers.length + (numbers.length === 1 ? ' point: ' : ' points: ') +
              numbers
                .map(function (n) {
                  return n === null ? 'no value' : String(n);
                })
                .join(', ')
          ),
          style: { display: 'block', overflow: 'visible' }
        },
        children
      )
    );
  }

  /** @type {import('./types/node-kit').ReactNodeDefinition} */
  var Sparkline = {
    name: 'nodegx.charts.Sparkline',
    displayNodeName: 'Sparkline',
    docs: 'Draws one line through an array of numbers. No axes and no labels — a shape, for beside a number.',
    color: 'visual',
    allowChildren: false,
    noodlNodeAsProp: true,
    usePortAsLabel: 'valueKey',

    getReactComponent: function () {
      return SparklineComponent;
    },

    inputProps: {
      series: {
        type: 'array',
        displayName: 'Series',
        group: 'Data',
        description: 'The rows to draw. Wire a Static Data, an Array or a query result here.'
      },
      valueKey: {
        type: 'string',
        displayName: 'Value Key',
        group: 'Data',
        default: '',
        description: 'Which field on each row holds the number. Leave empty when the rows are plain numbers.'
      },

      autoScale: { type: 'boolean', displayName: 'Auto Scale', group: 'Scale', default: true },
      minValue: { type: 'number', displayName: 'Baseline', group: 'Scale', default: 0 },
      maxValue: { type: 'number', displayName: 'Ceiling', group: 'Scale', default: 0 },

      chartWidth: {
        type: { name: 'number', units: ['px', '%'], defaultUnit: 'px' },
        displayName: 'Chart Width',
        group: 'Style',
        default: 120
      },
      chartHeight: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Chart Height',
        group: 'Style',
        default: 32
      },
      lineColor: { type: 'color', displayName: 'Line Colour', group: 'Style', default: 'var(--primary)' },
      lineWidth: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Line Width',
        group: 'Style',
        default: 2
      },
      fillColor: {
        type: 'color',
        displayName: 'Fill Colour',
        group: 'Style',
        default: 'transparent',
        description: 'Fills the area under the line. Leave transparent for a bare line.'
      },
      showDots: { type: 'boolean', displayName: 'Show Dots', group: 'Style', default: false },
      dotColor: { type: 'color', displayName: 'Dot Colour', group: 'Style', default: 'var(--primary)' },

      labelColor: { type: 'color', displayName: 'Empty Text Colour', group: 'Labels', default: 'var(--muted-foreground)' },
      labelSize: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Empty Text Size',
        group: 'Labels',
        default: 'var(--text-xs)'
      },
      emptyText: { type: 'string', displayName: 'Empty Text', group: 'Labels', default: '—' },
      ariaLabel: {
        type: 'string',
        displayName: 'Accessible Label',
        group: 'Labels',
        default: '',
        description: 'What a screen reader says for the sparkline. Empty reads the numbers out, in order.'
      }
    }
  };

  // ── shared by the Line Chart and the Gauge ───────────────────────────────

  /**
   * A coordinate as the SVG gets it: three decimals, and never `-0.000`.
   *
   * ⚠️ `Math.sin(Math.PI)` is not 0, it is 1.2e-16, and `(-1e-16).toFixed(3)` is `"-0.000"`. The
   * picture is the same either way; the string is not, and a path compared across the editor and
   * an export (or read by a person debugging one) should not differ by a sign on a zero.
   *
   * @param {number} n
   * @returns {string}
   */
  function fmt(n) {
    var s = n.toFixed(3);
    return s === '-0.000' ? '0.000' : s;
  }

  /**
   * The width of a dot drawn as a zero-length round-capped stroke, from the line's width. Shared by
   * the Sparkline and the Line Chart so their dots are the same size beside the same line.
   * `lineWidth` arrives as `"2px"` from the runtime and as `2` from a hand-written prop.
   */
  function dotStrokeOf(lineWidth) {
    return Number(String(lineWidth).replace('px', '')) * 2.5 || 5;
  }

  // ── Line Chart ───────────────────────────────────────────────────────────

  function LineChartComponent(props) {
    var el = useNoodlElement(props);
    var numbers = readNumbers(props.series, props.valueKey);
    var labels = readLabels(props.series, props.labelKey);

    if (numbers.length === 0) return emptyState(props, el, props.emptyText);

    var extent = extentOf(numbers, props.autoScale, props.minValue, props.maxValue);
    var count = numbers.length;

    // 🔴 Each point sits at the CENTRE of its column — `(i + ½) / n` — and not spread edge to edge
    // as the Sparkline's are. That is what lines the labels up under the points without measuring
    // anything: the labels are a flex row of `n` equal columns, whose centres are exactly there.
    //
    // 🔴 A gap BREAKS the line. The Sparkline joins straight across one, which is right for a shape
    // with no labels; a line chart with a label under every point would draw a reading at the
    // labelled position that nobody took. Each unbroken run of numbers is its own `M … L …`, and a
    // run of one point is a zero-length segment whose round cap draws it as a dot.
    var runs = [];
    var run = null;
    var points = [];
    numbers.forEach(function (n, i) {
      if (n === null) {
        run = null;
        return;
      }
      var p = { x: ((i + 0.5) / count) * 100, y: 100 - fractionOf(n, extent.lo, extent.hi) * 100, value: n, index: i };
      if (run === null) {
        run = [];
        runs.push(run);
      }
      run.push(p);
      points.push(p);
    });

    if (points.length === 0) return emptyState(props, el, props.emptyText);

    var d = runs
      .map(function (r) {
        var path = r.map(function (p, j) {
          return (j === 0 ? 'M' : 'L') + fmt(p.x) + ',' + fmt(p.y);
        });
        if (r.length === 1) path.push('L' + fmt(r[0].x) + ',' + fmt(r[0].y));
        return path.join(' ');
      })
      .join(' ');

    var children = [];
    if (props.fillColor && props.fillColor !== 'transparent') {
      runs.forEach(function (r, k) {
        if (r.length < 2) return;
        children.push(
          h('path', {
            key: 'fill' + k,
            d:
              'M' + fmt(r[0].x) + ',100 ' +
              r.map(function (p) { return 'L' + fmt(p.x) + ',' + fmt(p.y); }).join(' ') +
              ' L' + fmt(r[r.length - 1].x) + ',100 Z',
            fill: props.fillColor,
            stroke: 'none'
          })
        );
      });
    }
    children.push(
      h('path', {
        key: 'line',
        d: d,
        fill: 'none',
        stroke: props.lineColor,
        strokeWidth: props.lineWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        vectorEffect: 'non-scaling-stroke',
        'data-chart-line': ''
      })
    );
    if (props.showDots) {
      points.forEach(function (p) {
        // A zero-length round-capped `<line>` and not a `<circle>`, for the Sparkline's reason: this
        // viewBox is stretched, and only a non-scaling stroke stays round in it.
        children.push(
          h('line', {
            key: 'dot' + p.index,
            x1: fmt(p.x),
            y1: fmt(p.y),
            x2: fmt(p.x),
            y2: fmt(p.y),
            stroke: props.dotColor,
            strokeWidth: dotStrokeOf(props.lineWidth),
            strokeLinecap: 'round',
            vectorEffect: 'non-scaling-stroke',
            'data-chart-dot': String(p.index),
            'data-chart-value': String(p.value)
          })
        );
      });
    }

    // What a screen reader hears. The Line Chart is a picture of numbers, so by default it reads the
    // numbers out — every one, in order, with its label — and an author who would rather say what
    // the line MEANS ("revenue doubled since January") says it on Accessible Label.
    var spoken =
      typeof props.ariaLabel === 'string' && props.ariaLabel.trim() !== ''
        ? props.ariaLabel
        : 'Line chart, ' + count + (count === 1 ? ' point: ' : ' points: ') +
          numbers
            .map(function (n, i) {
              var label = labels[i];
              return (label ? label + ' ' : '') + (n === null ? 'no value' : String(n));
            })
            .join(', ');

    // One column per row over the plot, full height: clicking anywhere in a month's column picks it,
    // as clicking a bar does, with no hit-testing of a line a few pixels wide.
    var columns = numbers.map(function (n, i) {
      return h('div', {
        key: i,
        style: { flex: '1 1 0', minWidth: 0, cursor: props.onPointSelect ? 'pointer' : 'default' },
        onClick: function () {
          if (props.onPointSelect) props.onPointSelect(i, n, labels[i]);
        },
        'data-chart-column': String(i)
      });
    });

    var labelRow = props.showLabels
      ? h(
          'div',
          { style: { display: 'flex', marginTop: props.labelGap } },
          labels.map(function (label, i) {
            return h(
              'div',
              {
                key: i,
                style: {
                  flex: '1 1 0',
                  minWidth: 0,
                  fontSize: props.labelSize,
                  color: props.labelColor,
                  textAlign: 'center',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                },
                'data-chart-label': String(i)
              },
              label
            );
          })
        )
      : null;

    return h(
      'div',
      { ref: el, className: props.className, style: { width: '100%' }, 'data-chart': 'line' },
      h(
        'div',
        { style: { position: 'relative', height: props.chartHeight } },
        h(
          'svg',
          {
            width: '100%',
            height: '100%',
            viewBox: '0 0 100 100',
            preserveAspectRatio: 'none',
            role: 'img',
            'aria-label': spoken,
            style: { position: 'absolute', top: 0, left: 0, display: 'block', overflow: 'visible' }
          },
          children
        ),
        h('div', { style: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex' } }, columns)
      ),
      labelRow
    );
  }

  /** @type {import('./types/node-kit').ReactNodeDefinition} */
  var LineChart = {
    name: 'nodegx.charts.LineChart',
    displayNodeName: 'Line Chart',
    docs: 'Draws a line through one point per row of an array, with a label under each point. Feed it a Static Data node, an Array, or a query result, and set Value Key to the field holding the number.',
    color: 'visual',
    allowChildren: false,
    noodlNodeAsProp: true,
    usePortAsLabel: 'valueKey',

    getReactComponent: function () {
      return LineChartComponent;
    },

    initialize: function () {
      var self = this;
      this._internal.selectedIndex = -1;
      this._internal.selectedValue = 0;
      this._internal.selectedLabel = '';
      // The Bar Chart's order, for the Bar Chart's reason: the three values are published before
      // the signal fires, so a graph that reads Selected Value off the signal finds it there.
      this.props.onPointSelect = function (index, value, label) {
        self._internal.selectedIndex = index;
        self._internal.selectedValue = value === null ? 0 : value;
        self._internal.selectedLabel = label === undefined || label === null ? '' : String(label);
        self.flagOutputDirty('selectedIndex');
        self.flagOutputDirty('selectedValue');
        self.flagOutputDirty('selectedLabel');
        self.sendSignalOnOutput('pointSelected');
      };
    },

    inputProps: {
      series: {
        type: 'array',
        displayName: 'Series',
        group: 'Data',
        description: 'The rows to draw. Wire a Static Data, an Array or a query result here.'
      },
      valueKey: {
        type: 'string',
        displayName: 'Value Key',
        group: 'Data',
        default: '',
        description: 'Which field on each row holds the number. Leave empty when the rows are plain numbers.'
      },
      labelKey: {
        type: 'string',
        displayName: 'Label Key',
        group: 'Data',
        default: '',
        description: 'Which field holds the label under each point. Empty numbers them 1, 2, 3.'
      },

      autoScale: {
        type: 'boolean',
        displayName: 'Auto Scale',
        group: 'Scale',
        default: true,
        description: 'Take the scale from the data. Turn it off to pin the scale so two charts can be compared.'
      },
      minValue: {
        type: 'number',
        displayName: 'Baseline',
        group: 'Scale',
        default: 0,
        description: 'The value the bottom of the chart stands for. With Auto Scale on this is a floor the data may lower.'
      },
      maxValue: {
        type: 'number',
        displayName: 'Ceiling',
        group: 'Scale',
        default: 0,
        description:
          'The value the top of the chart stands for. Leave it at 0 with Auto Scale on and the ' +
          'largest number in the data becomes the ceiling; set it to pin the scale.'
      },

      chartHeight: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Chart Height',
        group: 'Style',
        default: 160
      },
      lineColor: { type: 'color', displayName: 'Line Colour', group: 'Style', default: 'var(--primary)' },
      lineWidth: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Line Width',
        group: 'Style',
        default: 2
      },
      fillColor: {
        type: 'color',
        displayName: 'Fill Colour',
        group: 'Style',
        default: 'transparent',
        description: 'Fills the area under the line. Leave transparent for a bare line.'
      },
      showDots: { type: 'boolean', displayName: 'Show Dots', group: 'Style', default: true },
      dotColor: { type: 'color', displayName: 'Dot Colour', group: 'Style', default: 'var(--primary)' },

      showLabels: { type: 'boolean', displayName: 'Show Labels', group: 'Labels', default: true },
      labelColor: { type: 'color', displayName: 'Label Colour', group: 'Labels', default: 'var(--muted-foreground)' },
      labelSize: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Label Size',
        group: 'Labels',
        default: 'var(--text-xs)'
      },
      labelGap: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Label Gap',
        group: 'Labels',
        default: 'var(--space-1)'
      },
      emptyText: {
        type: 'string',
        displayName: 'Empty Text',
        group: 'Labels',
        default: 'No data',
        description: 'Shown instead of an empty box when the series has no rows.'
      },
      ariaLabel: {
        type: 'string',
        displayName: 'Accessible Label',
        group: 'Labels',
        default: '',
        description: 'What a screen reader says for the chart. Empty reads the numbers out, with their labels.'
      }
    },

    outputs: {
      selectedIndex: {
        type: 'number',
        displayName: 'Selected Index',
        group: 'Selection',
        get: function () {
          return this._internal.selectedIndex;
        }
      },
      selectedValue: {
        type: 'number',
        displayName: 'Selected Value',
        group: 'Selection',
        get: function () {
          return this._internal.selectedValue;
        }
      },
      selectedLabel: {
        type: 'string',
        displayName: 'Selected Label',
        group: 'Selection',
        get: function () {
          return this._internal.selectedLabel;
        }
      },
      pointSelected: { type: 'signal', displayName: 'Point Selected', group: 'Selection' }
    }
  };

  // ── Gauge ────────────────────────────────────────────────────────────────
  //
  // #39's meter was a Circle with a wired arc, and the export refused it: a Circle's path is worked
  // out when the app is GENERATED, from the numbers typed into it, so a value that arrives later has
  // nowhere to go. Here the path is worked out when the gauge DRAWS, from whatever Value holds then —
  // the same code in the editor, a deploy and an export.
  //
  // Angles are degrees clockwise from twelve o'clock, so -90 → 90 is the top half of a dial and the
  // default -135 → 135 is the classic three-quarter gauge. The geometry lives in a 100 × 100 box with
  // the centre at (50, 50); nothing is in pixels, so the gauge is right at any width, unmeasured.

  /** The point at `angle` degrees (clockwise from twelve) on a circle of radius `r` round the centre. */
  function pointAt(angle, r) {
    var a = (angle * Math.PI) / 180;
    return { x: 50 + r * Math.sin(a), y: 50 - r * Math.cos(a) };
  }

  /**
   * An arc from `a0` to `a1` degrees as an SVG path, in pieces of at most 90°.
   *
   * 🔴 Pieces, because one SVG arc cannot draw a full circle: its two ends are the same point, and
   * an arc between a point and itself draws nothing at all. Ninety rather than a hundred and eighty
   * because at exactly 180° the large-arc flag is a coin toss that rounding decides.
   */
  function arcPath(a0, a1, r) {
    var sweep = a1 - a0;
    var pieces = Math.max(1, Math.ceil(Math.abs(sweep) / 90));
    var step = sweep / pieces;
    var flag = sweep > 0 ? 1 : 0;
    var start = pointAt(a0, r);
    var d = 'M' + fmt(start.x) + ',' + fmt(start.y);
    for (var k = 1; k <= pieces; k++) {
      var p = pointAt(a0 + step * k, r);
      d += ' A' + fmt(r) + ',' + fmt(r) + ' 0 0 ' + flag + ' ' + fmt(p.x) + ',' + fmt(p.y);
    }
    return d;
  }

  /**
   * The part of the 100 × 100 box the arc actually covers, so a half dial is half as tall as a full
   * one rather than a dial floating in an empty square. Read from the angles alone — the two ends,
   * every quarter-turn the arc passes, the caps — and always including the centre, where the value
   * is written.
   */
  function boxOf(a0, a1, r, thickness, roundEnds) {
    var outer = r + thickness / 2;
    var inner = r - thickness / 2;
    var xs = [50];
    var ys = [50];
    var add = function (p) {
      xs.push(p.x);
      ys.push(p.y);
    };
    var lo = Math.min(a0, a1);
    var hi = Math.max(a0, a1);
    if (hi > lo) {
      for (var q = Math.ceil(lo / 90) * 90; q <= hi; q += 90) add(pointAt(q, outer));
      [a0, a1].forEach(function (a) {
        add(pointAt(a, outer));
        add(pointAt(a, inner));
        if (roundEnds) {
          var c = pointAt(a, r);
          add({ x: c.x - thickness / 2, y: c.y - thickness / 2 });
          add({ x: c.x + thickness / 2, y: c.y + thickness / 2 });
        }
      });
    }
    var clamp = function (n) {
      return n < 0 ? 0 : n > 100 ? 100 : n;
    };
    var x0 = clamp(Math.min.apply(null, xs));
    var y0 = clamp(Math.min.apply(null, ys));
    var x1 = clamp(Math.max.apply(null, xs));
    var y1 = clamp(Math.max.apply(null, ys));
    return { x: x0, y: y0, w: Math.max(x1 - x0, 1), h: Math.max(y1 - y0, 1) };
  }

  /** A port read as a finite number, or `fallback`. */
  function numberOr(raw, fallback) {
    var n = numberOrGap(raw);
    return n === null ? fallback : n;
  }

  function GaugeComponent(props) {
    var el = useNoodlElement(props);
    var value = numberOrGap(props.value);

    // 🔴 The Bar Chart's scale rule, not a second one: a minimum at or above the maximum has no
    // span, so the span becomes 1. A gauge whose min equals its max is therefore empty at that value
    // and full above it, and nothing divides by zero.
    var extent = extentOf([], false, props.minValue, props.maxValue);

    var a0 = numberOr(props.startAngle, -135);
    var a1 = numberOr(props.endAngle, 135);
    if (a1 - a0 > 360) a1 = a0 + 360;
    if (a1 - a0 < -360) a1 = a0 - 360;
    var thickness = numberOr(props.thickness, 10);
    thickness = thickness < 1 ? 1 : thickness > 50 ? 50 : thickness;
    var r = 50 - thickness / 2;
    var roundEnds = props.roundEnds !== false;
    var cap = roundEnds ? 'round' : 'butt';

    var fraction = value === null ? 0 : fractionOf(value, extent.lo, extent.hi);
    var box = boxOf(a0, a1, r, thickness, roundEnds);

    var children = [];
    if (a1 !== a0) {
      children.push(
        h('path', {
          key: 'track',
          d: arcPath(a0, a1, r),
          fill: 'none',
          stroke: props.trackColor,
          strokeWidth: thickness,
          strokeLinecap: cap,
          'data-chart-track': ''
        })
      );
      // Below the minimum, or no value at all, draws NO arc — not a round-capped dot at the start,
      // which would read as "a little above the minimum".
      if (fraction > 0) {
        children.push(
          h('path', {
            key: 'arc',
            d: arcPath(a0, a0 + (a1 - a0) * fraction, r),
            fill: 'none',
            stroke: props.arcColor,
            strokeWidth: thickness,
            strokeLinecap: cap,
            'data-chart-arc': ''
          })
        );
      }
    }

    // The number as it arrived, even when the arc is clamped: 150 on a gauge to 100 fills the arc and
    // still SAYS 150. Formatting (a unit, a rounding) is a decision, made in the graph and sent in
    // on Value Text.
    var shown =
      typeof props.valueText === 'string' && props.valueText !== ''
        ? props.valueText
        : value === null
          ? props.emptyText
          : String(value);

    // Where the centre is, as a share of the cropped box's height. When the arc wraps underneath
    // the centre (a three-quarter dial), the text is centred on it; when the box stops near the
    // centre (a half dial), the text sits ON it, inside the bowl, rather than hanging below.
    var centreTop = ((50 - box.y) / box.h) * 100;
    var wraps = box.y + box.h - 50 >= r / 2;

    var meter = {
      role: 'meter',
      'aria-label':
        typeof props.ariaLabel === 'string' && props.ariaLabel.trim() !== ''
          ? props.ariaLabel
          : typeof props.label === 'string' && props.label.trim() !== ''
            ? props.label
            : 'Gauge',
      'aria-valuemin': extent.lo,
      'aria-valuemax': extent.hi,
      'aria-valuetext': shown
    };
    // A meter's aria-valuenow must lie on its scale, so it is the clamped value; the real one is in
    // aria-valuetext. With no number there is no aria-valuenow at all, rather than a made-up zero.
    if (value !== null) meter['aria-valuenow'] = value < extent.lo ? extent.lo : value > extent.hi ? extent.hi : value;

    return h(
      'div',
      Object.assign(
        {
          ref: el,
          className: props.className,
          style: { position: 'relative', width: props.chartWidth },
          'data-chart': 'gauge'
        },
        meter
      ),
      h(
        'svg',
        {
          viewBox: fmt(box.x) + ' ' + fmt(box.y) + ' ' + fmt(box.w) + ' ' + fmt(box.h),
          width: '100%',
          'aria-hidden': 'true',
          style: { display: 'block', width: '100%', height: 'auto', overflow: 'visible' }
        },
        children
      ),
      h(
        'div',
        {
          style: {
            position: 'absolute',
            left: 0,
            width: '100%',
            top: centreTop + '%',
            transform: wraps ? 'translateY(-50%)' : 'translateY(-100%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            pointerEvents: 'none',
            textAlign: 'center'
          }
        },
        props.showValue === false
          ? null
          : h(
              'div',
              {
                style: { fontSize: props.valueSize, color: props.valueColor, fontWeight: props.valueWeight, lineHeight: 1.1 },
                'data-chart-value': ''
              },
              shown
            ),
        typeof props.label === 'string' && props.label !== ''
          ? h('div', { style: { fontSize: props.labelSize, color: props.labelColor }, 'data-chart-label': '' }, props.label)
          : null
      )
    );
  }

  /** @type {import('./types/node-kit').ReactNodeDefinition} */
  var Gauge = {
    name: 'nodegx.charts.Gauge',
    displayNodeName: 'Gauge',
    docs: 'Draws one value as an arc between a minimum and a maximum: a dial, a progress ring, a meter. Wire the value in; the arc follows it.',
    color: 'visual',
    allowChildren: false,
    noodlNodeAsProp: true,
    usePortAsLabel: 'label',

    getReactComponent: function () {
      return GaugeComponent;
    },

    inputProps: {
      value: {
        type: 'number',
        displayName: 'Value',
        group: 'Data',
        description:
          'The number the arc shows. Wire it in. Above the maximum the arc is full and the number is still shown; ' +
          'anything that is not a number draws no arc and shows Empty Text.'
      },

      minValue: { type: 'number', displayName: 'Minimum', group: 'Scale', default: 0, description: 'The value an empty arc stands for.' },
      maxValue: { type: 'number', displayName: 'Maximum', group: 'Scale', default: 100, description: 'The value a full arc stands for.' },

      startAngle: {
        type: 'number',
        displayName: 'Start Angle',
        group: 'Arc',
        default: -135,
        description: 'Where the arc begins, in degrees clockwise from twelve o’clock. -90 to 90 is a half dial.'
      },
      endAngle: {
        type: 'number',
        displayName: 'End Angle',
        group: 'Arc',
        default: 135,
        description: 'Where a full arc ends. 0 to 360 is a full ring.'
      },
      thickness: {
        type: 'number',
        displayName: 'Thickness',
        group: 'Arc',
        default: 10,
        description: 'How thick the ring is, as a percentage of the gauge’s width, so it keeps its proportions at any size. 1 to 50.'
      },
      roundEnds: { type: 'boolean', displayName: 'Round Ends', group: 'Arc', default: true },

      chartWidth: {
        type: { name: 'number', units: ['px', '%'], defaultUnit: 'px' },
        displayName: 'Chart Width',
        group: 'Style',
        default: 160,
        description: 'The height follows from the width and the angles.'
      },
      arcColor: { type: 'color', displayName: 'Arc Colour', group: 'Style', default: 'var(--primary)' },
      trackColor: { type: 'color', displayName: 'Track Colour', group: 'Style', default: 'var(--muted)' },

      label: {
        type: 'string',
        displayName: 'Label',
        group: 'Labels',
        default: '',
        description: 'A word or two under the number: "of target", "CPU".'
      },
      showValue: { type: 'boolean', displayName: 'Show Value', group: 'Labels', default: true },
      valueText: {
        type: 'string',
        displayName: 'Value Text',
        group: 'Labels',
        default: '',
        description: 'Shown in place of the number. Wire a String Format here to add a unit or round it. Empty shows the number as it arrives.'
      },
      valueColor: { type: 'color', displayName: 'Value Colour', group: 'Labels', default: 'var(--foreground)' },
      valueSize: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Value Size',
        group: 'Labels',
        default: 'var(--text-2xl)'
      },
      valueWeight: { type: 'string', displayName: 'Value Weight', group: 'Labels', default: 'var(--font-semibold)' },
      labelColor: { type: 'color', displayName: 'Label Colour', group: 'Labels', default: 'var(--muted-foreground)' },
      labelSize: {
        type: { name: 'number', units: ['px'], defaultUnit: 'px' },
        displayName: 'Label Size',
        group: 'Labels',
        default: 'var(--text-xs)'
      },
      emptyText: {
        type: 'string',
        displayName: 'Empty Text',
        group: 'Labels',
        default: '—',
        description: 'Shown in place of the number while Value is not a number.'
      },
      ariaLabel: {
        type: 'string',
        displayName: 'Accessible Label',
        group: 'Labels',
        default: '',
        description: 'What a screen reader calls the gauge. Empty uses Label. The value and the scale are read out either way.'
      }
    }
  };

  /** @type {import('./types/node-kit').NodeKitModule} */
  var kit = {
    reactNodes: [BarChart, Sparkline, LineChart, Gauge]
  };

  Noodl.defineModule(kit);
})();
