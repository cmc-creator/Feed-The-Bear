#!/usr/bin/env node
/* ════════════════════════════════════════════════════════════
   Feed The Bear - Publish firestore.rules via Firebase Rules API
   Uses FIREBASE_SERVICE_ACCOUNT (the same JSON env var Vercel uses)
   so rules can be deployed without installing firebase-tools.
   Usage: node scripts/deploy-firestore-rules.js
   ════════════════════════════════════════════════════════════ */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const RULES_PATH = path.join(ROOT, 'firestore.rules');
const FIREBASERC_PATH = path.join(ROOT, '.firebaserc');

function b64url (input) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getAccessToken (sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${claim}`;
  const sig = crypto.createSign('RSA-SHA256').update(signingInput).sign(sa.private_key);
  const assertion = `${signingInput}.${b64url(sig)}`;

  const resp = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data.access_token) {
    throw new Error(`OAuth token exchange failed (${resp.status}): ${JSON.stringify(data).slice(0, 300)}`);
  }
  return data.access_token;
}

(async () => {
  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!rawSa) {
    console.error('FIREBASE_SERVICE_ACCOUNT env var is not set.');
    process.exit(1);
  }
  const sa = JSON.parse(rawSa);
  const rc = JSON.parse(fs.readFileSync(FIREBASERC_PATH, 'utf8'));
  const projectId = sa.project_id || rc.projects?.default;
  if (!projectId) throw new Error('Could not determine Firebase projectId.');

  const rulesContent = fs.readFileSync(RULES_PATH, 'utf8');
  const token = await getAccessToken(sa);
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  // 1. Create a new ruleset (validates syntax server-side before releasing)
  const createResp = await fetch(`https://firebaserules.googleapis.com/v1/projects/${projectId}/rulesets`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: {
        files: [{ name: 'firestore.rules', content: rulesContent }],
      },
    }),
  });
  const ruleset = await createResp.json();
  if (!createResp.ok || !ruleset.name) {
    throw new Error(`Ruleset creation failed (${createResp.status}): ${JSON.stringify(ruleset).slice(0, 500)}`);
  }

  // 2. Point the live cloud.firestore release at the new ruleset
  const releaseName = `projects/${projectId}/releases/cloud.firestore`;
  const patchResp = await fetch(`https://firebaserules.googleapis.com/v1/${releaseName}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      release: { name: releaseName, rulesetName: ruleset.name },
      updateMask: 'rulesetName',
    }),
  });
  const release = await patchResp.json();
  if (!patchResp.ok) {
    throw new Error(`Release update failed (${patchResp.status}): ${JSON.stringify(release).slice(0, 500)}`);
  }

  console.log(`Published firestore.rules to ${projectId} -> ${ruleset.name}`);
})().catch(err => {
  console.error('[deploy-firestore-rules] failed:', err.message);
  process.exit(1);
});
