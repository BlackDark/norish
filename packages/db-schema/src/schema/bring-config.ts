import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "./auth";
import { versionColumn } from "./shared";

export const userBringConfig = pgTable("user_bring_config", {
  userId: text("user_id")
    .primaryKey()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  emailEnc: text("email_enc").notNull(),
  passwordEnc: text("password_enc").notNull(),
  listUuid: text("list_uuid"),
  listName: text("list_name"),
  enabled: boolean("enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  ...versionColumn,
});
