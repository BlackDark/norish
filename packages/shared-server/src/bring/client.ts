import { randomUUID } from "node:crypto";
import { z } from "zod";

import type { BringItemInputDto, BringListDto } from "@norish/shared/contracts/dto/bring-config";

const BRING_API_BASE_URL = "https://api.getbring.com/rest";
const BRING_TIMEOUT_MS = 15_000;

/**
 * Headers required by Bring!'s REST API (matching the official client and Home Assistant's
 * bring-api integration).
 */
const DEFAULT_BRING_HEADERS: Record<string, string> = {
  "X-BRING-API-KEY": "cof4Nc6D8saplXjE3h3HXqHH8m7VU2i1Gs0g85Sp",
  "X-BRING-CLIENT": "android",
  "X-BRING-APPLICATION": "bring",
  "X-BRING-COUNTRY": "DE",
};

const BringAuthResponseSchema = z.object({
  uuid: z.string().min(1),
  publicUuid: z.string().min(1),
  access_token: z.string().min(1),
  token_type: z.string().default("Bearer"),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
});

const BringListsResponseSchema = z.object({
  lists: z.array(
    z.object({
      listUuid: z.string().min(1),
      name: z.string(),
      theme: z.string().optional(),
    })
  ),
});

export class BringAuthError extends Error {
  readonly status: number;

  constructor(message: string, status = 401) {
    super(message);
    this.name = "BringAuthError";
    this.status = status;
  }
}

export class BringRequestError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "BringRequestError";
    this.status = status;
  }
}

export type BringSession = {
  uuid: string;
  publicUuid: string;
  accessToken: string;
  tokenType: string;
};

export type BringClientOptions = {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
};

/**
 * Outbound client for Bring!'s REST API (`api.getbring.com`), authenticated with a user's
 * Bring! email and password. Requires no public/unauthenticated endpoints on the Norish server.
 */
export class BringClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private session: BringSession | null = null;

  constructor(options: BringClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? BRING_API_BASE_URL).replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    if (!this.session) {
      throw new BringAuthError("Not authenticated with Bring!");
    }

    return {
      ...DEFAULT_BRING_HEADERS,
      Authorization: `${this.session.tokenType} ${this.session.accessToken}`,
      "X-BRING-USER-UUID": this.session.uuid,
      "X-BRING-PUBLIC-USER-UUID": this.session.publicUuid,
      ...extra,
    };
  }

  async login(email: string, password: string): Promise<BringSession> {
    const body = new URLSearchParams({ email, password });

    let response: Response;

    try {
      response = await this.fetchImpl(`${this.baseUrl}/v2/bringauth`, {
        method: "POST",
        headers: {
          ...DEFAULT_BRING_HEADERS,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
        signal: AbortSignal.timeout(BRING_TIMEOUT_MS),
      });
    } catch (error) {
      throw new BringRequestError(
        `Could not reach Bring!: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw new BringAuthError("Invalid Bring! email or password", response.status);
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new BringRequestError(
        `Bring! login failed with HTTP ${response.status}`,
        response.status
      );
    }

    let raw: unknown;

    try {
      raw = await response.json();
    } catch {
      throw new BringRequestError("Bring! login returned invalid JSON", response.status);
    }

    const parsed = BringAuthResponseSchema.safeParse(raw);

    if (!parsed.success) {
      throw new BringRequestError("Unexpected Bring! login response");
    }

    this.session = {
      uuid: parsed.data.uuid,
      publicUuid: parsed.data.publicUuid,
      accessToken: parsed.data.access_token,
      tokenType: parsed.data.token_type,
    };

    return this.session;
  }

  async loadLists(): Promise<BringListDto[]> {
    const session = this.session;

    if (!session) {
      throw new BringAuthError("Not authenticated with Bring!");
    }

    let response: Response;

    try {
      response = await this.fetchImpl(
        `${this.baseUrl}/bringusers/${encodeURIComponent(session.uuid)}/lists`,
        {
          method: "GET",
          headers: this.authHeaders(),
          signal: AbortSignal.timeout(BRING_TIMEOUT_MS),
        }
      );
    } catch (error) {
      throw new BringRequestError(
        `Could not reach Bring!: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw new BringAuthError("Bring! authentication rejected", response.status);
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new BringRequestError(
        `Loading Bring! lists failed with HTTP ${response.status}`,
        response.status
      );
    }

    let raw: unknown;

    try {
      raw = await response.json();
    } catch {
      throw new BringRequestError("Bring! lists endpoint returned invalid JSON", response.status);
    }

    const parsed = BringListsResponseSchema.safeParse(raw);

    if (!parsed.success) {
      throw new BringRequestError("Unexpected Bring! lists response");
    }

    return parsed.data.lists;
  }

  async batchAddItems(listUuid: string, items: BringItemInputDto[]): Promise<void> {
    if (items.length === 0) return;

    const headers = this.authHeaders({ "Content-Type": "application/json" });
    const payload = {
      changes: items.map((item) => ({
        uuid: randomUUID(),
        accuracy: "0.0",
        altitude: "0.0",
        latitude: "0.0",
        longitude: "0.0",
        itemId: item.name,
        spec: item.spec ?? "",
        operation: "TO_PURCHASE",
      })),
      sender: "norish",
    };

    let response: Response;

    try {
      response = await this.fetchImpl(
        `${this.baseUrl}/v2/bringlists/${encodeURIComponent(listUuid)}/items`,
        {
          method: "PUT",
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(BRING_TIMEOUT_MS),
        }
      );
    } catch (error) {
      throw new BringRequestError(
        `Could not reach Bring!: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw new BringAuthError("Bring! authentication rejected", response.status);
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new BringRequestError(
        `Adding items to Bring! failed with HTTP ${response.status}`,
        response.status
      );
    }

    await response.body?.cancel();
  }
}
