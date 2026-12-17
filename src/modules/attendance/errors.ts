export function attendanceErrorMessage(
  error: { message?: string } | null,
): string {
  const msg = (error?.message ?? "").toLowerCase();
  if (msg.includes("clock-in is allowed at"))
    return error?.message ?? "Clock-in is not allowed yet.";
  if (msg.includes("unfinished attendance"))
    return "You already have an unfinished attendance record. Please clock out first.";
  if (msg.includes("no active attendance"))
    return "No active attendance record found. Please clock in first.";
  if (msg.includes("break is already active") || msg.includes("already active"))
    return "A break is already active.";
  if (msg.includes("while a break is active"))
    return "Please end your break before clocking out.";
  if (msg.includes("no active break")) return "No break is currently active.";
  if (msg.includes("only an active"))
    return "Your account is not active. Contact an administrator.";
  if (msg.includes("not authorized") || msg.includes("only administrators"))
    return "You are not permitted to perform this action.";
  if (msg.includes("already been reviewed"))
    return "This correction request has already been reviewed.";
  if (msg.includes("acknowledge their own hours"))
    return "You cannot acknowledge your own hours.";
  if (msg.includes("only completed attendance can be acknowledged"))
    return "Only completed attendance can be acknowledged.";
  if (
    msg.includes("manager or admin can acknowledge") ||
    msg.includes("managers and administrators can acknowledge")
  )
    return "Only managers and administrators can acknowledge hours.";
  if (msg.includes("own correction") || msg.includes("own records"))
    return "You cannot perform this action on your own request.";
  if (msg.includes("pending"))
    return "A correction request is already pending for this record.";
  if (msg.includes("cannot be in the future"))
    return "Corrected timestamps cannot be in the future.";
  if (msg.includes("reason is required")) return "A reason is required.";
  if (msg.includes("at least one corrected"))
    return "Request at least one corrected timestamp.";
  if (
    msg.includes("before corrected clock-in") ||
    msg.includes("before clock-in") ||
    msg.includes("order") ||
    msg.includes("conflict")
  ) {
    return "The corrected times are inconsistent with the record or its breaks.";
  }
  return "The operation could not be completed. Please try again.";
}
