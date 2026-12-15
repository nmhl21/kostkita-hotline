/**
 * Twilio Access Token minting for the browser web-call page (/call).
 *
 * Hand-rolled HS256 JWT — no `twilio` server SDK dependency needed.
 * Format follows Twilio's documented Access Token structure:
 *   header  { typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' }
 *   payload { jti, iss: API_KEY_SID, sub: ACCOUNT_SID, exp,
 *             grants: { identity, voice: { outgoing: { application_sid } } } }
 * Signed with the API key secret. The secret and the minted token are
 * NEVER logged anywhere in this codebase.
 */
'use strict';

import { createHmac } from 'node:crypto';

function base64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Mint a short-lived Voice access token.
 * Throws if any required credential is missing (caller maps that to 503).
 */
export function mintVoiceToken({
  accountSid,
  apiKey,
  apiSecret,
  twimlAppSid,
  identity = 'nur-demo',
  ttlSeconds = 600,
  nowSeconds = Math.floor(Date.now() / 1000),
} = {}) {
  if (!accountSid || !apiKey || !apiSecret || !twimlAppSid) {
    throw new Error('web-call credentials not configured');
  }
  const header = { typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' };
  const payload = {
    jti: `${apiKey}-${nowSeconds}`,
    iss: apiKey,
    sub: accountSid,
    exp: nowSeconds + ttlSeconds,
    grants: {
      identity,
      voice: {
        outgoing: { application_sid: twimlAppSid },
      },
    },
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = createHmac('sha256', apiSecret)
    .update(signingInput)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${signingInput}.${signature}`;
}
