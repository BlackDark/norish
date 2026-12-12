import { createInsertSchema, createSelectSchema, createUpdateSchema } from "drizzle-zod";
import { z } from "zod";

import { userBringConfig } from "@norish/db-schema/schema";

export const UserBringConfigSelectSchema = createSelectSchema(userBringConfig);

export const UserBringConfigInsertSchema = createInsertSchema(userBringConfig).omit({
  createdAt: true,
  updatedAt: true,
});

export const UserBringConfigUpdateSchema = createUpdateSchema(userBringConfig).omit({
  userId: true,
  createdAt: true,
  updatedAt: true,
});

export const UserBringConfigDecryptedSchema = z.object({
  userId: z.string(),
  email: z.email(),
  password: z.string(),
  listUuid: z.string().nullable(),
  listName: z.string().nullable(),
  enabled: z.boolean(),
  version: z.number(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const UserBringConfigWithoutPasswordSchema = UserBringConfigDecryptedSchema.omit({
  password: true,
});

export const SaveBringConfigInputSchema = z.object({
  version: z.number().int().positive().optional(),
  email: z.email(),
  password: z.string().min(1),
  listUuid: z.string().min(1).nullable().optional(),
  listName: z.string().max(200).nullable().optional(),
  enabled: z.boolean(),
});

export const BringListSchema = z.object({
  listUuid: z.string(),
  name: z.string(),
  theme: z.string().optional(),
});

export const BringItemInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  spec: z.string().trim().max(200).optional(),
});
