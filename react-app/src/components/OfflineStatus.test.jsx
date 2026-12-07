import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import OfflineStatus from "./OfflineStatus.jsx";
import { getPendingChanges } from "../offline.js";

vi.mock("../offline.js", () => ({
  getPendingChanges: vi.fn(async () => []),
  getConflictedChanges: vi.fn(async () => []),
  synchronisePendingChanges: vi.fn(async () => ({ changes: 0 })),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("offline status", () => {
  it("shows nothing while online with nothing to synchronise", async () => {
    const { container } = render(<OfflineStatus />);
    await vi.waitFor(() => expect(getPendingChanges).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("shows how many changes wait to be synchronised", async () => {
    getPendingChanges.mockResolvedValue([{ id: "change-1" }]);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: "Sign in" }) })));
    render(<OfflineStatus />);
    expect(await screen.findByText(/1 pending/)).toBeInTheDocument();
  });
});
