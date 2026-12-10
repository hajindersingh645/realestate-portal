import sanitizeHtml from 'sanitize-html';

/**
 * Staff-written page content, cleaned when saved so the front end may render it as HTML.
 * Allow-list only: no attributes but `href`, only `https:` or relative links, external links
 * marked `nofollow noopener`. Disallowed tags are dropped with their content.
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'h2', 'h3', 'ul', 'ol', 'li', 'strong', 'em', 'a', 'br'],
  allowedAttributes: { a: ['href', 'rel'] },
  allowedSchemes: ['https'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'completelyDiscard',
  transformTags: {
    a: (tagName, attribs) => {
      const out: sanitizeHtml.Attributes = {};
      if (attribs.href !== undefined) out.href = attribs.href;
      if (attribs.href?.startsWith('https://') === true) out.rel = 'nofollow noopener';
      return { tagName, attribs: out };
    },
  },
};

/** Clean HTML, or null when nothing is left. */
export function sanitizeContent(html: string): string | null {
  const clean = sanitizeHtml(html, OPTIONS).trim();
  return clean === '' ? null : clean;
}
