// GET /api/herald/inbox
// Herald being — reads LinkedIn inbox via Unipile.
// Returns conversations, flags which ones need a reply.

import { NextRequest, NextResponse } from 'next/server';

const UNIPILE_BASE_URL = process.env.UNIPILE_BASE_URL || 'https://api2.unipile.com:13465';
const UNIPILE_API_KEY = process.env.UNIPILE_API_KEY || '';
const UNIPILE_ACCOUNT_ID = process.env.UNIPILE_LINKEDIN_ACCOUNT_ID || '';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = searchParams.get('limit') || '20';
    const cursor = searchParams.get('cursor') || '';

    // Fetch LinkedIn chats (inbox)
    const url = new URL(`${UNIPILE_BASE_URL}/api/v1/chats`);
    url.searchParams.set('account_id', UNIPILE_ACCOUNT_ID);
    url.searchParams.set('limit', limit);
    if (cursor) url.searchParams.set('cursor', cursor);

    const res = await fetch(url.toString(), {
      headers: {
        'X-API-KEY': UNIPILE_API_KEY,
        'Content-Type': 'application/json',
      },
    });

    if (!res.ok) {
      const err = await res.json();
      return NextResponse.json({ error: 'Failed to fetch inbox', details: err }, { status: 500 });
    }

    const data = await res.json();
    const chats = data?.items || data?.chats || [];

    // For each chat, get the latest message
    const enriched = await Promise.all(
      chats.slice(0, 10).map(async (chat: any) => {
        try {
          const msgRes = await fetch(`${UNIPILE_BASE_URL}/api/v1/chats/${chat.id}/messages?limit=5`, {
            headers: { 'X-API-KEY': UNIPILE_API_KEY },
          });
          const msgData = msgRes.ok ? await msgRes.json() : {};
          const messages = msgData?.items || msgData?.messages || [];
          const latest = messages[0];

          // Check if latest message is FROM them (not from us)
          const isFromThem = latest?.sender_id !== UNIPILE_ACCOUNT_ID &&
                             latest?.from_me === false;

          return {
            chatId: chat.id,
            name: chat.name || chat.attendees?.[0]?.name || 'Unknown',
            attendees: chat.attendees || [],
            latestMessage: latest?.text || latest?.body || '',
            latestMessageAt: latest?.created_at || chat.last_activity_at,
            needsReply: isFromThem,
            unread: chat.unread_count > 0,
          };
        } catch {
          return {
            chatId: chat.id,
            name: chat.name || 'Unknown',
            latestMessage: '',
            needsReply: false,
            unread: false,
          };
        }
      })
    );

    // Filter to only conversations that need a reply
    const needsReply = enriched.filter(c => c.needsReply || c.unread);

    return NextResponse.json({
      total: chats.length,
      needsReply: needsReply.length,
      conversations: enriched,
      cursor: data?.cursor,
    });

  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
