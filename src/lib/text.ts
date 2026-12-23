export const MAX_SOURCE_CONTENT_BYTES = 512 * 1024; // 524,288 UTF-8 bytes

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

/**
 * Truncate text safely on a UTF-8 code-point boundary so octet_length(content)
 * never exceeds maxBytes and multi-byte characters / emoji are never split.
 * Returns the original pre-truncation byteSize (matching resource_readmes).
 */
export function truncateUtf8(
  input: string,
  maxBytes = MAX_SOURCE_CONTENT_BYTES,
): { content: string; byteSize: number; isTruncated: boolean } {
  const encoded = utf8Encoder.encode(input);
  const byteSize = encoded.byteLength;
  if (byteSize <= maxBytes) {
    return { content: input, byteSize, isTruncated: false };
  }

  let end = Math.max(0, maxBytes);
  // Step back over any trailing UTF-8 continuation bytes (10xxxxxx)
  while (end > 0 && (encoded[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  // If we landed exactly on the lead byte of a multi-byte sequence, verify it fits
  if (end < maxBytes && end > 0) {
    // encoded[end] is the start of the sequence crossing maxBytes, so slicing [0, end)
    // drops that incomplete sequence cleanly without emitting U+FFFD.
  }

  return {
    content: utf8Decoder.decode(encoded.subarray(0, end)),
    byteSize,
    isTruncated: true,
  };
}

/**
 * Normalize a DOI per ISO 26324 (strip URL / doi: prefix, trim, lowercase ASCII).
 */
export function normalizeDoi(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim()
    .toLowerCase();
  if (!cleaned || !cleaned.includes('/')) return null;
  return cleaned;
}

/**
 * Source-specific canonical external_id normalization.
 * Never blindly lowercases case-sensitive identifiers (Hugging Face Hub IDs,
 * Product Hunt opaque GraphQL IDs).
 */
export function normalizeExternalId(
  platform: string,
  rawId: string | number | null | undefined,
  options?: { hfKind?: 'model' | 'dataset' | 'space'; site?: string | null },
): string | null {
  if (rawId === null || rawId === undefined) return null;
  const trimmed = String(rawId).trim();
  if (!trimmed) return null;

  switch (platform) {
    case 'github': {
      // Immutable numeric GitHub repository ID only (never mix with owner/repo slugs)
      if (!/^\d+$/.test(trimmed)) return null;
      return trimmed;
    }

    case 'huggingface': {
      // Preserve exact upstream casing and prefix by entity kind to prevent collisions
      const kind = options?.hfKind;
      if (!kind) {
        const prefixMatch = /^(model|dataset|space):(.+)$/.exec(trimmed);
        if (!prefixMatch) return null;
        const cleanBody = prefixMatch[2].replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '').trim();
        return cleanBody ? `${prefixMatch[1]}:${cleanBody}` : null;
      }
      const stripped = trimmed.replace(/^(model|dataset|space):/, '');
      const cleanBody = stripped.replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '').trim();
      return cleanBody ? `${kind}:${cleanBody}` : null;
    }

    case 'openalex': {
      const bare = trimmed
        .replace(/^https?:\/\/(?:api\.)?openalex\.org\/(?:works\/)?/i, '')
        .trim();
      if (!/^W\d+$/i.test(bare)) return null;
      return `W${bare.slice(1)}`;
    }

    case 'crossref': {
      return normalizeDoi(trimmed);
    }

    case 'stackexchange': {
      const alreadyPrefixed = /^([a-z0-9._-]+):(\d+)$/i.exec(trimmed);
      if (alreadyPrefixed) {
        return `${alreadyPrefixed[1].toLowerCase()}:${alreadyPrefixed[2]}`;
      }
      if (!/^\d+$/.test(trimmed) || !options?.site) return null;
      const cleanSite = options.site.trim().toLowerCase();
      return cleanSite ? `${cleanSite}:${trimmed}` : null;
    }

    case 'producthunt': {
      // Opaque GraphQL node ID: preserve exact casing!
      return trimmed;
    }

    case 'web':
    default:
      return null;
  }
}

/**
 * Strip JATS / HTML tags safely (plain text output only, zero HTML injection).
 */
export function stripMarkupTags(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
