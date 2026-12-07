import { z } from "zod";

const timeZone = z
  .string()
  .trim()
  .max(64)
  .refine((value) => {
    // Only named zones, not machine-local time or fixed numeric offsets.
    if (value !== "UTC" && !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$/.test(value)) return false;
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Enter a time zone such as Africa/Lagos or UTC.");

export const openingHoursSchema = z.object({
  weekly: z.string().trim().min(1, "Enter the usual hours or clear the entire schedule.").max(500),
  timeZone,
  exceptions: z.string().trim().max(300).nullable().default(null),
});

export type OpeningHours = z.infer<typeof openingHoursSchema>;
