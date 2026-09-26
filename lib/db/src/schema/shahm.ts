import { integer, jsonb, pgTable } from "drizzle-orm/pg-core";

export const shahmStateTable = pgTable("shahm_state", {
  id: integer("id").primaryKey(),
  data: jsonb("data").notNull(),
});