const SECRET_MASK = '••••••••••••';

/**
 * Redacts personal home directory usernames in Windows and POSIX file paths.
 */
export function maskPath(filePath: string, enabled: boolean): string {
  if (!enabled || !filePath) return filePath;
  return filePath
    .replace(/[A-Za-z]:\\Users\\[^\\/\r\n]+/gi, '~')
    .replace(/\/(?:Users|home)\/[^/\r\n]+/g, '~');
}

/**
 * Redacts common API tokens and .env / JSON secret key-value entries for live recording.
 */
export function maskCodeSecrets(content: string, enabled: boolean): string {
  if (!enabled || !content) return content;

  let masked = content
    .replace(/\bsk-(?:live-|proj-|test-)?[A-Za-z0-9_-]{8,}\b/g, SECRET_MASK)
    .replace(/\bghp_[A-Za-z0-9]{8,}\b/g, SECRET_MASK)
    .replace(/\bAIza[A-Za-z0-9_-]{8,}\b/g, SECRET_MASK)
    .replace(/\bBearer\s+[A-Za-z0-9._-]{10,}\b/g, `Bearer ${SECRET_MASK}`);

  // .env style: API_KEY="secret" or TOKEN=secret
  masked = masked.replace(
    /^(\s*(?:export\s+)?[A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY)[A-Z0-9_]*\s*=\s*)(["']?)([^"'\r\n]+)\2/gim,
    `$1$2${SECRET_MASK}$2`
  );

  // JSON / JS object style: "apiKey": "secret"
  masked = masked.replace(
    /(["']?[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key)[A-Za-z0-9_-]*["']?\s*:\s*)(["'])([^"'\r\n]+)\2/gi,
    `$1$2${SECRET_MASK}$2`
  );

  return masked;
}
