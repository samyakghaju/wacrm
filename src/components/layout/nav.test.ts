import { describe, expect, it } from "vitest";
import { NAV_ITEMS, activeNav } from "./nav";

describe("activeNav", () => {
  it("finds the page for its own path and the pages under it", () => {
    expect(activeNav("/contacts")?.item.href).toBe("/contacts");
    expect(activeNav("/automations/abc/edit")?.group.id).toBe("automation");
  });

  it("does not match a path that only starts with the same letters", () => {
    expect(activeNav("/inboxes")).toBeNull();
  });

  it("lists each page once", () => {
    const hrefs = NAV_ITEMS.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});
