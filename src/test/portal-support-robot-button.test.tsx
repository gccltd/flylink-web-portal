import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalSupportRobotButton } from "../features/user-portal/support/portal-support-robot-button";

afterEach(() => cleanup());

test("robot button summons support and carries no unread dot by default", () => {
  const onOpen = vi.fn();
  const { container } = render(
    <PortalSupportRobotButton locale="zh" onOpen={onOpen} />,
  );
  const button = screen.getByRole("button", { name: "支持中心" });
  expect(button).toHaveAttribute("data-support-robot", "true");
  expect(button).toHaveAttribute("aria-haspopup", "dialog");
  expect(button).toHaveAttribute("aria-expanded", "false");
  expect(container.querySelector("[data-support-robot-unread]")).toBeNull();
  fireEvent.click(button);
  expect(onOpen).toHaveBeenCalledTimes(1);
});

test("unread support replies show the red dot and count in the label", () => {
  const { container } = render(
    <PortalSupportRobotButton locale="zh" unreadCount={2} active onOpen={() => {}} />,
  );
  const button = screen.getByRole("button", { name: "支持中心，2 条未读回复" });
  expect(button).toHaveAttribute("aria-expanded", "true");
  expect(container.querySelector("[data-support-robot-unread]"))
    .toHaveAttribute("data-support-robot-unread", "2");
});

test("english label", () => {
  render(<PortalSupportRobotButton locale="en" unreadCount={1} onOpen={() => {}} />);
  expect(screen.getByRole("button", { name: "Support center, 1 unread replies" }))
    .toBeInTheDocument();
});
