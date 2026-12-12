import { and, eq, sql } from "drizzle-orm";

import type {
  SaveBringConfigInputDto,
  UserBringConfigDecryptedDto,
  UserBringConfigDto,
  UserBringConfigInsertDto,
} from "@norish/shared/contracts/dto/bring-config";
import { decrypt, encrypt } from "@norish/config/crypto";
import { db } from "@norish/db/drizzle";
import { userBringConfig } from "@norish/db/schema";
import {
  SaveBringConfigInputSchema,
  UserBringConfigSelectSchema,
} from "@norish/shared/contracts/zod/bring-config";

import type { MutationOutcome } from "./mutation-outcomes";
import { appliedOutcome, staleOutcome } from "./mutation-outcomes";

export async function getBringConfigByUserId(userId: string): Promise<UserBringConfigDto | null> {
  const rows = await db
    .select()
    .from(userBringConfig)
    .where(eq(userBringConfig.userId, userId))
    .limit(1);

  const row = rows[0];

  if (!row) return null;

  const validated = UserBringConfigSelectSchema.safeParse(row);

  if (!validated.success) throw new Error("Invalid Bring! config data");

  return validated.data;
}

function decryptConfig(config: UserBringConfigDto): UserBringConfigDecryptedDto {
  return {
    userId: config.userId,
    email: decrypt(config.emailEnc),
    password: decrypt(config.passwordEnc),
    listUuid: config.listUuid,
    listName: config.listName,
    enabled: config.enabled,
    version: config.version,
    createdAt: config.createdAt,
    updatedAt: config.updatedAt,
  };
}

export async function getBringConfigDecrypted(
  userId: string
): Promise<UserBringConfigDecryptedDto | null> {
  const config = await getBringConfigByUserId(userId);

  return config ? decryptConfig(config) : null;
}

export async function getBringConfigWithoutPassword(
  userId: string
): Promise<Omit<UserBringConfigDecryptedDto, "password"> | null> {
  const config = await getBringConfigByUserId(userId);

  if (!config) return null;

  return {
    userId: config.userId,
    email: decrypt(config.emailEnc),
    listUuid: config.listUuid,
    listName: config.listName,
    enabled: config.enabled,
    version: config.version,
    createdAt: config.createdAt,
    updatedAt: config.updatedAt,
  };
}

export async function saveBringConfig(
  userId: string,
  input: SaveBringConfigInputDto
): Promise<MutationOutcome<UserBringConfigDto>> {
  const validated = SaveBringConfigInputSchema.safeParse(input);

  if (!validated.success) throw new Error("Invalid Bring! config input");

  const encrypted: UserBringConfigInsertDto = {
    userId,
    emailEnc: encrypt(validated.data.email),
    passwordEnc: encrypt(validated.data.password),
    listUuid: validated.data.listUuid ?? null,
    listName: validated.data.listName ?? null,
    enabled: validated.data.enabled,
  };
  const requestedVersion = validated.data.version;

  const existing = await getBringConfigByUserId(userId);

  let row: UserBringConfigDto | undefined;

  if (!existing) {
    if (requestedVersion) {
      return staleOutcome();
    }

    [row] = await db.insert(userBringConfig).values(encrypted).onConflictDoNothing().returning();
  } else {
    const whereConditions = [eq(userBringConfig.userId, userId)];

    if (requestedVersion) {
      whereConditions.push(eq(userBringConfig.version, requestedVersion));
    }

    [row] = await db
      .update(userBringConfig)
      .set({
        ...encrypted,
        updatedAt: new Date(),
        version: sql`${userBringConfig.version} + 1`,
      })
      .where(and(...whereConditions))
      .returning();
  }

  if (!row) {
    return staleOutcome();
  }

  const result = UserBringConfigSelectSchema.safeParse(row);

  if (!result.success) throw new Error("Failed to save Bring! config");

  return appliedOutcome(result.data);
}

export async function deleteBringConfig(
  userId: string,
  version?: number
): Promise<MutationOutcome<void>> {
  const whereConditions = [eq(userBringConfig.userId, userId)];

  if (version) {
    whereConditions.push(eq(userBringConfig.version, version));
  }

  const deleted = await db
    .delete(userBringConfig)
    .where(and(...whereConditions))
    .returning({ userId: userBringConfig.userId });

  if (deleted.length === 0 && version) {
    return staleOutcome();
  }

  return appliedOutcome(undefined);
}
