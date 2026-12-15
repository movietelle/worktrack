import { z } from "zod";

const dateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
  .optional()
  .or(z.literal(""));
const timeField = z
  .string()
  .regex(/^\d{2}:\d{2}$/, "Enter a valid time")
  .optional()
  .or(z.literal(""));

/**
 * Correction request payload. Date+time pairs are wall-clock values in the
 * organization timezone; the server action converts them to instants.
 * Strict: privileged fields (status, reviewer, employee) cannot be smuggled in.
 */
export const correctionRequestSchema = z
  .object({
    attendance_id: z.string().uuid("Select an attendance record"),
    clock_in_date: dateField,
    clock_in_time: timeField,
    clock_out_date: dateField,
    clock_out_time: timeField,
    reason: z
      .string()
      .trim()
      .min(3, "Give a brief reason (at least 3 characters)")
      .max(500),
  })
  .strict()
  .superRefine((v, ctx) => {
    const hasIn = Boolean(v.clock_in_date && v.clock_in_time);
    const hasOut = Boolean(v.clock_out_date && v.clock_out_time);
    if (
      (v.clock_in_date && !v.clock_in_time) ||
      (v.clock_in_time && !v.clock_in_date)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["clock_in_time"],
        message: "Enter both date and time for corrected clock-in",
      });
    }
    if (
      (v.clock_out_date && !v.clock_out_time) ||
      (v.clock_out_time && !v.clock_out_date)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["clock_out_time"],
        message: "Enter both date and time for corrected clock-out",
      });
    }
    if (!hasIn && !hasOut) {
      ctx.addIssue({
        code: "custom",
        path: ["clock_in_date"],
        message: "Enter at least one corrected timestamp",
      });
    }
  });

export type CorrectionRequestInput = z.infer<typeof correctionRequestSchema>;

export const acknowledgeAttendanceSchema = z
  .object({
    attendance_id: z.string().uuid("Invalid attendance record"),
  })
  .strict();

export const reviewAdjustmentSchema = z
  .object({
    adjustment_id: z.string().uuid("Invalid correction request"),
    reviewer_comments: z.string().trim().max(500).optional().or(z.literal("")),
  })
  .strict();
