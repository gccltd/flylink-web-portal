import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ModalFrame } from "../shared/public/modal-frame";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
  document.body.style.paddingRight = "";
  document.documentElement.style.overflow = "";
});

function renderFrame(onClose = vi.fn()) {
  const utils = render(
    <ModalFrame
      closeLabel="关闭"
      onClose={onClose}
      title="充值 Coins"
      titleId="test-modal-frame-title"
    >
      <p>Modal body</p>
    </ModalFrame>,
  );
  return { ...utils, onClose };
}

describe("ModalFrame portal", () => {
  test("renders the dialog into document.body, outside the call site", () => {
    const { container } = renderFrame();
    const dialog = screen.getByRole("dialog", { name: "充值 Coins" });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.contains(dialog)).toBe(true);
    const backdrop = dialog.closest(".modal-backdrop");
    expect(backdrop).not.toBeNull();
    expect(backdrop!.parentElement).toHaveClass("portal-modal-root");
    expect(backdrop!.parentElement!.parentElement).toBe(document.body);
  });

  test("closes from a 36px × button with no visible text label", () => {
    const { onClose } = renderFrame();
    const closeButton = screen.getByRole("button", { name: "关闭" });
    expect(closeButton).toHaveClass("modal-close-button");
    expect(closeButton.textContent).toBe("");
    expect(closeButton.querySelector("svg")).not.toBeNull();
    fireEvent.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("locks body scrolling while open and restores the previous value on close", () => {
    document.body.style.overflow = "auto";
    const { unmount } = renderFrame();
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("auto");
    expect(document.documentElement.style.overflow).toBe("");
  });

  test("keeps the scroll lock held while a second modal is open", () => {
    const first = renderFrame();
    const second = renderFrame();
    expect(document.body.style.overflow).toBe("hidden");
    first.unmount();
    expect(document.body.style.overflow).toBe("hidden");
    second.unmount();
    expect(document.body.style.overflow).toBe("");
  });

  test("focuses the title on open and restores focus to the opener on close", () => {
    const { rerender } = render(
      <button type="button">Outside action</button>,
    );
    const outside = screen.getByRole("button", { name: "Outside action" });
    outside.focus();
    expect(document.activeElement).toBe(outside);
    rerender(
      <>
        <button type="button">Outside action</button>
        <ModalFrame
          closeLabel="关闭"
          onClose={vi.fn()}
          title="充值 Coins"
          titleId="test-modal-frame-title"
        >
          <p>Modal body</p>
        </ModalFrame>
      </>,
    );
    expect(screen.getByRole("heading", { name: "充值 Coins" })).toHaveFocus();
    // Closing the modal unmounts only the modal; the opener stays on the
    // page and must receive focus back.
    rerender(<button type="button">Outside action</button>);
    expect(outside).toHaveFocus();
  });

  test("closes on Escape", () => {
    const { onClose } = renderFrame();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("does not close on Escape while the close control is disabled", () => {
    const onClose = vi.fn();
    render(
      <ModalFrame
        closeDisabled
        closeLabel="关闭"
        onClose={onClose}
        title="充值 Coins"
        titleId="test-modal-frame-title"
      >
        <p>Modal body</p>
      </ModalFrame>,
    );
    expect(screen.getByRole("button", { name: "关闭" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
});
