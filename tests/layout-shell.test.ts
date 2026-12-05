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

const moreButton = /<button\b[^>]* aria-label="更多"[^>]*>/;
const themeButton = /<button\b[^>]* aria-label="切换到(?:亮色|暗色)主题"[^>]*>/;

const expectBrandLink = (markup: string) => {
  const brandLink = markup.match(
    /<a\b[^>]* href="\/"[^>]*>(?:(?!<\/a>)[\s\S])*?<img\b[^>]* src="\/favicon\.svg"[^>]*>/,
  )?.[0];
  expect(brandLink).toContain(`aria-label="${siteConfig.name}"`);
};

describe("LayoutShell SSR", () => {
  it("renders the brand and public navigation with the theme button immediately after the nav", () => {
    const markup = renderShell("/");
    expectBrandLink(markup);
    const nav = markup.match(/<nav\b[^>]* aria-label="主导航"[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? "";
    for (const label of ["影音", "游戏", "搜索", "直播记录"]) {
      expect(nav).toMatch(new RegExp(`<a\\b[^>]* aria-label="${label}"[^>]*>`));
    }
    expect(nav).not.toContain('aria-label="关于"');
    expect(nav).not.toContain('href="/about"');
    expect(nav).not.toContain(">关于<");
    expect(nav).toMatch(/<a\b[^>]*href="\/search"/);
    expect(nav).toMatch(moreButton);
    expect(markup).toMatch(new RegExp(`</nav>\\s*${themeButton.source}`));
  });

  it("marks the More button as active on the About route", () => {
    const activeClass = "font-medium";
    const moreButtonClasses = (path: string) =>
      renderShell(path).match(moreButton)?.[0].match(/ class="([^"]*)"/)?.[1].split(/\s+/);

    expect(moreButtonClasses("/about")).toContain(activeClass);
    expect(moreButtonClasses("/")).not.toContain(activeClass);
  });

  it("marks search as the current page", () => {
    const markup = renderShell("/search");
    expect(markup).toMatch(/<a\b(?=[^>]*href="\/search")(?=[^>]*aria-current="page")[^>]*>/);
  });

  it("renders the brand and theme button without navigation or admin controls on signed-out admin SSR", () => {
    const markup = renderShell("/admin");
    expectBrandLink(markup);
    expect(markup).not.toContain('aria-label="后台模块导航"');
    expect(markup).not.toContain('href="/search"');
    expect(markup).not.toMatch(moreButton);
    expect(markup).not.toContain('aria-label="管理员菜单：');
    expect(markup).toMatch(themeButton);
  });
});
