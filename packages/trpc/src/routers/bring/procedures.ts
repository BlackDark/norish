import { TRPCError } from "@trpc/server";
import { z } from "zod";

import type {
  BringListDto,
  UserBringConfigWithoutPasswordDto,
} from "@norish/shared/contracts/dto/bring-config";
import {
  deleteBringConfig,
  getBringConfigDecrypted,
  getBringConfigWithoutPassword,
  saveBringConfig,
} from "@norish/db/repositories/bring-config";
import { BringAuthError, BringClient, BringRequestError } from "@norish/shared-server/bring/client";
import { createLogger } from "@norish/shared-server/logger";
import { BringItemInputSchema } from "@norish/shared/contracts/zod/bring-config";

import { authedProcedure } from "../../middleware";
import { router } from "../../trpc";

const log = createLogger("bring-procedures");

const TestBringConnectionInputSchema = z.object({
  email: z.email(),
  password: z.string().optional(),
});

const SaveBringConfigProcedureInputSchema = z.object({
  version: z.number().int().positive().optional(),
  email: z.email(),
  password: z.string().optional(),
  listUuid: z.string().min(1).nullable().optional(),
  listName: z.string().max(200).nullable().optional(),
  enabled: z.boolean(),
});

const DeleteBringConfigInputSchema = z.object({
  version: z.number().int().positive().optional(),
});

const AddBringItemsInputSchema = z.object({
  items: z.array(BringItemInputSchema).min(1).max(200),
});

function mapBringError(error: unknown): TRPCError {
  if (error instanceof BringAuthError) {
    return new TRPCError({
      code: "UNAUTHORIZED",
      message: error.message,
      cause: error,
    });
  }

  if (error instanceof BringRequestError) {
    return new TRPCError({
      code: "BAD_GATEWAY",
      message: error.message,
      cause: error,
    });
  }

  return new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "Unexpected error communicating with Bring!",
    cause: error,
  });
}

export const bringRouter = router({
  getConfig: authedProcedure.query(
    async ({ ctx }): Promise<UserBringConfigWithoutPasswordDto | null> => {
      return getBringConfigWithoutPassword(ctx.user.id);
    }
  ),

  testConnection: authedProcedure
    .input(TestBringConnectionInputSchema)
    .mutation(async ({ ctx, input }): Promise<{ ok: true; lists: BringListDto[] }> => {
      let password = input.password?.trim();

      if (!password) {
        const existing = await getBringConfigDecrypted(ctx.user.id);

        if (!existing?.password) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Password is required to test a new Bring! connection",
          });
        }

        password = existing.password;
      }

      const client = new BringClient();

      try {
        await client.login(input.email, password);
        const lists = await client.loadLists();

        return { ok: true, lists };
      } catch (error) {
        log.warn({ err: error, userId: ctx.user.id }, "Bring! connection test failed");
        throw mapBringError(error);
      }
    }),

  saveConfig: authedProcedure
    .input(SaveBringConfigProcedureInputSchema)
    .mutation(async ({ ctx, input }): Promise<UserBringConfigWithoutPasswordDto> => {
      const userId = ctx.user.id;
      let password = input.password?.trim();

      if (!password) {
        const existing = await getBringConfigDecrypted(userId);

        if (!existing?.password) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Password is required for new Bring! configurations",
          });
        }

        password = existing.password;
      }

      const result = await saveBringConfig(userId, {
        version: input.version,
        email: input.email,
        password,
        listUuid: input.listUuid ?? null,
        listName: input.listName ?? null,
        enabled: input.enabled,
      });

      if (result.stale) {
        const current = await getBringConfigWithoutPassword(userId);

        if (!current) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Bring! configuration changed before this update was applied",
          });
        }

        return current;
      }

      const saved = await getBringConfigWithoutPassword(userId);

      if (!saved) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to retrieve saved Bring! configuration",
        });
      }

      return saved;
    }),

  deleteConfig: authedProcedure
    .input(DeleteBringConfigInputSchema.optional())
    .mutation(async ({ ctx, input }): Promise<{ deleted: true }> => {
      const result = await deleteBringConfig(ctx.user.id, input?.version);

      if (result.stale) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Bring! configuration changed before it could be removed",
        });
      }

      return { deleted: true };
    }),

  addItems: authedProcedure
    .input(AddBringItemsInputSchema)
    .mutation(async ({ ctx, input }): Promise<{ count: number; listName: string | null }> => {
      const config = await getBringConfigDecrypted(ctx.user.id);

      if (!config || !config.enabled || !config.listUuid) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Bring! integration is not enabled or no shopping list is selected",
        });
      }

      const client = new BringClient();

      try {
        await client.login(config.email, config.password);
        await client.batchAddItems(config.listUuid, input.items);
      } catch (error) {
        log.warn({ err: error, userId: ctx.user.id }, "Failed to push items to Bring!");
        throw mapBringError(error);
      }

      return {
        count: input.items.length,
        listName: config.listName,
      };
    }),
});
