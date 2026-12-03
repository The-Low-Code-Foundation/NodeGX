import { RadioButtonGroup } from '../../components/controls/RadioButtonGroup';
import { flexDirectionValues } from '../../constants/flex';
import guid from '../../guid';
import NodeSharedPortDefinitions from '../../node-shared-port-definitions';
import { createNodeFromReactComponent } from '../../react-component-node';

const RadioButtonGroupNode = {
  name: 'Radio Button Group',
  displayName: 'Radio Button Group',
  docs: 'https://docs.noodl.net/nodes/ui-controls/radio-button-group',
  allowChildren: true,
  noodlNodeAsProp: true,
  useVariants: false,
  connectionPanel: {
    groupPriority: ['General', 'Style', 'Actions', 'Events', 'Mounted', 'States']
  },
  initialize() {
    this.props.name = 'radio-' + guid();
    // P107-C76 (P109 ISL-031): bumped by every write of the Value — a click and the Value input — so the buttons redraw it
    this.props.valueWrites = 0;

    this.props.valueChanged = (value) => {
      const changed = this._internal.value !== value;
      this._internal.value = value;
      this.props.value = value;
      this.props.valueWrites++;
      if (changed) {
        this.forceUpdate();
        this.flagOutputDirty('value');
        this.sendSignalOnOutput('onChange');
      }
    };
  },
  getReactComponent() {
    return RadioButtonGroup;
  },
  defaultCss: {
    display: 'flex',
    position: 'relative',
    flexDirection: 'column'
  },
  inputs: {
    flexDirection: {
      //don't rename for backwards compat
      index: 11,
      displayName: 'Layout',
      description: 'Stacks the radio buttons inside this group vertically or lays them out in a row',
      group: 'Layout',
      type: {
        name: 'enum',
        enums: [
          { label: 'Vertical', value: 'column' },
          { label: 'Horizontal', value: 'row' }
        ]
      },
      default: 'column',
      set(value) {
        this.setLayout(value);

        if (value !== 'none') {
          this.setStyle({ flexDirection: value });
        } else {
          this.removeStyle(['flexDirection']);
        }

        if (this.context.editorConnection) {
          // Send warning if the value is wrong
          if (value !== 'none' && !flexDirectionValues.includes(value)) {
            this.context.editorConnection.sendWarning(this.nodeScope.componentOwner.name, this.id, 'layout-warning', {
              message: 'Invalid Layout value has to be a valid flex-direction value.'
            });
          } else {
            this.context.editorConnection.clearWarning(this.nodeScope.componentOwner.name, this.id, 'layout-warning');
          }
        }

        this.forceUpdate();
      }
    },
    value: {
      index: 20,
      type: 'string',
      displayName: 'Value',
      group: 'General',
      description:
        'Selects the radio button whose own Value matches this; setting it from the graph does not fire Changed',
      set: function (value) {
        // NDA-012 (Visual), G1: this read `value.toString`, which throws on the `null` it is
        // meant to defend against — the check reads a property *of* the value it is guarding.
        // `null` on a `Value` port is what a cleared selection looks like, so it is an ordinary
        // arrival. With the optional chain it falls through to the guard below and abstains.
        if (typeof value !== 'string' && value?.toString !== undefined) value = value.toString();
        if (typeof value !== 'string') return;

        const changed = value !== this._internal.value;
        this.props.value = this._internal.value = value;
        this.props.valueWrites++;

        if (changed) {
          this.forceUpdate();
          this.flagOutputDirty('value');
        }
      }
    }
  },
  outputs: {
    value: {
      type: 'string',
      displayName: 'Value',
      group: 'States',
      description: 'Value of the radio button currently selected, or nothing if none is',
      getter: function () {
        return this._internal.value;
      }
    },
    onChange: {
      type: 'signal',
      displayName: 'Changed',
      group: 'Events',
      description: 'Fires when the user picks a different radio button; a value arriving on the Value input does not fire it'
    }
  },
  inputProps: {},
  outputProps: {}
};

NodeSharedPortDefinitions.addDimensions(RadioButtonGroupNode, {
  defaultSizeMode: 'contentSize',
  contentLabel: 'Content'
});
NodeSharedPortDefinitions.addAlignInputs(RadioButtonGroupNode);
NodeSharedPortDefinitions.addTransformInputs(RadioButtonGroupNode);
NodeSharedPortDefinitions.addMarginInputs(RadioButtonGroupNode);
NodeSharedPortDefinitions.addPaddingInputs(RadioButtonGroupNode);
NodeSharedPortDefinitions.addSharedVisualInputs(RadioButtonGroupNode);
// GH34-RADIOGROUPFLEX — Align Items, Justify Content and the two gaps, shared with Group. They write the node's style,
// as Layout (`flexDirection`) does, and RadioButtonGroup.tsx spreads that onto the one <div> that holds the buttons.
// Align Items shows `stretch` and applies nothing: CSS's own default, so a group already placed renders unchanged.
NodeSharedPortDefinitions.addFlexInputs(RadioButtonGroupNode, { alignItemsDefault: 'stretch' });

export default createNodeFromReactComponent(RadioButtonGroupNode);
