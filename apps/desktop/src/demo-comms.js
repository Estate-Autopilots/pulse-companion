// Synthetic inbox and chats for "Try it without signing in" and runner screenshots (--demo). Fictional people only;
// nothing is sent anywhere. `clock`: the hour of the invented day (companion/demo.js), so chats, inbox, card and tasks tell one story.
const ME = 'd0000000-0000-4000-8000-000000000001';
const people = [
  { id: ME, name: 'Asha Example', team: 'Creative', pod: 'Pod 2' },
  { id: 'd0000000-0000-4000-8000-000000000002', name: 'Mira Kapoor', team: 'Leadership', pod: 'Leadership' },
  { id: 'd0000000-0000-4000-8000-000000000003', name: 'Arjun Mehta', team: 'Creative', pod: 'Pod 2' },
  { id: 'd0000000-0000-4000-8000-000000000004', name: 'Nisha Rao', team: 'Operations', pod: 'Pod 1' },
];
export const DEMO_CONVERSATION = 'c0000000-0000-4000-8000-000000000001';
export function demoChats(clock = Date.now) {
  const minutes = (n) => new Date(clock() - n * 60000).toISOString();
  const channels = [
    { id: 'c0000000-0000-4000-8000-000000000001', name: 'Leadership', kind: 'pod', members: 4, unread: 3, lastAt: minutes(4), preview: 'Can we lock the Friday review slot?', previewAuthor: 'Mira Kapoor' },
    { id: 'c0000000-0000-4000-8000-000000000002', name: 'Arjun Mehta', kind: 'direct', members: 2, unread: 1, lastAt: minutes(26), preview: 'Uploaded the 3D walkthrough, take a look', previewAuthor: 'Arjun Mehta' },
    { id: 'c0000000-0000-4000-8000-000000000003', name: 'Pod 2', kind: 'pod', members: 6, unread: 0, lastAt: minutes(95), preview: 'Thanks all, great week!', previewAuthor: 'Nisha Rao' },
    { id: 'c0000000-0000-4000-8000-000000000004', name: 'Creative', kind: 'team', members: 7, unread: 0, lastAt: minutes(60 * 26), preview: 'New brand kit is in the shared folder', previewAuthor: 'Arjun Mehta' },
  ];
  const messages = {
    'c0000000-0000-4000-8000-000000000001': [
      { id: 'm1', authorId: people[1].id, name: 'Mira Kapoor', body: 'Morning! Client call moved to 3 pm.', createdAt: minutes(60 * 26) },
      { id: 'm2', authorId: ME, name: 'Asha Example', body: 'Noted, I will update the deck.', createdAt: minutes(60 * 26 - 3) },
      { id: 'm3', authorId: people[3].id, name: 'Nisha Rao', body: 'Leave requests for next week are all approved.', createdAt: minutes(38) },
      { id: 'm4', authorId: people[1].id, name: 'Mira Kapoor', body: 'Great. Can we lock the Friday review slot?', createdAt: minutes(5) },
      { id: 'm5', authorId: people[1].id, name: 'Mira Kapoor', body: '11 am works best for me.', createdAt: minutes(4), attachments: [], replies: 2 },
    ],
  };
  // The next holiday of the invented company: always nine days ahead, so it needs no name that would be wrong for the date.
  const holiday = new Date(clock() + 9 * 86400000), checkedIn = Date.parse(new Date(clock() + 330 * 60000).toISOString().slice(0, 10) + 'T09:56:00+05:30'), out = Math.min(clock(), checkedIn + 551 * 60000); // out at 7:07 pm at the latest, as on her card (demo.js)
  const inbox = [
    { id: 'n1', title: 'Arjun Mehta asked for one day of leave on Monday', href: '/me?tab=requests', kind: 'approval', readAt: null, at: minutes(12) },
    { id: 'n2', title: 'Mira Kapoor mentioned you in Leadership', href: '/chats?channel=c0000000-0000-4000-8000-000000000001', kind: 'mention', readAt: null, at: minutes(4), channelId: 'c0000000-0000-4000-8000-000000000001' },
    { id: 'n3', title: 'Your comp-off for Saturday was approved', href: '/me?tab=requests', kind: 'decision', readAt: minutes(50), at: minutes(70) },
    { id: 'n4', title: `Company holiday on ${holiday.toLocaleDateString('en-IN', { weekday: 'long' })}`, href: '/me', kind: 'holiday', readAt: minutes(60 * 5), at: minutes(60 * 6) },
  ];

  function snapshot() {
    return { person: { id: ME, name: 'Asha Example' }, counts: { inbox: inbox.filter((r) => !r.readAt).length, chats: channels.reduce((n, c) => n + c.unread, 0), total: 6 }, rows: [] };
  }
  const wallet = {
    wallet: { balances: [{ key: 'casual', label: 'Casual', available: 4.5, pending: 0 }, { key: 'sick', label: 'Sick', available: 6, pending: 0 }, { key: 'comp_off', label: 'Comp-off', available: 1, pending: 0 }],
      nextHoliday: { day: holiday.toISOString().slice(0, 10), name: 'Company holiday' }, month: { present: 7, late: 0, extraMinutes: 200 } },
    day: { checkedInAt: new Date(checkedIn).toISOString(), checkedOutAt: null, workedMinutes: Math.max(0, Math.round((out - checkedIn) / 60000) - 25), breakMinutes: 25, office: 'Demo office', deliveries: 2, focus: [{ tool: 'Premiere', minutes: 95 }], manager: { id: people[1].id, name: 'Mira Kapoor' } },
    late: null, // the invented day began on time (demo.js), so nothing says "late" here
  };
  async function call(path, body) {
    if (path === 'companion/wallet') return wallet;
    if (path === 'chats') return { channels, people, viewer: ME };
    if (path === 'companion/inbox') return { rows: inbox };
    if (path === 'companion/read') { const row = inbox.find((r) => r.id === body?.id); if (row) row.readAt = minutes(0); return { ok: true }; }
    if (path === 'chats/direct') return { id: channels[1].id };
    const read = path.match(/^chats\/([0-9a-f-]+)\/read$/);
    if (read) { const ch = channels.find((c) => c.id === read[1]); if (ch) ch.unread = 0; return { ok: true }; }
    const thread = path.match(/^chats\/([0-9a-f-]+)\/messages$/);
    if (thread) {
      const list = (messages[thread[1]] ??= []);
      if (body?.body) { list.push({ id: crypto.randomUUID(), authorId: ME, name: 'Asha Example', body: body.body, createdAt: minutes(0) }); return { id: thread[1] }; }
      return { messages: list, members: [] };
    }
    return { ok: true };
  }
  return { snapshot, call };
}
