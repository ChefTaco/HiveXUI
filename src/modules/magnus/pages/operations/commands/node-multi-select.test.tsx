// @vitest-environment jsdom
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { node, nodeList } from '../../../../setup/test-fixtures';
import { button, click, mount, stubBrowser } from '../../../test-dom';
import { NodeMultiSelect } from './node-multi-select';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../../api/client', () => ({ magnus: { get } }));

it('selects node 101 while preserving the first page selection', async () => {
  stubBrowser();
  const first = nodeList(...Array.from({ length: 100 }, (_, n) => node(`fixture-${n + 1}`, 'ONLINE', null)));
  const second = nodeList(node('fixture-101', 'ONLINE', null));
  get.mockImplementation(async (_path, _schema, options) => options.query.page === 2
    ? { ...second, meta: { ...second.meta, page: 2, total: 101 } }
    : { ...first, meta: { ...first.meta, total: 101, hasMore: true } });
  function Fixture() {
    const [ids, setIds] = useState<string[]>([]);
    return <><NodeMultiSelect label="Targets" value={ids} onChange={setIds} /><output>{ids.join(',')}</output></>;
  }
  const mounted = await mount(<Fixture />);
  try {
    const checkbox = (name: string) => Array.from(mounted.container.querySelectorAll('label'))
      .find((label) => label.textContent?.includes(name))?.querySelector('input');
    await click(checkbox('fixture-1'));
    await click(button('Next page', mounted.container));
    await click(checkbox('fixture-101'));
    expect(mounted.container.querySelector('output')?.textContent).toBe('fixture-1,fixture-101');
  } finally { await mounted.unmount(); }
});
