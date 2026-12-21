import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
  Skeleton,
} from "@/components/shared/states";
import { adjustmentStatusBadgeTone, Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import {
  formatDate,
  formatDateTimeInTimezone,
  todayInTimezone,
} from "@/lib/dates/timezone";
import { canAccessManagement } from "@/lib/permissions/roles";
import { AdjustmentReviewForm } from "@/modules/attendance/components/adjustment-review-form";
import { CorrectionRequestForm } from "@/modules/attendance/components/correction-request-form";
import {
  type AdjustmentListItem,
  getOrganizationTimezone,
  listMyAdjustments,
  listMyAttendancePage,
  listReviewableAdjustments,
} from "@/modules/attendance/queries";
import { requireActiveProfileOrRedirect } from "@/modules/auth/queries";
import type { ProfileRow } from "@/types/database";

export const metadata: Metadata = {
  title: "Attendance Corrections",
};

export const instant = false;

function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function AdjustmentRow({
  item,
  timezone,
  currentUserId,
  showReview,
}: {
  item: AdjustmentListItem;
  timezone: string;
  currentUserId: string;
  showReview: boolean;
}) {
  const a = item.adjustment;
  const fmt = (iso: string | null) =>
    iso
      ? formatDateTimeInTimezone(iso, timezone, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "unchanged";
  const isOwn = a.requested_by === currentUserId;
  return (
    <li className="flex flex-col gap-2 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink">
          {item.workDate
            ? formatDate(`${item.workDate}T12:00:00Z`, timezone)
            : "Unknown day"}
          {item.employeeName ? (
            <span className="font-normal text-muted">
              {" "}
              · {item.employeeName}
            </span>
          ) : null}
        </p>
        <Badge tone={adjustmentStatusBadgeTone(a.status)}>
          {a.status.charAt(0).toUpperCase() + a.status.slice(1)}
        </Badge>
      </div>
      <p className="text-sm text-ink-2">
        <span className="text-muted">Clock-in: </span>
        {fmt(a.requested_clock_in)}
        {"  ·  "}
        <span className="text-muted">Clock-out: </span>
        {fmt(a.requested_clock_out)}
      </p>
      <p className="text-sm text-ink-2">
        <span className="text-muted">Reason: </span>
        {a.reason}
      </p>
      {a.reviewer_comments ? (
        <p className="text-sm text-ink-2">
          <span className="text-muted">Reviewer: </span>
          {a.reviewer_comments}
        </p>
      ) : null}
      {showReview && a.status === "pending" ? (
        isOwn ? (
          <p className="text-xs text-muted">
            You submitted this request — a manager or administrator must review
            it.
          </p>
        ) : (
          <AdjustmentReviewForm adjustmentId={a.id} />
        )
      ) : null}
    </li>
  );
}

function AdjustmentsCardFallback({ title }: { title: string }) {
  return (
    <Card>
      <CardHeader title={title} />
      <Skeleton className="mx-5 mb-5 h-32 w-auto max-w-full" />
    </Card>
  );
}

type AttendanceAdjustmentsPageProps = {
  searchParams: Promise<{ attendance?: string | string[] }>;
};

export default function AttendanceAdjustmentsPage(
  props: AttendanceAdjustmentsPageProps,
) {
  return (
    <Suspense fallback={<PageFallback />}>
      <AttendanceAdjustmentsPageInner {...props} />
    </Suspense>
  );
}

async function CorrectionRequestSection({
  timezone,
  initialAttendanceId,
}: {
  timezone: string;
  initialAttendanceId?: string;
}) {
  await io();
  const today = todayInTimezone(timezone);
  const recentRecords = await listMyAttendancePage({
    from: shiftDate(today, -90),
    to: today,
    page: 1,
    pageSize: 30,
  });

  return (
    <Card>
      <CardHeader
        title="Request a correction"
        description="The original times stay in the record history when a correction is approved."
      />
      <CardBody>
        {recentRecords.items.length === 0 ? (
          <EmptyState
            title="No attendance records yet"
            description="Corrections become available once you have clock records."
          />
        ) : (
          <CorrectionRequestForm
            initialAttendanceId={initialAttendanceId}
            records={recentRecords.items.map((r) => ({
              id: r.id,
              employee_id: r.employee_id,
              work_date: r.work_date,
              clock_in_at: r.clock_in_at,
              clock_out_at: r.clock_out_at,
              status: r.status,
              acknowledged_by: r.acknowledged_by,
              acknowledged_at: r.acknowledged_at,
              clock_in_method: r.clock_in_method,
              clock_out_method: r.clock_out_method,
              notes: r.notes,
              created_at: r.created_at,
              updated_at: r.updated_at,
            }))}
            timezone={timezone}
          />
        )}
      </CardBody>
    </Card>
  );
}

async function MyAdjustmentsSection({
  actor,
  timezone,
}: {
  actor: ProfileRow;
  timezone: string;
}) {
  await io();
  const mine = await listMyAdjustments();

  return (
    <Card>
      <CardHeader title="My correction requests" />
      {mine.length === 0 ? (
        <EmptyState
          title="No requests yet"
          description="Submitted requests and their review status will appear here."
        />
      ) : (
        <ul className="divide-y divide-rule">
          {mine.map((item) => (
            <AdjustmentRow
              key={item.adjustment.id}
              item={item}
              timezone={timezone}
              currentUserId={actor.id}
              showReview={false}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

async function ManagementReviewSection({
  actor,
  timezone,
}: {
  actor: ProfileRow;
  timezone: string;
}) {
  await io();
  const reviewable = await listReviewableAdjustments();
  const pendingReview = reviewable.filter(
    (i) => i.adjustment.status === "pending",
  );
  const reviewedHistory = reviewable.filter(
    (i) => i.adjustment.status !== "pending",
  );

  return (
    <>
      <Card>
        <CardHeader
          title="Pending review"
          description="Organization-wide requests awaiting review by a manager or administrator."
        />
        {pendingReview.length === 0 ? (
          <EmptyState
            title="Nothing pending"
            description="No correction requests are waiting for review in your scope."
          />
        ) : (
          <ul className="divide-y divide-rule">
            {pendingReview.map((item) => (
              <AdjustmentRow
                key={item.adjustment.id}
                item={item}
                timezone={timezone}
                currentUserId={actor.id}
                showReview
              />
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader title="Reviewed" />
        {reviewedHistory.length === 0 ? (
          <EmptyState
            title="No reviewed requests"
            description="Approved and rejected requests will appear here."
          />
        ) : (
          <ul className="divide-y divide-rule">
            {reviewedHistory.map((item) => (
              <AdjustmentRow
                key={item.adjustment.id}
                item={item}
                timezone={timezone}
                currentUserId={actor.id}
                showReview={false}
              />
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

async function AttendanceAdjustmentsPageInner({
  searchParams,
}: AttendanceAdjustmentsPageProps) {
  await io();
  const params = await searchParams;
  const rawAttendance = params.attendance;
  const initialAttendanceId = Array.isArray(rawAttendance)
    ? rawAttendance[0]
    : rawAttendance;
  const [actor, timezone] = await Promise.all([
    requireActiveProfileOrRedirect(),
    getOrganizationTimezone(),
  ]);
  const isManagement = canAccessManagement(actor);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Attendance corrections"
        description="Request a correction, or review pending requests."
      >
        <Link
          href="/attendance"
          className="inline-flex min-h-9 items-center text-sm font-medium text-ink-2 underline decoration-rule-2 underline-offset-4 hover:text-ink hover:decoration-ink sm:min-h-0 sm:no-underline sm:hover:underline"
        >
          ← Back to attendance
        </Link>
      </PageHeader>

      <Suspense
        fallback={<AdjustmentsCardFallback title="Request a correction" />}
      >
        <CorrectionRequestSection
          timezone={timezone}
          initialAttendanceId={initialAttendanceId}
        />
      </Suspense>

      <Suspense
        fallback={<AdjustmentsCardFallback title="My correction requests" />}
      >
        <MyAdjustmentsSection actor={actor} timezone={timezone} />
      </Suspense>

      {isManagement ? (
        <Suspense
          fallback={
            <>
              <AdjustmentsCardFallback title="Pending review" />
              <AdjustmentsCardFallback title="Reviewed" />
            </>
          }
        >
          <ManagementReviewSection actor={actor} timezone={timezone} />
        </Suspense>
      ) : null}
    </div>
  );
}
