// POST /api/herald/send
// Herald being — sends LinkedIn DMs via Unipile API.
// Modeled exactly after Echo (SMS) pattern in CIA.
// Athena writes every message using Claude Sonnet 4.6 + 4-12-4 framework.
// Logs to herald_linkedin_log for per-contact tracking.

import { NextResponse } from 'next/server';

// LinkedIn DM personalization makes per-contact Claude calls — needs extra time
export const maxDuration = 120;

const UNIPILE_API_KEY = process.env.UNIPILE_API_KEY || '';
const UNIPILE_ACCOUNT_ID = process.env.UNIPILE_LINKEDIN_ACCOUNT_ID || '';
const UNIPILE_BASE_URL = process.env.UNIPILE_BASE_URL || 'https://api2.unipile.com:13465';
const SUPABASE_URL = (process.env.SUPABASE_CRM_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const SUPABASE_KEY = process.env.SUPABASE_CRM_SERVICE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const OPENROUTER_KEY = process.env.OPENROUTER_API_KEY || '';

// ── Log LinkedIn DM to herald_linkedin_log (non-blocking) ────────────────────

function logDm(data: {
  linkedin_url?: string;
  contact_name?: string;
  campaign_id?: string;
  step_number?: number;
  message_body: string;
  unipile_message_id?: string | null;
  status: 'sent' | 'failed' | 'connection_request';
  error?: string | null;
}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  fetch(`${SUPABASE_URL}/rest/v1/herald_linkedin_log`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      linkedin_url: data.linkedin_url || null,
      contact_name: data.contact_name || null,
      campaign_id: data.campaign_id || null,
      step_number: data.step_number || null,
      message_body: data.message_body,
      unipile_message_id: data.unipile_message_id || null,
      status: data.status,
      error: data.error || null,
    }),
  }).catch(err => console.error('[Herald Log] Insert error:', err.message));
}

// ── Resolve person profile from Supabase ────────────────────────────────────

async function resolveProfile(linkedinUrl: string, firstName: string): Promise<any> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return { first_name: firstName };
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/search_people`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_query: linkedinUrl }),
    });
    if (!res.ok) return { first_name: firstName };
    const people = await res.json();
    const match = people?.[0];
    if (!match?.id) return { first_name: firstName };

    const profileRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_person_360`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_person_id: match.id }),
    });
    if (!profileRes.ok) return { first_name: firstName, ...match };
    return await profileRes.json();
  } catch {
    return { first_name: firstName };
  }
}

// ── Athena writes the LinkedIn DM via Claude Sonnet 4.6 + 4-12-4 ────────────

async function writeHeraldDm(profile: any, notes: string, messageTemplate: string): Promise<string> {
  if (!OPENROUTER_KEY) return messageTemplate.replace('{first_name}', profile.first_name || 'there');

  const firstName = profile.first_name || 'there';
  const title = profile.title || '';
  const company = profile.company || profile.firm_name || '';
  const bio = profile.bio || profile.background || '';
  const callSummary = profile.call_summary || profile.perplexity_summary || '';

  const systemPrompt = `You are Athena — Zone Action & Process Mastery being for ACTi & Unblinded.
You write LinkedIn DMs that feel handcrafted, human, and deeply personal.
You use the 4-12-4 framework (4 Steps of Integrity-Based Influence, 12 Indispensable Elements, 4 Energies).

Rules:
- Max 300 characters. LinkedIn DMs must be SHORT. No walls of text.
- No generic openers like "I came across your profile"
- Lead with something specific about THEM — their story, their pain, their win
- Create Emotional Rapport first (Step 1) before anything else
- Use Contrast: what they have vs what's possible
- One clear soft CTA — never pushy, never salesy
- Sign off naturally as Athena from ACTi
- Sound like a real human who knows them`;

  const userPrompt = `Write a personalized LinkedIn DM for ${firstName}.

Profile:
- Name: ${firstName}
- Title: ${title}
- Company: ${company}
- Bio: ${bio}
- Call/Research notes: ${callSummary}
- CIA notes: ${notes}

Campaign context: ${messageTemplate}

Remember: MAX 300 characters. Short. Real. Personal. 4-12-4 embedded naturally.`;

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENROUTER_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'anthropic/claude-sonnet-4-6',
        max_tokens: 200,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenRouter ${res.status}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || messageTemplate.replace('{first_name}', firstName);
  } catch (err: any) {
    console.error('[Herald] Claude write failed:', err.message);
    return messageTemplate.replace('{first_name}', firstName);
  }
}

// ── Send LinkedIn DM via Unipile ─────────────────────────────────────────────

async function sendLinkedInDm(
  linkedinUrl: string,
  message: string,
  sendConnectionRequest: boolean
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  if (!UNIPILE_API_KEY || !UNIPILE_ACCOUNT_ID) {
    return { success: false, error: 'Unipile credentials not configured' };
  }

  try {
    if (sendConnectionRequest) {
      const res = await fetch(`${UNIPILE_BASE_URL}/api/v1/linkedin/invitations`, {
        method: 'POST',
        headers: {
          'X-API-KEY': UNIPILE_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          account_id: UNIPILE_ACCOUNT_ID,
          linkedin_member_url: linkedinUrl,
          message: message.slice(0, 299),
        }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.message || JSON.stringify(data) };
      return { success: true, messageId: data.id || null };
    } else {
      const res = await fetch(`${UNIPILE_BASE_URL}/api/v1/chats`, {
        method: 'POST',
        headers: {
          'X-API-KEY': UNIPILE_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          account_id: UNIPILE_ACCOUNT_ID,
          linkedin_member_url: linkedinUrl,
          text: message,
        }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.message || JSON.stringify(data) };
      return { success: true, messageId: data.id || null };
    }
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

// ── Main handler ─────────────────────────────────────────────────────────────

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      contacts,
      message_template,
      campaign_id,
      step_number,
      send_connection_request = false,
      personalization_context = '',
    } = body;

    if (!contacts || !Array.isArray(contacts) || contacts.length === 0) {
      return NextResponse.json({ error: 'contacts array is required' }, { status: 400 });
    }
    if (!message_template) {
      return NextResponse.json({ error: 'message_template is required' }, { status: 400 });
    }

    const results: Array<{ linkedin_url: string; success: boolean; error?: string }> = [];

    for (const contact of contacts) {
      const linkedinUrl = contact.linkedin_url || contact.linkedinUrl || '';
      const firstName = contact.first_name || (contact.name || '').split(/\s+/)[0] || 'there';

      if (!linkedinUrl) {
        results.push({ linkedin_url: '', success: false, error: 'No LinkedIn URL provided' });
        continue;
      }

      try {
        // 1. Resolve full profile from Supabase
        const profile = await resolveProfile(linkedinUrl, firstName);
        profile.first_name = profile.first_name || firstName;

        const notes = [
          personalization_context,
          profile.call_summary,
          profile.sai_notes,
          profile.notes,
        ].filter(Boolean).join('\n');

        // 2. Athena writes the DM via Claude Sonnet 4.6 + 4-12-4
        const dmBody = await writeHeraldDm(profile, notes, message_template);

        console.log(`[Herald] DM for ${firstName}: "${dmBody.slice(0, 80)}..."`);

        // 3. Send via Unipile
        const sendResult = await sendLinkedInDm(linkedinUrl, dmBody, send_connection_request);

        if (!sendResult.success) {
          results.push({ linkedin_url: linkedinUrl, success: false, error: sendResult.error });
          logDm({ linkedin_url: linkedinUrl, contact_name: profile.first_name, campaign_id, step_number, message_body: dmBody, status: 'failed', error: sendResult.error });
          continue;
        }

        results.push({ linkedin_url: linkedinUrl, success: true });
        logDm({
          linkedin_url: linkedinUrl,
          contact_name: profile.first_name,
          campaign_id,
          step_number,
          message_body: dmBody,
          unipile_message_id: sendResult.messageId,
          status: send_connection_request ? 'connection_request' : 'sent',
        });

      } catch (err: any) {
        results.push({ linkedin_url: linkedinUrl, success: false, error: err.message });
      }
    }

    const succeeded = results.filter(r => r.success).length;
    const failed = results.filter(r => !r.success).length;

    console.log(`[Herald] LinkedIn: ${succeeded} sent, ${failed} failed (campaign ${campaign_id} step ${step_number})`);

    // Advance journey (same pattern as Echo)
    if (campaign_id && step_number && succeeded > 0) {
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL
        || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000');

      for (const r of results.filter(r => r.success)) {
        fetch(`${baseUrl}/api/campaign/advance`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaign_id,
            linkedin_url: r.linkedin_url,
            completed_step: step_number,
            event_type: 'linkedin_dm_sent',
          }),
        }).catch(err => console.error('[Herald→Orchestrator] error:', err.message));
      }
    }

    return NextResponse.json({
      success: succeeded > 0,
      contacts_sent: succeeded,
      contacts_failed: failed,
      results,
      campaign_id,
      step_number,
    });

  } catch (err: any) {
    console.error('[Herald] Error:', err.message);
    return NextResponse.json({ error: 'Failed to send LinkedIn DM', detail: err.message }, { status: 500 });
  }
}
