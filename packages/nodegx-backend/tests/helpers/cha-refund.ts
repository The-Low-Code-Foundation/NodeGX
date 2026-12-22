/**
 * P144 — the app the approval cases share: an invented shop where someone in `support` asks for a refund and someone in
 * `money` decides. The refund is one row of `Refund`, made by the step after the approval, as the person who asked.
 */
import { person, setup, type Person } from './cha';
import type { Target } from './ncb';

const everyone = (rule: string) => ({ find: rule, get: rule, create: rule, update: rule, delete: 'nobody' });

export const REQUEST_REFUND = {
  id: 'request-refund',
  name: 'Refund an order',
  description: 'Refund an order to the customer',
  callable: true,
  inputs: [
    { name: 'order', type: 'string', required: true },
    { name: 'amount', type: 'number', required: true },
    { name: 'why', type: 'string', default: 'No reason given' }
  ],
  entry: 'ask',
  steps: [
    {
      id: 'ask',
      kind: 'propose',
      params: {
        title: 'Refund an order',
        reason: { $path: 'body.why' },
        values: { order: { $path: 'body.order' }, amount: { $path: 'body.amount' } },
        editable: ['amount'],
        deciders: ['money']
      },
      routes: { approved: ['pay'], rejected: ['keep'] }
    },
    {
      id: 'pay',
      kind: 'create-record',
      params: { table: 'Refund', fields: { order: { $path: 'previous.values.order' }, amount: { $path: 'previous.values.amount' } } },
      next: ['paid']
    },
    { id: 'paid', kind: 'return', params: { value: { refunded: { $path: 'upstream.ask.values.amount' } } } },
    { id: 'keep', kind: 'return', params: { value: { refunded: 0 } } }
  ]
};

export interface Shop {
  asker: Person;
  boss: Person;
  refunds(order: string): Promise<Record<string, unknown>[]>;
}

/** Tables, rules, the workflow open to assistants, and two people. `prefix` keeps suites on one backend apart. */
export async function openShop(get: () => Target): Promise<Shop> {
  const app = setup(get);
  await app.table('Refund', [
    { name: 'order', type: 'String' },
    { name: 'amount', type: 'Number' }
  ]);
  await app.must('POST', '/admin/roles', { name: 'support' });
  await app.must('POST', '/admin/roles', { name: 'money' });
  await app.collection('Refund', { permissions: everyone('role:support'), creatorOwns: false });
  await app.workflow(REQUEST_REFUND);
  await app.fn('request-refund', { assistants: true });
  return {
    asker: await person(get, 'ada', ['support']),
    boss: await person(get, 'bo', ['money']),
    refunds: async (order) => (await app.rows('Refund')).filter((r) => r.order === order)
  };
}
