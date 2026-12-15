import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("Stage 9 configuration UI and CSP hygiene", () => {
  it("ships static configuration editor without inline scripts or secret storage", () => {
    const html = fs.readFileSync(path.resolve("public/index.html"), "utf8");
    const js = fs.readFileSync(path.resolve("public/scripts/app.js"), "utf8");
    const headers = fs.readFileSync(path.resolve("public/_headers"), "utf8");

    expect(html).not.toContain("<script>");
    expect(html).toContain('<script type="module" src="/scripts/app.js"></script>');
    expect(js).not.toContain("localStorage");
    expect(js).not.toContain("sessionStorage");
    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("frame-ancestors 'none'");
  });
});
