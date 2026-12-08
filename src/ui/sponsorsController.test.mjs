import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSponsors } from '../../workers/src/handlers/sponsors.js';

function createMockDb() {
  const donations = [];
  const sponsors = [];
  return {
    donations,
    sponsors,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.includes('INSERT OR IGNORE INTO donations')) {
                const [reference, gateway, type, name, email, amount, currency, gateway_payment_id, brand_image_url] = args;
                if (!donations.some((d) => d.reference === reference)) {
                  donations.push({
                    reference,
                    gateway,
                    type,
                    name,
                    email,
                    amount,
                    currency,
                    status: 'paid',
                    gateway_payment_id,
                    brand_image_url,
                  });
                }
              } else if (sql.includes('INSERT OR IGNORE INTO sponsors')) {
                const [donation_reference, name, image_url, amount, currency] = args;
                if (!sponsors.some((s) => s.donation_reference === donation_reference)) {
                  sponsors.push({
                    id: sponsors.length + 1,
                    donation_reference,
                    name,
                    image_url,
                    amount,
                    currency,
                    active: 1,
                    created_at: '2026-12-08T14:00:00Z',
                  });
                }
              }
              return { success: true };
            },
          };
        },
        async all() {
          return {
            results: sponsors.map((s) => ({
              id: s.id,
              name: s.name,
              imageUrl: s.image_url,
              amount: s.amount,
              currency: s.currency,
              createdAt: s.created_at,
            })),
          };
        },
      };
    },
  };
}

test('sponsors handler only writes brand image URL to D1 after Paystack payment succeeds', async () => {
  const db = createMockDb();
  const env = {
    DB: db,
    PAYSTACK_SECRET_KEY: 'sk_test_123',
    PAYSTACK_PUBLIC_KEY: 'pk_test_123',
    IMGBB_API_KEY: 'imgbb_test_123',
  };

  const originalFetch = globalThis.fetch;
  try {
    // 1. ImgBB upload should NOT write to D1
    globalThis.fetch = async (url) => {
      if (String(url).startsWith('https://api.imgbb.com/1/upload')) {
        return Response.json({
          success: true,
          data: { display_url: 'https://i.ibb.co/example/brand.png' },
        });
      }
      if (String(url).startsWith('https://api.paystack.co/transaction/verify/EEPS-FAIL')) {
        return Response.json({
          status: true,
          data: { status: 'abandoned', amount: 500000, currency: 'NGN' },
        });
      }
      if (String(url).startsWith('https://api.paystack.co/transaction/verify/EEPS-OK')) {
        return Response.json({
          status: true,
          data: {
            id: 9991,
            status: 'success',
            amount: 500000,
            currency: 'NGN',
            customer: { email: 'brand@example.com' },
            metadata: {
              type: 'brand',
              name: 'Civic Watch',
              email: 'brand@example.com',
              imageUrl: 'https://i.ibb.co/example/brand.png',
            },
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const uploadRes = await handleSponsors(
      new Request('https://example.com/api/sponsors/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: 'data:image/png;base64,AAAA', fileName: 'brand.png' }),
      }),
      env,
    );
    const uploadJson = await uploadRes.json();
    assert.equal(uploadJson.ok, true);
    assert.equal(uploadJson.imageUrl, 'https://i.ibb.co/example/brand.png');
    assert.equal(db.sponsors.length, 0);
    assert.equal(db.donations.length, 0);

    // 2. Unsuccessful Paystack verify should NOT write to D1
    const failRes = await handleSponsors(
      new Request('https://example.com/api/sponsors/paystack/verify?reference=EEPS-FAIL'),
      env,
    );
    const failJson = await failRes.json();
    assert.equal(failJson.paid, false);
    assert.equal(db.sponsors.length, 0);
    assert.equal(db.donations.length, 0);

    // 3. Successful Paystack verify writes both donation and sponsor image URL to D1
    const okRes = await handleSponsors(
      new Request('https://example.com/api/sponsors/paystack/verify?reference=EEPS-OK'),
      env,
    );
    const okJson = await okRes.json();
    assert.equal(okJson.paid, true);
    assert.equal(okJson.sponsorRecorded, true);
    assert.equal(db.donations.length, 1);
    assert.equal(db.sponsors.length, 1);
    assert.equal(db.sponsors[0].image_url, 'https://i.ibb.co/example/brand.png');

    // 4. GET /api/sponsors returns the verified sponsor
    const listRes = await handleSponsors(
      new Request('https://example.com/api/sponsors'),
      env,
    );
    const listJson = await listRes.json();
    assert.equal(listJson.sponsors.length, 1);
    assert.equal(listJson.sponsors[0].name, 'Civic Watch');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sponsors handler verifies NOWPayments brand sponsorship with signed claimToken', async () => {
  const db = createMockDb();
  const env = {
    DB: db,
    NOWPAYMENTS_API_KEY: 'np_test_secret_key',
  };

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      if (String(url) === 'https://api.nowpayments.io/v1/invoice') {
        return Response.json({
          id: 'inv_42',
          invoice_url: 'https://nowpayments.io/payment/?iid=inv_42',
        });
      }
      if (String(url).startsWith('https://api.nowpayments.io/v1/payment/?')) {
        return Response.json({
          data: [
            {
              payment_id: 'pay_777',
              invoice_id: 'inv_42',
              payment_status: 'finished',
            },
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const initRes = await handleSponsors(
      new Request('https://example.com/api/sponsors/nowpayments/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'crypto@example.com',
          name: 'OpenPoll',
          type: 'brand',
          amount: 25,
          imageUrl: 'https://i.ibb.co/example/openpoll.png',
        }),
      }),
      env,
    );
    const initJson = await initRes.json();
    assert.equal(initJson.ok, true);
    assert.ok(initJson.claimToken);
    assert.equal(db.sponsors.length, 0);

    const verifyRes = await handleSponsors(
      new Request('https://example.com/api/sponsors/nowpayments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: initJson.reference,
          invoiceId: initJson.invoiceId,
          claimToken: initJson.claimToken,
        }),
      }),
      env,
    );
    const verifyJson = await verifyRes.json();
    assert.equal(verifyJson.paid, true);
    assert.equal(verifyJson.sponsorRecorded, true);
    assert.equal(db.sponsors.length, 1);
    assert.equal(db.sponsors[0].image_url, 'https://i.ibb.co/example/openpoll.png');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

