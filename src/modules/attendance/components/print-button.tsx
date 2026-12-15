"use client";

import { Button } from "@/components/ui/button";

/** Triggers the browser print dialog (print stylesheet renders the DTR cleanly). */
export function PrintButton() {
  return (
    <Button type="button" onClick={() => window.print()}>
      Print / Save as PDF
    </Button>
  );
}
