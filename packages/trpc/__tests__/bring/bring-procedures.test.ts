import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BringAuthError } from "@norish/shared-server/bring/client";
import { DEMO_REFUSED_PROCEDURES } from "@norish/shared-server/demo-mode";

import { bringRouter } from "../../src/routers/bring";
import { createMockUser } from "../recipes/test-utils";

const {
  getBringConfigDecryptedMock,
  getBringConfigWithoutPasswordMock,
  saveBringConfigMock,
  deleteBringConfigMock,
  loginMock,
  loadListsMock,
  batchAddItemsMock,
} = vi.hoisted(() => ({
  getBringConfigDecryptedMock: vi.fn(),
  getBringConfigWithoutPasswordMock: vi.fn(),
  saveBringConfigMock: vi.fn(),
  deleteBringConfigMock: vi.fn(),
  loginMock: vi.fn(),
  loadListsMock: vi.fn(),
  batchAddItemsMock: vi.fn(),
}));

vi.mock("@norish/shared-server/cache/household", () => ({
  getCachedHouseholdForUser: vi.fn().mockResolvedValue(null),
}));

vi.mock("@norish/db/repositories/bring-config", () => ({
  getBringConfigDecrypted: getBringConfigDecryptedMock,
  getBringConfigWithoutPassword: getBringConfigWithoutPasswordMock,
  saveBringConfig: saveBringConfigMock,
  deleteBringConfig: deleteBringConfigMock,
}));

vi.mock("@norish/shared-server/bring/client", async () => {
  const actual = await vi.importActual<typeof import("@norish/shared-server/bring/client")>(
    "@norish/shared-server/bring/client"
  );

  return {
    ...actual,
    BringClient: class {
      login = loginMock;
      loadLists = loadListsMock;
      batchAddItems = batchAddItemsMock;
    },
  };
});

function createCaller() {
  return bringRouter.createCaller({
    user: createMockUser({ id: "user-1" }),
    household: { id: "hh-1", name: "Home", users: [] },
    connectionId: null,
    operationId: null,
    writeHousehold: null,
  } as unknown as Parameters<typeof bringRouter.createCaller>[0]);
}

describe("bringRouter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refuses bring.* procedures in demo mode", () => {
    expect(DEMO_REFUSED_PROCEDURES).toContain("bring.");
  });

  it("maps BringAuthError to BAD_REQUEST instead of UNAUTHORIZED so Norish does not sign the user out", async () => {
    loginMock.mockRejectedValueOnce(new BringAuthError("Invalid Bring! email or password"));
    const caller = createCaller();

    const err = await caller
      .testConnection({ email: "user@example.com", password: "wrong" })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(TRPCError);
    expect((err as TRPCError).code).toBe("BAD_REQUEST");
    expect((err as TRPCError).code).not.toBe("UNAUTHORIZED");
  });

  it("preserves passwords with leading/trailing whitespace verbatim", async () => {
    loginMock.mockResolvedValueOnce({
      uuid: "u1",
      publicUuid: "p1",
      accessToken: "t",
      tokenType: "Bearer",
    });
    loadListsMock.mockResolvedValueOnce([{ listUuid: "list-1", name: "Home" }]);

    const caller = createCaller();
    const res = await caller.testConnection({
      email: "user@example.com",
      password: "  spaced pass  ",
    });

    expect(res).toEqual({ ok: true, lists: [{ listUuid: "list-1", name: "Home" }] });
    expect(loginMock).toHaveBeenCalledWith("user@example.com", "  spaced pass  ");
  });

  it("throws CONFLICT when saveConfig detects a stale version", async () => {
    saveBringConfigMock.mockResolvedValueOnce({ stale: true });
    const caller = createCaller();

    const err = await caller
      .saveConfig({
        version: 1,
        email: "user@example.com",
        password: "secret",
        listUuid: "list-1",
        listName: "Home",
        enabled: true,
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(TRPCError);
    expect((err as TRPCError).code).toBe("CONFLICT");
  });

  it("rejects enabling Bring! without a selected listUuid", async () => {
    const caller = createCaller();

    const err = await caller
      .saveConfig({
        email: "user@example.com",
        password: "secret",
        listUuid: null,
        listName: null,
        enabled: true,
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(TRPCError);
    expect((err as TRPCError).code).toBe("BAD_REQUEST");
  });
});
