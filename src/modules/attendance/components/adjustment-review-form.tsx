"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import {
  type AttendanceActionState,
  approveAdjustmentAction,
  rejectAdjustmentAction,
} from "@/modules/attendance/actions";

const initialState: AttendanceActionState = {};

export function AdjustmentReviewForm({
  adjustmentId,
}: {
  adjustmentId: string;
}) {
  const [approveState, approveAction, approving] = useActionState(
    approveAdjustmentAction,
    initialState,
  );
  const [rejectState, rejectAction, rejecting] = useActionState(
    rejectAdjustmentAction,
    initialState,
  );
  const error = approveState.error ?? rejectState.error;
  const success = approveState.success ?? rejectState.success;

  return (
    <div className="flex flex-col gap-2">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}
      <form className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="adjustment_id" value={adjustmentId} />
        <div>
          <Label htmlFor={`comments-${adjustmentId}`}>
            Reviewer comments (optional)
          </Label>
          <Input
            id={`comments-${adjustmentId}`}
            name="reviewer_comments"
            maxLength={500}
            placeholder="Shared for approve/reject"
          />
        </div>
        <Button
          type="submit"
          formAction={approveAction}
          size="sm"
          disabled={approving || rejecting}
        >
          {approving ? "Approving…" : "Approve"}
        </Button>
        <Button
          type="submit"
          formAction={rejectAction}
          variant="danger"
          size="sm"
          disabled={approving || rejecting}
        >
          {rejecting ? "Rejecting…" : "Reject"}
        </Button>
      </form>
    </div>
  );
}
