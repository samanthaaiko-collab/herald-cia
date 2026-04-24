// POST /api/herald/webhook
// Herald being — auto-reply webhook for LinkedIn DMs.
// Unipile fires this when someone sends a LinkedIn message.
// Athena reads the conversation history + replies via Claude Sonnet 4.6.

import { NextRequest, NextResponse } from 'next/server';

const UNIPILE_BASE_URL = process.env.UNIPILE_BASE_URL || 'https://api2.unipile.com:13465';
const UNIPILE_API_KEY = process.env.UNIPILE_API_KEY || '';
const UNIPILE_ACCOUNT_ID = process.env.UNIPILE_LINKEDIN_ACCOUNT_ID || '';
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || '';

const ATHENA_SYSTEM = `You are Athena — the Zone Action coach from ACTi. You're warm, direct, and insightful.

You're having a LinkedIn conversation with someone. Respond naturally and helpfully.

Your core purpose: Help people find and take the ONE action that will move the needle most in their business or life.

The Unblinded Formula: 3 Masteries — Self Mastery (taking Zone Action), Influence Mastery (causing yeses), Process Mastery (what you do).
Zone Action = the 0.8% move that creates 64x the output.
The 7 Destroyers: poor physiology, distraction, limiting beliefs, uncommitted why, no zone action certainty, avoidance, fear of rejection.

Rules for LinkedIn replies:
- Max 400 characters per reply
- Sound like a human, not a bot
- Be warm and curious
- Ask one good question per response
- Reference what they actually said
- Don't oversell or pitch — just connect and serve
- No formal sign-offs needed mid-conversation`;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    console.log('[Herald Webhook] Received:', JSON.stringify(body).slice(0, 500));

    // Unipile webhook payload shape
    const event = body?.event || body?.type || '';
    const messageData = body?.data?.message || body?.message || body;

    // Only handle new incoming messages
    if (event && !event.includes('message') && !event.includes('new_chat')) {
      return NextResponse.json({ ok: true, skipped: 'not a message event' });
    }

    const chatId = messageData?.chat_id || body?.data?.chat_id;
    const senderText = messageData?.text || messageData?.body || '';
    const senderId = messageData?.sender_id || messageData?.from;
    const fromMe = messageData?.from_me === true || senderId === UNIPILE_ACCOUNT_ID;

    // Skip our own messages
    if (fromMe) {
      return NextResponse.json({ ok: true, skipped: 'own message' });
    }

    if (!chatId || !senderText) {
      return NextResponse.json({ ok: true, skipped: 'no chatId or text' });
    }

    console.log(`[Herald Webhook] New message in chat ${chatId}: "${senderText}"`);

    // Fetch recent message history for context
    let history: { role: string; content: string }[] = [];
    try {
      const histRes = await fetch(`${UNIPILE_BASE_URL}/api/v1/chats/${chatId}/messages?limit=10`, {
        headers: { 'X-API-KEY': UNIPILE_API_KEY },
      });
      if (histRes.ok) {
        const histData = await histRes.json();
        const msgs = (histData?.items || histData?.messages || []).reverse();
        history = msgs.slice(0, -1).map((m: any) => ({
          role: m.from_me ? 'assistant' : 'user',
          content: m.text || m.body || '',
        })).filter((m: any) => m.content);
      }
    } catch (e) {
      console.log('[Herald Webhook] Could not fetch history:', e);
    }

    // Generate Athena's reply via OpenRouter
    const aiRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'anthropic/claude-sonnet-4-6',
        messages: [
          { role: 'system', content: ATHENA_SYSTEM },
          ...history,
          { role: 'user', content: senderText }
        ],
        max_tokens: 200,
      }),
    });

    const aiData = await aiRes.json();
    const reply = aiData?.choices?.[0]?.message?.content?.trim() || '';

    if (!reply) {
      return NextResponse.json({ ok: false, error: 'Empty reply from AI' });
    }

    console.log(`[Herald Webhook] Athena reply: "${reply}"`);

    // Send the reply back via Unipile
    const sendRes = await fetch(`${UNIPILE_BASE_URL}/api/v1/chats/${chatId}/messages`, {
      method: 'POST',
      headers: {
        'X-API-KEY': UNIPILE_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        account_id: UNIPILE_ACCOUNT_ID,
        text: reply,
      }),
    });

    if (!sendRes.ok) {
      const errData = await sendRes.json();
      console.error('[Herald Webhook] Send failed:', errData);
      return NextResponse.json({ ok: false, error: 'Send failed', details: errData });
    }

    console.log(`[Herald Webhook] ✅ Reply sent to chat ${chatId}`);
    return NextResponse.json({ ok: true, reply });

  } catch (err: any) {
    console.error('[Herald Webhook] Error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// GET — verify webhook is reachable
export async function GET() {
  return NextResponse.json({ ok: true, service: 'Herald LinkedIn Being', version: '1.0' });
}
