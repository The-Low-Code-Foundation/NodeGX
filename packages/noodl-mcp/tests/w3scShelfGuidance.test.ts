/**
 * W3SC-SHELFNAMEDNOTSHIPPED (w3 stranger round, 2026-12-12): a server with no library names no shelf tool.
 *
 * `npx @nodegx/mcp` has no library on disk, so `list_library` and its three siblings are not registered
 * (P112-OWN018-NOLIBRARY). `get_project_info`'s design guidance still made the shelf step 3 of the order: "Call
 * `list_library` … ASK IT FOR EACH PART YOU WERE ABOUT TO BUILD". The script stranger called it and was refused.
 */
import { DESIGN_DOCTRINE_MD } from '../src/editor-deps';
import { withoutShelfSteps } from '../src/libraryShelf';

const SHELF = /list_library|get_library_entry|install_prefab|export_to_library|the shelf/i;

describe('W3SC-SHELFNAMEDNOTSHIPPED — the design guidance of a server with no library', () => {
  const cut = withoutShelfSteps(DESIGN_DOCTRINE_MD);

  it('the doctrine names the shelf (so the cut below is not vacuous)', () => {
    expect(DESIGN_DOCTRINE_MD).toMatch(/3\. \*\*The shelf\.\*\* Call `list_library`/);
    expect(DESIGN_DOCTRINE_MD).toMatch(/`export_to_library\(/);
  });

  it('names no shelf tool and no shelf', () => {
    expect(cut).not.toMatch(SHELF);
  });

  it('keeps the look, the screens, the reason for the order and everything after it', () => {
    expect(cut).toMatch(/1\. \*\*The look\.\*\*/);
    expect(cut).toMatch(/2\. \*\*The screens\.\*\*/);
    expect(cut).toMatch(/Then plan the components, and author them\.\n\n\*\*Why this is an order/);
    expect(cut).toMatch(/\*\*What "settled" means/);
    expect(cut).toContain('### 0. A page is an assembly of components, not a graph of nodes');
    const tail = DESIGN_DOCTRINE_MD.slice(DESIGN_DOCTRINE_MD.indexOf('**What "settled" means'));
    expect(cut.endsWith(tail)).toBe(true);
    expect(DESIGN_DOCTRINE_MD.length - cut.length).toBeGreaterThan(2500);
  });
});
