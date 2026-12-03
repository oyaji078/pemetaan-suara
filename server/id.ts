import { randomUUID } from "node:crypto"

export type IdPrefix = "a" | "b" | "e" | "g" | "h" | "k" | "p" | "q" | "u" | "v"

export const newId = (prefix: IdPrefix) => `${prefix}${randomUUID().replaceAll("-", "")}`
