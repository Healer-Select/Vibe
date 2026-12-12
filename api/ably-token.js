// Vercel serverless function: issues short-lived Ably tokens so the API key stays on the server.
// Set ABLY_API_KEY in Vercel -> Project -> Settings -> Environment Variables, then redeploy.
import * as AblyModule from 'ably';

const Ably = AblyModule.default ?? AblyModule;
const CODE_RE = /^[A-Z0-9]{4,12}$/;
// An Ably API key looks like  appId.keyId:secret
const KEY_RE = /^[\w-]+\.[\w-]+:[\w\-+/=]+$/;

// Tolerate common paste mistakes: spaces, quotes, or "ABLY_API_KEY=" in front of the value.
const cleanKey = (raw) =>
  String(raw || '')
    .trim()
    .replace(/^ABLY_API_KEY\s*=\s*/i, '')
    .replace(/^["']|["']$/g, '')
    .trim();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = cleanKey(process.env.ABLY_API_KEY);
  if (!key) {
    res.status(500).json({ error: 'ABLY_API_KEY is not configured on the server' });
    return;
  }
  if (!KEY_RE.test(key)) {
    res.status(500).json({
      error: 'ABLY_API_KEY has the wrong format. Paste the full key from Ably (it looks like xxxx.yyyy:zzzz), not the key name.',
    });
    return;
  }

  const clientId = String((req.query && req.query.clientId) || '').toUpperCase();
  if (!CODE_RE.test(clientId)) {
    res.status(400).json({ error: 'Invalid clientId' });
    return;
  }

  try {
    const rest = new Ably.Rest({ key });
    const tokenRequest = await rest.auth.createTokenRequest({
      clientId,
      ttl: 60 * 60 * 1000, // 1 hour; the Ably SDK renews automatically
      // Only the app's own channels (named vibe-<hash>) are reachable with this token.
      capability: JSON.stringify({ 'vibe-*': ['publish', 'subscribe', 'presence'] }),
    });
    res.status(200).json(tokenRequest);
  } catch (err) {
    console.error('Ably token error', err);
    res.status(500).json({ error: 'Could not create token', detail: String((err && err.message) || err).slice(0, 200) });
  }
}
