export interface AboutMentionDirectoryEntry { name: string; uid?: string | null; linkUrl?: string | null }
export type AboutRichTextInlineToken =
  | { type: "text"; text: string }
  | { type: "strong"; text: string }
  | { type: "link"; label: string; href: string; external: boolean }
  | { type: "mention"; name: string; uid: string | null; href: string }
  | { type: "bvid"; bvid: string; href: string };
export type AboutRichTextBlock = { type: "paragraph"; lines: AboutRichTextInlineToken[][] };

export function sanitizeAboutLinkHref(raw: string): { href: string; external: boolean } | null {
  const value = raw.trim();
  if (/^\/(?![\/\\])/.test(value) && !/[\u0000-\u001f\u007f\\]/.test(value)) return { href: value, external: false };
  try {
    const url = new URL(value);
    if ((url.protocol === "http:" || url.protocol === "https:") && /^https?:\/\//i.test(value)) return { href: url.href, external: true };
  } catch { /* Invalid URL. */ }
  return null;
}

export function formatMentionToken(name: string, uid: string): string {
  return `@[${name.replace(/[\[\]\r\n]/g, "")}](uid:${uid.replace(/\D/g, "")})`;
}

export function parseAboutRichText(input: string, directory: readonly AboutMentionDirectoryEntry[] = []): AboutRichTextBlock[] {
  const entries = [...directory].filter(x => x.name).sort((a, b) => b.name.length - a.name.length);
  const boundary = (c: string | undefined) => !c || /[\s\p{P}\p{S}]/u.test(c);
  function parseLine(line: string): AboutRichTextInlineToken[] {
    const tokens: AboutRichTextInlineToken[] = [];
    let text = "";
    const flush = () => { if (text) { tokens.push({ type: "text", text }); text = ""; } };
    for (let i = 0; i < line.length;) {
      const rest = line.slice(i);
      const explicit = /^@\[([^\]\n]+)\]\(uid:(\d+)\)/.exec(rest);
      if (explicit) {
        flush(); tokens.push({ type: "mention", name: explicit[1], uid: explicit[2], href: `https://space.bilibili.com/${explicit[2]}` }); i += explicit[0].length; continue;
      }
      const bold = /^\*\*(.+?)\*\*/.exec(rest);
      if (bold) { flush(); tokens.push({ type: "strong", text: bold[1] }); i += bold[0].length; continue; }
      const link = /^\[([^\]\n]+)\]\(([^)\n]+)\)/.exec(rest);
      if (link) {
        const safe = sanitizeAboutLinkHref(link[2]);
        if (safe) { flush(); tokens.push({ type: "link", label: link[1], ...safe }); i += link[0].length; continue; }
        text += link[0]; i += link[0].length; continue;
      }
      if (rest[0] === "@") {
        const entry = entries.find(x => rest.startsWith(`@${x.name}`) && boundary(rest[1 + x.name.length]));
        const uid = entry?.uid && /^\d+$/.test(entry.uid) ? entry.uid : null;
        const href = uid ? `https://space.bilibili.com/${uid}` : entry?.linkUrl && sanitizeAboutLinkHref(entry.linkUrl)?.href;
        if (entry && href) { flush(); tokens.push({ type: "mention", name: entry.name, uid, href }); i += entry.name.length + 1; continue; }
      }
      const bv = /^BV[0-9A-Za-z]{10}/.exec(rest);
      if (bv && boundary(line[i - 1]) && boundary(line[i + bv[0].length])) {
        flush(); tokens.push({ type: "bvid", bvid: bv[0], href: `https://www.bilibili.com/video/${bv[0]}` }); i += bv[0].length; continue;
      }
      text += line[i++];
    }
    flush(); return tokens;
  }
  return input.replace(/\r\n?/g, "\n").split(/\n\n+/).map(paragraph => ({ type: "paragraph", lines: paragraph.split("\n").map(parseLine) }));
}
