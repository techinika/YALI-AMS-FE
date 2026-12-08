"use client";

import DisplayField from "@/components/ui/DisplayField";
import { Member } from "@/types/user";

export const Personal = ({ user }: { user: Member }) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Email
        </span>
        <DisplayField text={user?.email ?? ""} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Phone Number
        </span>
        <DisplayField text={user?.phoneNumber} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          WhatsApp Number
        </span>
        <DisplayField text={user?.whatsappNumber} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Gender
        </span>
        <DisplayField text={user?.genderName} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Resident Country
        </span>
        <DisplayField text={user?.residentCountry?.name} />
      </div>
      {user?.residentCountry && user?.residentCountry?.id === "RW" && (
        <div className="flex flex-col">
          <span className="text-xs font-semibold text-muted-foreground mb-1">
            Resident District
          </span>
          <DisplayField text={user?.residentDistrict?.name} />
        </div>
      )}
      {user?.residentCountry && user?.residentCountry?.id === "RW" && (
        <div className="flex flex-col">
          <span className="text-xs font-semibold text-muted-foreground mb-1">
            Resident Sector
          </span>
          <DisplayField text={user?.residentSector?.name} />
        </div>
      )}
      {user?.residentCountry && user?.residentCountry?.id !== "RW" && (
        <div className="flex flex-col">
          <span className="text-xs font-semibold text-muted-foreground mb-1">
            State
          </span>
          <DisplayField text={user?.state?.name} />
        </div>
      )}
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Cohort
        </span>
        <DisplayField text={user?.cohort?.name} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Nearest Landmark
        </span>
        <DisplayField
          text={user?.nearestLandmark ? user?.nearestLandmark : "---"}
        />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Track
        </span>
        <DisplayField text={user?.track ? user?.track?.name : "---"} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Facebook Account
        </span>
        <DisplayField text={user?.facebook ? user?.facebook : "---"} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Instagram Account
        </span>
        <DisplayField text={user?.instagram ? user?.instagram : "---"} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          LinkedIn Account
        </span>
        <DisplayField text={user?.linkedin ? user?.linkedin : "---"} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-muted-foreground mb-1">
          Twitter Account
        </span>
        <DisplayField text={user?.twitter ? user?.twitter : "---"} />
      </div>
    </div>
  );
};
