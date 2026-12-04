// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from "vitest";
import {
  formatWorkspaceDate,
  localizeWorkspacePages,
  localizeWorkspaceText,
  workspaceFieldLabel,
  workspaceStatusLabel,
} from "../src/lib/workspaceI18n";

const page = {
  name: "Ticket collaboration",
  slug: "sos-ticket-board",
  product: "sos" as const,
  audience: "member" as const,
  roles: ["manager"],
  version: 1,
  widgets: [
    {
      id: "create",
      type: "form" as const,
      title: "Create ticket",
      resource: "tickets",
      fields: [
        { name: "emergency_event_id", label: "Emergency event id", type: "text" as const, required: true },
      ],
      productAction: { resource: "tickets", action: "create" },
    },
  ],
};

describe("SOS workspace localization", () => {
  it("translates display text but keeps machine identifiers intact", () => {
    const [localized] = localizeWorkspacePages([page], "vi");
    expect(localized.name).not.toBe(page.name);
    expect(localized.widgets[0].title).toBe("Tạo phiếu công việc");
    expect(localized.widgets[0].fields?.[0].label).toBe("ID sự kiện khẩn cấp");
    expect(localized.widgets[0].id).toBe("create");
    expect(localized.widgets[0].resource).toBe("tickets");
    expect(localized.widgets[0].fields?.[0].name).toBe("emergency_event_id");
    expect(localized.widgets[0].productAction).toEqual({ resource: "tickets", action: "create" });
    expect(localized.slug).toBe("sos-ticket-board");
  });

  it("returns the authoritative English bundle unchanged", () => {
    const [english] = localizeWorkspacePages([page], "en");
    expect(english).toBe(page);
    expect(localizeWorkspaceText("Accept ticket", "en")).toBe("Accept ticket");
  });

  it("falls back to the source string when a new key has no translation", () => {
    expect(localizeWorkspaceText("A label added after this release", "vi")).toBe(
      "A label added after this release",
    );
  });

  it("localizes table fields and status chips", () => {
    expect(workspaceFieldLabel("ticket_number", "vi")).toBe("Số phiếu");
    expect(workspaceFieldLabel("unknown_machine_field", "vi")).toBe("Unknown Machine Field");
    expect(workspaceStatusLabel("in_progress", "vi")).toBe("Đang thực hiện");
    expect(workspaceStatusLabel("accepted", "en")).toBe("accepted");
    expect(workspaceStatusLabel("a-value-without-a-status", "vi")).toBe("a-value-without-a-status");
  });

  it("formats dates using the selected locale", () => {
    const vi = formatWorkspaceDate("2026-12-04T10:30:00.000Z", "vi");
    const en = formatWorkspaceDate("2026-12-04T10:30:00.000Z", "en");
    expect(vi).not.toBe(en);
    expect(vi).toContain("2026");
    expect(formatWorkspaceDate("not-a-date", "vi")).toBe("not-a-date");
  });
});
