import { z } from "zod";

const timeField = z.string().regex(/^\d{2}:\d{2}$/, "Enter a valid time");

export const organizationWorkHoursSchema = z
  .object({
    workday_start_time: timeField,
    workday_end_time: timeField,
    work_hours_enforced: z.coerce.boolean(),
    clock_in_early_minutes: z.coerce
      .number()
      .int()
      .min(0, "Must be at least 0")
      .max(120, "Must be at most 120"),
  })
  .superRefine((value, ctx) => {
    const [sh, sm] = value.workday_start_time.split(":").map(Number);
    const [eh, em] = value.workday_end_time.split(":").map(Number);
    const start = sh * 60 + sm;
    const end = eh * 60 + em;
    if (end <= start) {
      ctx.addIssue({
        code: "custom",
        message: "End time must be after start time",
        path: ["workday_end_time"],
      });
    }
  });

export function pgTimeFromInput(time: string): string {
  return `${time}:00`;
}
