import { createHash, timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// One Supabase row holds the whole tracker. The passcode is not part of it.
const TABLE_NAME = 'discipline';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function noStore(body, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

// Hash both sides so the compare does not leak how much of the secret matched.
function passcodeMatches(given) {
  const expected = process.env.APP_PASSCODE || '';
  if (!expected || !given || given.length > 256) return false;
  const a = createHash('sha256').update(expected, 'utf8').digest();
  const b = createHash('sha256').update(given, 'utf8').digest();
  return timingSafeEqual(a, b);
}

// Wrong guesses wait 800ms, then 401. The delay is the same for every failure.
async function unauthorized() {
  await new Promise((resolve) => setTimeout(resolve, 800));
  return noStore({ error: 'unauthorized' }, 401);
}

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  console.log('Env check - URL:', url ? 'SET' : 'MISSING', 'Key:', key ? 'SET' : 'MISSING');
  if (!url || !key) {
    const error = new Error('storage_unconfigured');
    error.code = 'storage_unconfigured';
    throw error;
  }
  return createClient(url, key);
}

function storageError(error) {
  if (error?.code === 'storage_unconfigured') {
    return noStore({ error: 'storage_unconfigured' }, 503);
  }
  return noStore({ error: 'storage_failed' }, 502);
}

export async function GET(request) {
  const givenPass = request.headers.get('x-pass') || '';
  console.log('GET called - passcode provided:', givenPass ? 'YES' : 'NO');
  console.log('APP_PASSCODE env set:', process.env.APP_PASSCODE ? 'YES' : 'NO');

  if (!passcodeMatches(givenPass)) {
    console.log('Passcode match FAILED');
    return unauthorized();
  }

  console.log('Passcode match SUCCESS');
  try {
    const supabase = getSupabase();
    console.log('Supabase GET query running...');
    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select('data')
      .eq('id', 1)
      .single();

    if (error) {
      console.log('Supabase GET error:', error);
      if (error.code === 'PGRST116') {
        // Row doesn't exist yet
        return noStore({ data: null });
      }
      throw error;
    }

    if (!data || !data.data) return noStore({ data: null });
    if (typeof data.data === 'object') return noStore({ data: data.data });
    const parsed = JSON.parse(data.data);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return noStore({ data: null });
    return noStore({ data: parsed });
  } catch (error) {
    console.log('GET catch error:', error);
    if (error instanceof SyntaxError) return noStore({ data: null });
    return storageError(error);
  }
}

export async function PUT(request) {
  if (!passcodeMatches(request.headers.get('x-pass') || '')) return unauthorized();

  let body;
  try {
    body = await request.json();
  } catch {
    return noStore({ error: 'invalid' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return noStore({ error: 'invalid' }, 400);
  }

  try {
    const supabase = getSupabase();
    console.log('Supabase PUT upsert running...');
    const { error } = await supabase
      .from(TABLE_NAME)
      .upsert({ id: 1, data: body }, { onConflict: 'id' });

    if (error) {
      console.log('Supabase PUT error:', error);
      throw error;
    }
    return noStore({ ok: true });
  } catch (error) {
    console.log('PUT catch error:', error);
    return storageError(error);
  }
}
