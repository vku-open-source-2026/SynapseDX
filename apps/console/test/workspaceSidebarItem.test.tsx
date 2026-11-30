// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import * as React from "react";
import { WorkspaceSidebarItem } from "../src/components/workspaces/WorkspaceSidebarItem";
import { setWorkspaceIconPreference } from "../src/lib/workspaceIconPreferences";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("WorkspaceSidebarItem", () => {
  it("opens the icon editor with the resolved fallback", () => {
    const onEditIcon = vi.fn();
    render(
      <WorkspaceSidebarItem
        active={false}
        icon="clipboard-check"
        itemKey="section:tasks"
        label="Tasks"
        onEditIcon={onEditIcon}
        onSelect={vi.fn()}
        product="city"
        userKey="org:demo:member"
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Change icon for Tasks" }),
    );
    expect(onEditIcon).toHaveBeenCalledWith({
      key: "section:tasks",
      label: "Tasks",
      fallback: "clipboard-check",
      current: "clipboard-check",
    });
  });

  it("renders the member's saved icon for the selected app", () => {
    setWorkspaceIconPreference(
      "org:demo:member",
      "sos",
      "section:tasks",
      "siren",
    );
    const { container } = render(
      <WorkspaceSidebarItem
        active
        icon="clipboard-check"
        itemKey="section:tasks"
        label="Tasks"
        onEditIcon={vi.fn()}
        onSelect={vi.fn()}
        product="sos"
        userKey="org:demo:member"
      />,
    );

    expect(container.querySelector(".lucide-siren")).toBeTruthy();
    expect(container.querySelector(".lucide-clipboard-check")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Tasks" }).getAttribute("aria-current"),
    ).toBe("page");
  });

  it("updates immediately when the member chooses another icon", () => {
    const { container } = render(
      <WorkspaceSidebarItem
        active={false}
        icon="clipboard-check"
        itemKey="section:tasks"
        label="Tasks"
        onEditIcon={vi.fn()}
        onSelect={vi.fn()}
        product="city"
        userKey="org:demo:member"
      />,
    );

    expect(container.querySelector(".lucide-clipboard-check")).toBeTruthy();
    act(() => {
      setWorkspaceIconPreference(
        "org:demo:member",
        "city",
        "section:tasks",
        "target",
      );
    });
    expect(container.querySelector(".lucide-target")).toBeTruthy();
    expect(container.querySelector(".lucide-clipboard-check")).toBeNull();
  });
});
