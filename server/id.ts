import { randomUUID } from "node:crypto"

export type IdPrefix = "a" | "b" | "e" | "g" | "h" | "k" | "p" | "u" | "v"

export const newId = (prefix: IdPrefix) => `${prefix}${randomUUID().replaceAll("-", "")}`
