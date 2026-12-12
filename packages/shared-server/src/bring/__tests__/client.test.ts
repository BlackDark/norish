import { describe, expect, it, vi } from "vitest";

import { BringAuthError, BringClient, BringRequestError } from "../client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("BringClient", () => {
  it("logs in, loads lists, and batch-adds items with the expected headers and payload", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          uuid: "user-uuid-1",
          publicUuid: "public-uuid-1",
          access_token: "token-abc",
          token_type: "Bearer",
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          lists: [
            { listUuid: "list-1", name: "Home", theme: "ch.publisheria.bring.theme.home" },
            { listUuid: "list-2", name: "Party" },
          ],
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = new BringClient({ fetchImpl: fetchMock });

    const session = await client.login("user@example.com", "secret-pass");

    expect(session).toEqual({
      uuid: "user-uuid-1",
      publicUuid: "public-uuid-1",
      accessToken: "token-abc",
      tokenType: "Bearer",
    });

    const lists = await client.loadLists();

    expect(lists).toHaveLength(2);
    expect(lists[0]).toMatchObject({ listUuid: "list-1", name: "Home" });

    await client.batchAddItems("list-1", [{ name: "Milk", spec: "500 ml" }, { name: "Salt" }]);

    expect(fetchMock).toHaveBeenCalledTimes(3);

    const [loginUrl, loginInit] = fetchMock.mock.calls[0]!;

    expect(loginUrl).toBe("https://api.getbring.com/rest/v2/bringauth");
    expect(loginInit?.method).toBe("POST");
    expect(loginInit?.body).toBe("email=user%40example.com&password=secret-pass");

    const [listsUrl, listsInit] = fetchMock.mock.calls[1]!;

    expect(listsUrl).toBe("https://api.getbring.com/rest/bringusers/user-uuid-1/lists");
    expect(listsInit?.headers).toMatchObject({
      Authorization: "Bearer token-abc",
      "X-BRING-USER-UUID": "user-uuid-1",
      "X-BRING-PUBLIC-USER-UUID": "public-uuid-1",
    });

    const [itemsUrl, itemsInit] = fetchMock.mock.calls[2]!;

    expect(itemsUrl).toBe("https://api.getbring.com/rest/v2/bringlists/list-1/items");
    expect(itemsInit?.method).toBe("PUT");
    const parsedBody = JSON.parse(String(itemsInit?.body)) as {
      changes: Array<Record<string, unknown>>;
      sender: string;
    };

    expect(parsedBody).toEqual({
      changes: [
        {
          uuid: expect.any(String),
          accuracy: "0.0",
          altitude: "0.0",
          latitude: "0.0",
          longitude: "0.0",
          itemId: "Milk",
          spec: "500 ml",
          operation: "TO_PURCHASE",
        },
        {
          uuid: expect.any(String),
          accuracy: "0.0",
          altitude: "0.0",
          latitude: "0.0",
          longitude: "0.0",
          itemId: "Salt",
          spec: "",
          operation: "TO_PURCHASE",
        },
      ],
      sender: "norish",
    });
    expect(parsedBody.changes[0]?.uuid).not.toBe(parsedBody.changes[1]?.uuid);
  });

  it("throws BringAuthError on 401 during login", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({}, 401));
    const client = new BringClient({ fetchImpl: fetchMock });

    await expect(client.login("user@example.com", "wrong")).rejects.toBeInstanceOf(BringAuthError);
  });

  it("throws BringRequestError on 500 or network failure", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({}, 500))
      .mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const client = new BringClient({ fetchImpl: fetchMock });

    await expect(client.login("user@example.com", "pass")).rejects.toBeInstanceOf(
      BringRequestError
    );
    await expect(client.login("user@example.com", "pass")).rejects.toBeInstanceOf(
      BringRequestError
    );
  });

  it("skips the HTTP call when batchAddItems is given an empty list", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new BringClient({ fetchImpl: fetchMock });

    await client.batchAddItems("list-1", []);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws BringAuthError when batchAddItems is called before login", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new BringClient({ fetchImpl: fetchMock });

    await expect(client.batchAddItems("list-1", [{ name: "Milk" }])).rejects.toBeInstanceOf(
      BringAuthError
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws BringRequestError when Bring! returns non-JSON on a 200 response", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("<html>proxy error</html>", { status: 200 }));
    const client = new BringClient({ fetchImpl: fetchMock });

    await expect(client.login("user@example.com", "pass")).rejects.toBeInstanceOf(
      BringRequestError
    );
  });
});
