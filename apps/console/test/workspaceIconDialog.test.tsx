// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { WorkspaceIconDialog } from "../src/components/workspaces/WorkspaceIcon";

afterEach(cleanup);

describe("WorkspaceIconDialog", () => {
  it("searches the curated registry and selects an icon", () => {
    const onSelect = vi.fn();
    render(
      <WorkspaceIconDialog
        open
        onClose={vi.fn()}
        itemLabel="Tasks"
        value="clipboard-check"
        fallback="clipboard-check"
        onSelect={onSelect}
        onReset={vi.fn()}
      />,
    );

    expect(screen.getByRole("dialog", { name: "Change icon" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search icons"), {
      target: { value: "siren" },
    });
    expect(screen.queryByRole("button", { name: "Use Inbox icon" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use Siren icon" }));
    expect(onSelect).toHaveBeenCalledWith("siren");
  });

  it("resets a custom icon to its product default", () => {
    const onReset = vi.fn();
    render(
      <WorkspaceIconDialog
        open
        onClose={vi.fn()}
        itemLabel="Inbox"
        value="megaphone"
        fallback="radio"
        onSelect={vi.fn()}
        onReset={onReset}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Reset to default/i }),
    );
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
