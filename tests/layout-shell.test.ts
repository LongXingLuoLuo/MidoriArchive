import { describe, expect, it } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { siteConfig } from "../src/config/site.config";
import { LayoutShell } from "../src/web/components/LayoutShell";

const renderShell = (path: string) =>
  renderToStaticMarkup(
    createElement(MemoryRouter, { initialEntries: [path] }, createElement(LayoutShell)),
  );

describe("LayoutShell SSR", () => {
  it("renders the brand, public navigation, search and theme control on the home route", () => {
    const markup = renderShell("/");
    expect(markup).toContain(`aria-label="${siteConfig.name}"`);
    expect(markup).toMatch(/<a\b[^>]*href="\/"[^>]*>[\s\S]*?<img[^>]*src="\/favicon\.svg"/);
    for (const label of ["影音", "游戏", "搜索", "直播记录", "关于"]) {
      expect(markup).toContain(`aria-label="${label}"`);
    }
    expect(markup).toMatch(/<a\b[^>]*href="\/search"/);
    expect(markup).toMatch(/aria-label="切换到(?:亮色|暗色)主题"/);
  });

  it("marks search as the current page", () => {
    const markup = renderShell("/search");
    expect(markup).toMatch(/<a\b(?=[^>]*href="\/search")(?=[^>]*aria-current="page")[^>]*>/);
  });

  it("keeps the brand but omits search and the return link on the admin route", () => {
    const markup = renderShell("/admin");
    expect(markup).toMatch(/<a\b[^>]*href="\/"[^>]*>[\s\S]*?<img[^>]*src="\/favicon\.svg"/);
    expect(markup).toContain('aria-label="后台模块导航"');
    expect(markup).not.toContain('aria-label="返回前台"');
    expect(markup).not.toContain('href="/search"');
  });
});
