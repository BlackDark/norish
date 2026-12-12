import type { z } from "zod";

import type {
  BringItemInputSchema,
  BringListSchema,
  SaveBringConfigInputSchema,
  UserBringConfigDecryptedSchema,
  UserBringConfigInsertSchema,
  UserBringConfigSelectSchema,
  UserBringConfigUpdateSchema,
} from "@norish/shared/contracts/zod/bring-config";

export type UserBringConfigDto = z.output<typeof UserBringConfigSelectSchema>;
export type UserBringConfigInsertDto = z.input<typeof UserBringConfigInsertSchema>;
export type UserBringConfigUpdateDto = z.input<typeof UserBringConfigUpdateSchema>;
export type UserBringConfigDecryptedDto = z.output<typeof UserBringConfigDecryptedSchema>;
export type UserBringConfigWithoutPasswordDto = Omit<UserBringConfigDecryptedDto, "password">;
export type SaveBringConfigInputDto = z.input<typeof SaveBringConfigInputSchema>;
export type BringListDto = z.output<typeof BringListSchema>;
export type BringItemInputDto = z.input<typeof BringItemInputSchema>;
