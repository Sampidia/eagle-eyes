/**
 * Cloudflare Worker handler for Nigeria Election Monitoring Sponsors & Donations:
 * - GET  /api/sponsors                    -> list verified brand sponsors from D1
 * - POST /api/sponsors/upload-image       -> upload brand logo to ImgBB (no D1 write)
 * - POST /api/sponsors/paystack/init      -> initialize Paystack transaction
 * - GET  /api/sponsors/paystack/verify    -> verify Paystack payment & record in D1 if paid
 * - POST /api/sponsors/nowpayments/init   -> create NOWPayments crypto invoice
 * - POST /api/sponsors/nowpayments/verify -> verify NOWPayments payment & record in D1 if paid
 */

const memDonations = new Map();
const memSponsors = [];

const PAID_NOWPAYMENTS_STATUSES = new Set(['finished', 'confirmed']);

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function isValidHttpUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function generateReference(prefix) {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

async function signPayload(payload, secret) {
  const json = JSON.stringify(payload);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret || 'fallback-dev-secret'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(json));
  const sigHex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return `${b64}.${sigHex}`;
}

async function verifySignedPayload(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [b64, sigHex] = parts;
  let json;
  try {
    json = decodeURIComponent(escape(atob(b64)));
  } catch {
    return null;
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret || 'fallback-dev-secret'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const sigBytes = new Uint8Array(
    (sigHex.match(/.{1,2}/g) || []).map((h) => parseInt(h, 16)),
  );
  const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(json));
  if (!valid) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

async function recordVerifiedDonation(env, record) {
  const {
    reference,
    gateway,
    type,
    name = '',
    email,
    amount,
    currency,
    gatewayPaymentId = '',
    brandImageUrl = '',
  } = record;

  const isBrand = type === 'brand' && isValidHttpUrl(brandImageUrl);

  if (env.DB) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO donations
       (reference, gateway, type, name, email, amount, currency, status, gateway_payment_id, brand_image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?)`,
    )
      .bind(
        reference,
        gateway,
        type,
        name,
        email,
        Number(amount) || 0,
        currency,
        String(gatewayPaymentId || ''),
        isBrand ? brandImageUrl : '',
      )
      .run();

    if (isBrand) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO sponsors
         (donation_reference, name, image_url, amount, currency, active)
         VALUES (?, ?, ?, ?, ?, 1)`,
      )
        .bind(reference, name, brandImageUrl, Number(amount) || 0, currency)
        .run();
    }
    return isBrand;
  }

  if (!memDonations.has(reference)) {
    memDonations.set(reference, { ...record, status: 'paid' });
    if (isBrand) {
      memSponsors.unshift({
        id: memSponsors.length + 1,
        donation_reference: reference,
        name,
        image_url: brandImageUrl,
        amount: Number(amount) || 0,
        currency,
        created_at: new Date().toISOString(),
      });
    }
  }
  return isBrand;
}

export async function handleSponsors(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  // 1. GET /api/sponsors — list active verified sponsors
  if (path === '/api/sponsors' && request.method === 'GET') {
    if (env.DB) {
      try {
        const { results } = await env.DB.prepare(
          `SELECT id, name, image_url AS imageUrl, amount, currency, created_at AS createdAt
           FROM sponsors
           WHERE active = 1
           ORDER BY created_at DESC, id DESC
           LIMIT 50`,
        ).all();
        return jsonResponse({ ok: true, sponsors: results || [] });
      } catch {
        return jsonResponse({ ok: true, sponsors: [] });
      }
    }
    return jsonResponse({
      ok: true,
      sponsors: memSponsors.map((s) => ({
        id: s.id,
        name: s.name,
        imageUrl: s.image_url,
        amount: s.amount,
        currency: s.currency,
        createdAt: s.created_at,
      })),
    });
  }

  // 2. POST /api/sponsors/upload-image — upload brand image to ImgBB (no D1 write)
  if (path === '/api/sponsors/upload-image' && request.method === 'POST') {
    if (!env.IMGBB_API_KEY) {
      return jsonResponse(
        { ok: false, error: 'IMGBB_API_KEY is not configured on the Cloudflare Worker.' },
        503,
      );
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const rawBase64 = String(body?.imageBase64 || '').replace(
      /^data:image\/[a-zA-Z0-9+.-]+;base64,/,
      '',
    );
    if (!rawBase64 || rawBase64.length > 8 * 1024 * 1024) {
      return jsonResponse(
        { ok: false, error: 'Image is missing or exceeds the 6MB upload limit.' },
        400,
      );
    }

    const form = new FormData();
    form.append('image', rawBase64);
    if (body?.fileName) {
      form.append('name', String(body.fileName).slice(0, 80));
    }

    const imgbbRes = await fetch(
      `https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.IMGBB_API_KEY)}`,
      { method: 'POST', body: form },
    );
    const imgbbData = await imgbbRes.json().catch(() => null);
    const imageUrl = imgbbData?.data?.display_url || imgbbData?.data?.url || '';
    if (!imgbbRes.ok || !imgbbData?.success || !isValidHttpUrl(imageUrl)) {
      return jsonResponse(
        {
          ok: false,
          error: imgbbData?.error?.message || 'ImgBB image upload failed.',
        },
        502,
      );
    }
    return jsonResponse({ ok: true, imageUrl });
  }

  // 3. POST /api/sponsors/paystack/init
  if (path === '/api/sponsors/paystack/init' && request.method === 'POST') {
    if (!env.PAYSTACK_SECRET_KEY) {
      return jsonResponse(
        { ok: false, error: 'PAYSTACK_SECRET_KEY is not configured on the Cloudflare Worker.' },
        503,
      );
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const email = String(body?.email || '').trim();
    const name = String(body?.name || '').trim().slice(0, 120);
    const type = body?.type === 'brand' ? 'brand' : 'anonymous';
    const amount = Number(body?.amount);
    const imageUrl = String(body?.imageUrl || '').trim();

    if (!isValidEmail(email)) {
      return jsonResponse({ ok: false, error: 'Please enter a valid email address.' }, 400);
    }
    if (!Number.isFinite(amount) || amount < 100) {
      return jsonResponse({ ok: false, error: 'Minimum Paystack amount is 100 NGN.' }, 400);
    }
    if (type === 'brand' && !isValidHttpUrl(imageUrl)) {
      return jsonResponse({ ok: false, error: 'Brand sponsorship requires a valid uploaded image.' }, 400);
    }

    const reference = generateReference('EEPS');
    const origin = request.headers.get('origin') || url.origin;
    const callbackUrl = isValidHttpUrl(body?.callbackUrl)
      ? body.callbackUrl
      : `${origin}/?sponsor_gateway=paystack&sponsor_ref=${encodeURIComponent(reference)}`;
    const cancelUrl = isValidHttpUrl(body?.cancelUrl)
      ? body.cancelUrl
      : `${origin}/?sponsor_gateway=paystack&sponsor_cancelled=1`;

    const psRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        amount: Math.round(amount * 100),
        currency: 'NGN',
        reference,
        callback_url: callbackUrl,
        metadata: {
          type,
          name,
          email,
          imageUrl: type === 'brand' ? imageUrl : '',
          cancel_action: cancelUrl,
        },
      }),
    });

    const psData = await psRes.json().catch(() => null);
    if (!psRes.ok || !psData?.status || !psData?.data?.authorization_url) {
      return jsonResponse(
        { ok: false, error: psData?.message || 'Failed to initialize Paystack transaction.' },
        502,
      );
    }

    return jsonResponse({
      ok: true,
      reference,
      authorizationUrl: psData.data.authorization_url,
      accessCode: psData.data.access_code,
      publicKey: env.PAYSTACK_PUBLIC_KEY || '',
    });
  }

  // 4. GET /api/sponsors/paystack/verify?reference=...
  if (path === '/api/sponsors/paystack/verify' && request.method === 'GET') {
    if (!env.PAYSTACK_SECRET_KEY) {
      return jsonResponse(
        { ok: false, error: 'PAYSTACK_SECRET_KEY is not configured on the Cloudflare Worker.' },
        503,
      );
    }
    const reference = url.searchParams.get('reference')?.trim() || '';
    if (!reference) {
      return jsonResponse({ ok: false, error: 'reference is required' }, 400);
    }

    const psRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
        },
      },
    );
    const psData = await psRes.json().catch(() => null);
    if (!psRes.ok || !psData?.status) {
      return jsonResponse(
        { ok: false, error: psData?.message || 'Paystack verification failed.' },
        502,
      );
    }

    const tx = psData.data || {};
    if (tx.status !== 'success') {
      return jsonResponse({
        ok: true,
        paid: false,
        status: tx.status || 'pending',
        reference,
      });
    }

    const meta = tx.metadata || {};
    const type = meta.type === 'brand' ? 'brand' : 'anonymous';
    const sponsorRecorded = await recordVerifiedDonation(env, {
      reference,
      gateway: 'paystack',
      type,
      name: String(meta.name || ''),
      email: String(meta.email || tx.customer?.email || ''),
      amount: Number(tx.amount || 0) / 100,
      currency: tx.currency || 'NGN',
      gatewayPaymentId: String(tx.id || ''),
      brandImageUrl: type === 'brand' ? String(meta.imageUrl || '') : '',
    });

    return jsonResponse({
      ok: true,
      paid: true,
      status: 'success',
      reference,
      sponsorRecorded,
    });
  }

  // 5. POST /api/sponsors/nowpayments/init
  if (path === '/api/sponsors/nowpayments/init' && request.method === 'POST') {
    if (!env.NOWPAYMENTS_API_KEY) {
      return jsonResponse(
        { ok: false, error: 'NOWPAYMENTS_API_KEY is not configured on the Cloudflare Worker.' },
        503,
      );
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const email = String(body?.email || '').trim();
    const name = String(body?.name || '').trim().slice(0, 120);
    const type = body?.type === 'brand' ? 'brand' : 'anonymous';
    const amount = Number(body?.amount);
    const imageUrl = String(body?.imageUrl || '').trim();

    if (!isValidEmail(email)) {
      return jsonResponse({ ok: false, error: 'Please enter a valid email address.' }, 400);
    }
    if (!Number.isFinite(amount) || amount < 1) {
      return jsonResponse({ ok: false, error: 'Minimum NOWPayments amount is $1 USD.' }, 400);
    }
    if (type === 'brand' && !isValidHttpUrl(imageUrl)) {
      return jsonResponse({ ok: false, error: 'Brand sponsorship requires a valid uploaded image.' }, 400);
    }

    const reference = generateReference('EENP');
    const origin = request.headers.get('origin') || url.origin;
    const successUrl = isValidHttpUrl(body?.successUrl)
      ? body.successUrl
      : `${origin}/?sponsor_gateway=nowpayments&sponsor_ref=${encodeURIComponent(reference)}`;
    const cancelUrl = isValidHttpUrl(body?.cancelUrl)
      ? body.cancelUrl
      : `${origin}/?sponsor_gateway=nowpayments&sponsor_cancelled=1`;

    const npRes = await fetch('https://api.nowpayments.io/v1/invoice', {
      method: 'POST',
      headers: {
        'x-api-key': env.NOWPAYMENTS_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        price_amount: amount,
        price_currency: 'usd',
        order_id: reference,
        order_description:
          type === 'brand'
            ? `Eagle Eyes Brand Sponsorship (${name || email})`
            : 'Eagle Eyes Anonymous Election Monitoring Donation',
        success_url: successUrl,
        cancel_url: cancelUrl,
      }),
    });

    const npData = await npRes.json().catch(() => null);
    if (!npRes.ok || !npData?.invoice_url || !npData?.id) {
      return jsonResponse(
        { ok: false, error: npData?.message || 'Failed to create NOWPayments invoice.' },
        502,
      );
    }

    const signingSecret = env.NOWPAYMENTS_API_KEY;
    const claimToken = await signPayload(
      {
        reference,
        invoiceId: String(npData.id),
        type,
        name,
        email,
        amount,
        imageUrl: type === 'brand' ? imageUrl : '',
      },
      signingSecret,
    );

    return jsonResponse({
      ok: true,
      reference,
      invoiceId: String(npData.id),
      invoiceUrl: npData.invoice_url,
      publicKey: env.NOWPAYMENTS_PUBLIC_KEY || '',
      claimToken,
    });
  }

  // 6. POST /api/sponsors/nowpayments/verify
  if (path === '/api/sponsors/nowpayments/verify' && request.method === 'POST') {
    if (!env.NOWPAYMENTS_API_KEY) {
      return jsonResponse(
        { ok: false, error: 'NOWPAYMENTS_API_KEY is not configured on the Cloudflare Worker.' },
        503,
      );
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const claim = await verifySignedPayload(body?.claimToken, env.NOWPAYMENTS_API_KEY);
    if (!claim || !claim.reference || !claim.invoiceId) {
      return jsonResponse({ ok: false, error: 'Invalid or missing payment claim token.' }, 400);
    }

    let paymentStatus = 'waiting';
    let gatewayPaymentId = '';

    // Check payments list filtered by invoiceId or paymentId
    const paymentId = String(body?.paymentId || '').trim();
    if (paymentId) {
      const pRes = await fetch(
        `https://api.nowpayments.io/v1/payment/${encodeURIComponent(paymentId)}`,
        { headers: { 'x-api-key': env.NOWPAYMENTS_API_KEY } },
      );
      const pData = await pRes.json().catch(() => null);
      if (pRes.ok && pData?.payment_status) {
        paymentStatus = String(pData.payment_status).toLowerCase();
        gatewayPaymentId = String(pData.payment_id || paymentId);
      }
    } else {
      const listRes = await fetch(
        `https://api.nowpayments.io/v1/payment/?limit=20&orderBy=created_at&sortBy=desc`,
        { headers: { 'x-api-key': env.NOWPAYMENTS_API_KEY } },
      );
      const listData = await listRes.json().catch(() => null);
      const match = (listData?.data || []).find(
        (p) =>
          String(p.invoice_id || '') === String(claim.invoiceId) ||
          String(p.order_id || '') === String(claim.reference),
      );
      if (match) {
        paymentStatus = String(match.payment_status || 'waiting').toLowerCase();
        gatewayPaymentId = String(match.payment_id || '');
      }
    }

    if (!PAID_NOWPAYMENTS_STATUSES.has(paymentStatus)) {
      return jsonResponse({
        ok: true,
        paid: false,
        status: paymentStatus,
        reference: claim.reference,
      });
    }

    const sponsorRecorded = await recordVerifiedDonation(env, {
      reference: claim.reference,
      gateway: 'nowpayments',
      type: claim.type,
      name: claim.name,
      email: claim.email,
      amount: claim.amount,
      currency: 'USD',
      gatewayPaymentId,
      brandImageUrl: claim.type === 'brand' ? claim.imageUrl : '',
    });

    return jsonResponse({
      ok: true,
      paid: true,
      status: paymentStatus,
      reference: claim.reference,
      sponsorRecorded,
    });
  }

  return jsonResponse({ ok: false, error: 'Sponsors endpoint not found' }, 404);
}

