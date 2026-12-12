// Vercel serverless function: issues short-lived Ably tokens so the API key stays on the server.
// Set ABLY_API_KEY in Vercel -> Project -> Settings -> Environment Variables.
import Ably from 'ably';

const CODE_RE = /^[A-Z0-9]{4,12}$/;

export default async function handler(req, res) {
  const key = process.env.ABLY_API_KEY;
  if (!key) {
    res.status(500).json({ error: 'ABLY_API_KEY is not configured on the server' });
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
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(tokenRequest);
  } catch (err) {
    console.error('Ably token error', err);
    res.status(500).json({ error: 'Could not create token' });
  }
}
