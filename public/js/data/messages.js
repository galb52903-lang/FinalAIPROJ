// Messaging data access (Dana). Polling, not Realtime (decision 0005). A conversation is visible only to
// its two businesses (RLS). Errors carry .code ('54000' = 20 new conversations a day, '42501' no business).
import { getClient } from '../supabase.js';
import { fail, currentUserId } from './business.js';

/** Start or reopen a conversation about a published listing. Returns the conversation id. */
export async function startConversation(listingId) {
  const { data, error } = await getClient().rpc('start_conversation', { p_listing_id: listingId });
  if (error) fail(error);
  return data;
}

/**
 * My conversations, most recent first, each with { listing, buyer, supplier, last_message, unread }.
 * unread counts messages from the other side newer than my read marker (looks at the latest 500 messages).
 */
export async function listConversations() {
  const db = getClient();
  const me = await currentUserId();
  const [convs, reads, msgs] = await Promise.all([
    db.from('conversations').select('id, listing_id, buyer_business_id, supplier_business_id, created_at, listing:listings(title), buyer:businesses!buyer_business_id(name), supplier:businesses!supplier_business_id(name)'),
    db.from('conversation_reads').select('conversation_id, last_read_at'),
    db.from('messages').select('id, conversation_id, sender_id, body, created_at').order('id', { ascending: false }).limit(500),
  ]);
  for (const r of [convs, reads, msgs]) if (r.error) fail(r.error);
  const readAt = new Map(reads.data.map((r) => [r.conversation_id, Date.parse(r.last_read_at)]));
  const last = new Map();
  const unread = new Map();
  for (const m of msgs.data) {
    if (!last.has(m.conversation_id)) last.set(m.conversation_id, m);
    if (m.sender_id !== me && Date.parse(m.created_at) > (readAt.get(m.conversation_id) ?? 0)) {
      unread.set(m.conversation_id, (unread.get(m.conversation_id) || 0) + 1);
    }
  }
  return convs.data
    .map((c) => ({ ...c, last_message: last.get(c.id) ?? null, unread: unread.get(c.id) || 0 }))
    .sort((a, b) => Date.parse(b.last_message?.created_at ?? b.created_at) - Date.parse(a.last_message?.created_at ?? a.created_at));
}

/** Messages oldest first. Pass afterId (the last id you hold) when polling. */
export async function getMessages(conversationId, { afterId } = {}) {
  let q = getClient().from('messages').select('id, conversation_id, sender_id, body, created_at')
    .eq('conversation_id', conversationId).order('id', { ascending: true }).limit(200);
  if (afterId != null) q = q.gt('id', afterId);
  const { data, error } = await q;
  if (error) fail(error);
  return data || [];
}

/** Plain text, 1 to 2,000 characters (checked again by the database). */
export async function sendMessage(conversationId, body) {
  const text = String(body ?? '').trim();
  if (!text || text.length > 2000) { const e = new Error('message must be 1 to 2000 characters'); e.code = '23514'; throw e; }
  const { data, error } = await getClient().from('messages').insert({ conversation_id: conversationId, body: text })
    .select('id, conversation_id, sender_id, body, created_at').single();
  if (error) fail(error);
  return data;
}

export async function markRead(conversationId) {
  const { error } = await getClient().rpc('mark_conversation_read', { p_conversation_id: conversationId });
  if (error) fail(error);
}

/** Total unread messages across my conversations (for the tab badge). */
export async function unreadCount() {
  return (await listConversations()).reduce((n, c) => n + c.unread, 0);
}
