/**
 * W3SC-LOWERCASETYPEDROPSCOLUMN (w3 stranger round, 2026-12-12): `create_project` writes a scoped field's type in the
 * backend's spelling. The asteroids stranger wrote `type: "string"`; the project file kept it, the backend left the
 * column off the table, and the project's `unique` on it was refused. (The backend reads any case too; its own test
 * is `nodegx-backend/tests/w3sc-lowercase-type-keeps-column.test.ts`.)
 */
import { columnTypeAsNamed } from '../src/tools/createProject';

describe('W3SC-LOWERCASETYPEDROPSCOLUMN — a scoped field type, in the backend spelling', () => {
  it('reads a type whatever its case', () => {
    expect(['string', 'NUMBER', ' boolean ', 'date', 'pointer', 'geopoint'].map(columnTypeAsNamed)).toEqual(['String', 'Number', 'Boolean', 'Date', 'Pointer', 'GeoPoint']);
  });
  it('no type is a String; a type it does not know is left as written for the backend to judge', () => {
    expect(columnTypeAsNamed(undefined)).toBe('String');
    expect(columnTypeAsNamed('  ')).toBe('String');
    expect(columnTypeAsNamed('Money')).toBe('Money');
  });
});
