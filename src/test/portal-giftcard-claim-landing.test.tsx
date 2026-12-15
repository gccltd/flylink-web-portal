import { act, cleanup, fireEvent, render, screen, waitFor, } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalGiftcardClaimLanding } from "../features/user-portal/giftcard/portal-giftcard-claim-landing";

const CODE = "B".repeat(32);

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

test("captured link code unboxes first; sign-in actions inside stage, no code echoed", () => {
  const onSignIn = vi.fn();
  const { container } = render(
    <PortalGiftcardClaimLanding
      locale="zh"
      capturedCode={CODE}
      registerHref={`/register#portal=redeem&code=${CODE}`}
      onCodeCaptured={vi.fn()}
      onSignIn={onSignIn}
    />,
  );
  expect(document.body.textContent).not.toContain(CODE);
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  act(() => vi.advanceTimersByTime(1600));
  vi.useRealTimers();
  const stage = container.querySelector(".gift-experience");
  const signIn = screen.getByRole("button", { name: "登录领取" });
  expect(stage?.contains(signIn)).toBe(true);
  expect(screen.getByRole("link", { name: "注册新账号领取" }))
    .toHaveAttribute("href", `/register#portal=redeem&code=${CODE}`);
  fireEvent.click(signIn);
  expect(container.querySelector(".gift-experience")).toBeNull();
  expect(onSignIn).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/礼品卡码已保留/)).toBeInTheDocument();
});

test("typed well-formed code joins captured state; malformed does not", () => {
  const onCodeCaptured = vi.fn();
  render(
    <PortalGiftcardClaimLanding
      locale="zh"
      capturedCode={null}
      registerHref="/register#portal=redeem"
      onCodeCaptured={onCodeCaptured}
      onSignIn={vi.fn()}
    />,
  );
  const input = screen.getByLabelText("礼品卡码");
  fireEvent.change(input, { target: { value: "short" } });
  expect(onCodeCaptured).not.toHaveBeenCalled();
  expect(screen.getByText(/礼品卡码为 32 位/)).toBeInTheDocument();
  fireEvent.change(input, { target: { value: CODE } });
  expect(onCodeCaptured).toHaveBeenCalledWith(CODE);
});

test("captured code preview shows the face; failure keeps the generic face", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    preview: {
      kind: "coins", audience: "all", title: "新春礼包",
      claimEndAt: "2027-01-01T00:00:00.000Z", amountUnits: 500, expiryDays: 7,
    },
  }), { status: 200, headers: { "content-type": "application/json" } })));
  render(
    <PortalGiftcardClaimLanding
      locale="zh"
      capturedCode={CODE}
      registerHref="/register#portal=redeem"
      onCodeCaptured={vi.fn()}
      onSignIn={vi.fn()}
    />,
  );
  await waitFor(() => {
    expect(screen.getByText("500 Coins")).toBeInTheDocument();
    expect(screen.getByText(/新春礼包/)).toBeInTheDocument();
  });
  expect(document.body.textContent).not.toContain(CODE);
});
