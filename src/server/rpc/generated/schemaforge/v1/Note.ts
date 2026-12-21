// Original file: schema.proto

import type { Position as _schemaforge_v1_Position, Position__Output as _schemaforge_v1_Position__Output } from '../../schemaforge/v1/Position';

export interface Note {
  'id'?: (string);
  'text'?: (string);
  'position'?: (_schemaforge_v1_Position | null);
  'color'?: (string);
  'font'?: (string);
  'fontSize'?: (number | string);
  'align'?: (string);
  'opacity'?: (number);
  'level'?: (number);
  'angle'?: (number);
}

export interface Note__Output {
  'id': (string);
  'text': (string);
  'position': (_schemaforge_v1_Position__Output | null);
  'color': (string);
  'font': (string);
  'fontSize': (number);
  'align': (string);
  'opacity': (number);
  'level': (number);
  'angle': (number);
}
