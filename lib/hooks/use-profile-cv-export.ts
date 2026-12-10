"use client";

import { useCallback, useState } from "react";
import { listProfileActivity } from "@/lib/data/activity";
import { buildProfileCvData } from "@/lib/utils/profile-cv";
import { generateProfileCvPdf } from "@/lib/utils/profile-cv-pdf";
import { toastError, toastSuccess } from "@/lib/toast";
import type { ProfileActivityEvent } from "@/lib/utils/activity-timeline";

export function useProfileCvExport() {
  const [exporting, setExporting] = useState(false);

  const downloadCv = useCallback(
    async ({
      user,
      targetId,
      foundedOrganizations,
      employedOrganizations,
      canReadActivity,
      isSelf,
    }: {
      user: any;
      targetId: string;
      foundedOrganizations: any[];
      employedOrganizations: any[];
      canReadActivity: boolean;
      isSelf: boolean;
    }) => {
      if (!user || exporting) return;
      setExporting(true);
      try {
        let activityEvents: ProfileActivityEvent[] = [];
        if (canReadActivity && targetId) {
          try {
            activityEvents = await listProfileActivity({
              userId: targetId,
              limit: 100,
              offset: 0,
            });
          } catch {
            // Activity timeline is optional for CV export (or blocked by permissions).
            activityEvents = [];
          }
        }

        const cvData = buildProfileCvData({
          user,
          foundedOrganizations,
          employedOrganizations,
          activityEvents,
          isSelf,
        });

        await generateProfileCvPdf(cvData);
        toastSuccess("Profile CV downloaded as PDF.");
      } catch {
        toastError("Could not generate the PDF summary. Please try again.");
      } finally {
        setExporting(false);
      }
    },
    [exporting]
  );

  return { exporting, downloadCv };
}
