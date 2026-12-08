import { integer, jsonb, pgTable } from "drizzle-orm/pg-core";

export const haramStateTable = pgTable("haram_state", {
  id: integer("id").primaryKey(),
  data: jsonb("data").notNull(),
});