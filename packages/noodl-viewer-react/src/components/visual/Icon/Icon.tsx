import React from 'react';

import { layerDefaults, withDefaultsClass } from '../../../default-style-layer';
import Layout from '../../../layout';
import { Noodl } from '../../../types';
import { noodlRootRef, dataAttributeProps } from '../../noodl-root-ref';
import { IconGlyph } from './IconGlyph';

export interface IconProps extends Noodl.ReactProps {
  iconSourceType: 'image' | 'icon';
  iconImageSource: Noodl.Image;
  iconIconSource: Noodl.Icon;
  iconSize: string;
  iconColor: Noodl.Color;
}

export function Icon(props: IconProps) {
  const style: React.CSSProperties = { userSelect: 'none', ...props.style };
  Layout.size(style, props);
  Layout.align(style, props);

  function _renderIcon() {
    const style: React.CSSProperties = {};
    if (props.iconSourceType === 'image' && props.iconImageSource !== undefined) {
      style.width = props.iconSize;
      style.height = props.iconSize;
      // YT1212-ICONIMAGE: a bare inline <img> stands on the text baseline and leaves room for descenders under it,
      // so a 24px image made a 28px node and sat 2px above centre. The same zero-height line the glyph gets below.
      return (
        <div style={{ lineHeight: 0 }}>
          <img alt="" src={props.iconImageSource} style={style} />
        </div>
      );
    } else if (props.iconSourceType === 'icon' && props.iconIconSource !== undefined) {
      style.fontSize = props.iconSize;
      style.color = props.iconColor;
      style.lineHeight = 1;
      return (
        <div style={{ lineHeight: 0 }}>
          <IconGlyph source={props.iconIconSource} style={style} />
        </div>
      );
    }

    return null;
  }

  let className = 'ndl-visual-icon';
  if (props.className) className = className + ' ' + props.className;

// P109 ISL-008 — defaults leave the inline style for the defaults sheet, so an author's class can override them.
const defaultsClass = layerDefaults(style);

  return (
    <div ref={noodlRootRef(props.noodlNode)} {...dataAttributeProps(props.dom)} className={withDefaultsClass(className, defaultsClass)} style={style}>
      {_renderIcon()}
    </div>
  );
}
