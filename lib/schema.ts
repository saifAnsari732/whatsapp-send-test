import { z } from "zod";
const clean = (min: number, max: number) =>
  z
    .string()
    .max(max)
    .transform((v) =>
      v
        .normalize("NFC")
        .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069\s]+/gu, " ")
        .trim(),
    )
    .pipe(
      z
        .string()
        .min(min, "Enter at least " + min + " characters")
        .max(max),
    );
export const lead = z
  .object({
    name: clean(3, 80),
    phone: z
      .string()
      .regex(/^(?:\+?91)?[6-9]\d{9}$/, "Enter a valid 10-digit mobile number")
      .transform((v) => v.slice(-10)),
    address: clean(10, 400),
  })
  .strict();
export type Lead = z.infer<typeof lead>;
export const e164 = (phone: string) => "+91" + phone.slice(-10);
