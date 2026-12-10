import type { jsPDF } from "jspdf";
import { buildProfileCvFilename, type CvOrganizationItem, type ProfileCvData } from "./profile-cv";

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 16;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const BOTTOM_LIMIT = PAGE_H - 18;

const COLORS = {
  brand: [24, 109, 137] as const, // #186d89 YALI teal
  brandLight: [238, 246, 249] as const,
  headerBg: [248, 250, 252] as const,
  ink: [15, 23, 42] as const, // #0f172a
  body: [51, 65, 85] as const, // #334155
  muted: [100, 116, 139] as const, // #64748b
  border: [219, 228, 238] as const, // #dbe4ee
  white: [255, 255, 255] as const,
};

async function tryLoadAvatarDataUrl(url: string | null): Promise<string | null> {
  if (!url || typeof window === "undefined" || typeof document === "undefined") return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(url, { mode: "cors", signal: controller.signal });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;

    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("image load failed"));
        el.src = objectUrl;
      });
      const size = 180;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      // White background + circular crop
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();

      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      ctx.restore();

      return canvas.toDataURL("image/jpeg", 0.88);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

class CvPdfWriter {
  private doc: jsPDF;
  private y = 16;

  constructor(doc: jsPDF) {
    this.doc = doc;
  }

  private ensureSpace(neededHeight: number) {
    if (this.y + neededHeight > BOTTOM_LIMIT) {
      this.doc.addPage();
      this.y = 18;
    }
  }

  private drawSectionHeading(title: string) {
    this.ensureSpace(16);
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(9.5);
    this.doc.setTextColor(...COLORS.brand);
    this.doc.text(title.toUpperCase(), MARGIN_X, this.y);
    this.y += 2;
    this.doc.setDrawColor(...COLORS.border);
    this.doc.setLineWidth(0.35);
    this.doc.line(MARGIN_X, this.y, PAGE_W - MARGIN_X, this.y);
    this.y += 5.5;
  }

  async renderHeader(cv: ProfileCvData) {
    const avatarDataUrl = await tryLoadAvatarDataUrl(cv.avatarUrl);
    const avatarSize = avatarDataUrl ? 23 : 0;
    const avatarGap = avatarDataUrl ? 6 : 0;
    const textWidth = CONTENT_W - avatarSize - avatarGap;

    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(19);
    const nameLines = this.doc.splitTextToSize(cv.fullName, textWidth) as string[];

    this.doc.setFont("helvetica", "normal");
    this.doc.setFontSize(10);
    const subtitleLines = cv.subtitle
      ? (this.doc.splitTextToSize(cv.subtitle, textWidth) as string[])
      : [];

    const contactText = cv.contactItems
      .map((item) => `${item.label}: ${item.value}`)
      .join("   |   ");
    this.doc.setFontSize(8.5);
    const contactLines = contactText
      ? (this.doc.splitTextToSize(contactText, CONTENT_W) as string[])
      : [];

    const topBlockH = Math.max(
      avatarSize,
      nameLines.length * 7.2 + (subtitleLines.length > 0 ? subtitleLines.length * 4.8 + 1 : 0)
    );
    const headerContentH =
      8 +
      topBlockH +
      (contactLines.length > 0 ? 4 + contactLines.length * 4.2 : 0) +
      7;

    // Header band background + top accent bar
    this.doc.setFillColor(...COLORS.headerBg);
    this.doc.rect(0, 0, PAGE_W, headerContentH + 4, "F");
    this.doc.setFillColor(...COLORS.brand);
    this.doc.rect(0, 0, PAGE_W, 3.2, "F");

    let textX = MARGIN_X;
    let cursorY = 10;

    if (avatarDataUrl) {
      this.doc.addImage(avatarDataUrl, "JPEG", MARGIN_X, 9, avatarSize, avatarSize);
      textX = MARGIN_X + avatarSize + avatarGap;
    }

    // Small chapter kicker
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(7.5);
    this.doc.setTextColor(...COLORS.brand);
    this.doc.text("YALI RWANDA CHAPTER  ·  MEMBER CURRICULUM VITAE", textX, cursorY);
    cursorY += 5.8;

    // Name
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(19);
    this.doc.setTextColor(...COLORS.ink);
    this.doc.text(nameLines, textX, cursorY);
    cursorY += nameLines.length * 7;

    // Subtitle
    if (subtitleLines.length > 0) {
      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(10);
      this.doc.setTextColor(...COLORS.muted);
      this.doc.text(subtitleLines, textX, cursorY + 0.5);
    }

    let contactY = 9 + topBlockH + 5;
    if (contactLines.length > 0) {
      this.doc.setDrawColor(...COLORS.border);
      this.doc.setLineWidth(0.25);
      this.doc.line(MARGIN_X, contactY - 3, PAGE_W - MARGIN_X, contactY - 3);

      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(8.5);
      this.doc.setTextColor(...COLORS.body);
      this.doc.text(contactLines, MARGIN_X, contactY);
      contactY += contactLines.length * 4.2;
    }

    this.doc.setDrawColor(...COLORS.border);
    this.doc.setLineWidth(0.35);
    this.doc.line(0, headerContentH + 4, PAGE_W, headerContentH + 4);
    this.y = headerContentH + 12;
  }

  renderSummary(summary: string | null) {
    if (!summary) return;
    this.drawSectionHeading("Profile Summary");
    this.doc.setFont("helvetica", "normal");
    this.doc.setFontSize(10);
    this.doc.setTextColor(...COLORS.body);
    const lines = this.doc.splitTextToSize(summary, CONTENT_W) as string[];
    for (const line of lines) {
      this.ensureSpace(5.5);
      this.doc.text(line, MARGIN_X, this.y);
      this.y += 4.9;
    }
    this.y += 4.5;
  }

  renderPersonalDetails(details: ProfileCvData["personalDetails"]) {
    if (details.length === 0) return;
    this.drawSectionHeading("Personal & Programme Details");

    const colGap = 10;
    const colW = (CONTENT_W - colGap) / 2;

    for (let i = 0; i < details.length; i += 2) {
      const left = details[i];
      const right = details[i + 1];

      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(9.5);
      const leftLines = this.doc.splitTextToSize(left.value, colW) as string[];
      const rightLines = right ? (this.doc.splitTextToSize(right.value, colW) as string[]) : [];
      const rowHeight = Math.max(leftLines.length, rightLines.length, 1) * 4.4 + 6.5;

      this.ensureSpace(rowHeight);

      // Left cell
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(7.8);
      this.doc.setTextColor(...COLORS.muted);
      this.doc.text(left.label.toUpperCase(), MARGIN_X, this.y);

      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(9.5);
      this.doc.setTextColor(...COLORS.ink);
      this.doc.text(leftLines, MARGIN_X, this.y + 4.3);

      // Right cell
      if (right) {
        const rightX = MARGIN_X + colW + colGap;
        this.doc.setFont("helvetica", "bold");
        this.doc.setFontSize(7.8);
        this.doc.setTextColor(...COLORS.muted);
        this.doc.text(right.label.toUpperCase(), rightX, this.y);

        this.doc.setFont("helvetica", "normal");
        this.doc.setFontSize(9.5);
        this.doc.setTextColor(...COLORS.ink);
        this.doc.text(rightLines, rightX, this.y + 4.3);
      }

      this.y += rowHeight;
    }

    this.y += 3;
  }

  renderSocialLinks(links: ProfileCvData["socialLinks"]) {
    if (links.length === 0) return;
    this.drawSectionHeading("Online Presence");

    for (const item of links) {
      this.ensureSpace(6);
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(9);
      this.doc.setTextColor(...COLORS.muted);
      this.doc.text(`${item.platform}:`, MARGIN_X, this.y);

      this.doc.setFont("helvetica", "normal");
      this.doc.setTextColor(...COLORS.brand);
      const urlX = MARGIN_X + 30;
      const truncated = item.label.length > 82 ? `${item.label.slice(0, 79)}...` : item.label;
      this.doc.textWithLink(truncated, urlX, this.y, { url: item.url });
      this.y += 5.4;
    }

    this.y += 4;
  }

  renderOrganizations(title: string, orgs: CvOrganizationItem[]) {
    if (orgs.length === 0) return;
    this.drawSectionHeading(title);

    for (let idx = 0; idx < orgs.length; idx++) {
      const org = orgs[idx];
      const metaParts = [org.position, org.location].filter((v): v is string => Boolean(v));
      const metaLine = metaParts.join("  ·  ");

      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(10.5);
      const nameLines = this.doc.splitTextToSize(org.name, CONTENT_W - 6) as string[];

      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(9.2);
      const sectorLines = org.sectors
        ? (this.doc.splitTextToSize(`Sectors: ${org.sectors}`, CONTENT_W - 6) as string[])
        : [];

      const estimatedHeight =
        nameLines.length * 4.8 +
        (metaLine ? 4.8 : 0) +
        sectorLines.length * 4.4 +
        (org.websiteUrl ? 4.8 : 0) +
        5;

      this.ensureSpace(estimatedHeight);

      // Left accent bar for organization entry
      const startY = this.y - 3;
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(10.5);
      this.doc.setTextColor(...COLORS.ink);
      this.doc.text(nameLines, MARGIN_X + 4, this.y);
      this.y += nameLines.length * 4.8;

      if (metaLine) {
        this.doc.setFont("helvetica", "normal");
        this.doc.setFontSize(9.2);
        this.doc.setTextColor(...COLORS.brand);
        this.doc.text(metaLine, MARGIN_X + 4, this.y);
        this.y += 4.6;
      }

      if (sectorLines.length > 0) {
        this.doc.setFont("helvetica", "normal");
        this.doc.setFontSize(8.8);
        this.doc.setTextColor(...COLORS.body);
        this.doc.text(sectorLines, MARGIN_X + 4, this.y);
        this.y += sectorLines.length * 4.3;
      }

      if (org.websiteUrl && org.websiteLabel) {
        this.doc.setFont("helvetica", "normal");
        this.doc.setFontSize(8.6);
        this.doc.setTextColor(...COLORS.brand);
        this.doc.textWithLink(org.websiteLabel, MARGIN_X + 4, this.y, { url: org.websiteUrl });
        this.y += 4.6;
      }

      this.doc.setDrawColor(...COLORS.brand);
      this.doc.setLineWidth(0.75);
      this.doc.line(MARGIN_X + 1, startY + 0.5, MARGIN_X + 1, this.y - 2.5);

      this.y += idx === orgs.length - 1 ? 4.5 : 3.5;
    }
  }

  renderActivityTimeline(items: ProfileCvData["activityTimeline"]) {
    if (items.length === 0) return;
    this.drawSectionHeading("Activity & Milestones");

    const dateColW = 28;
    const bodyX = MARGIN_X + dateColW + 4;
    const bodyW = CONTENT_W - dateColW - 4;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(9.5);
      const titleLines = this.doc.splitTextToSize(item.title, bodyW) as string[];

      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(8.8);
      const descLines = item.description
        ? (this.doc.splitTextToSize(item.description, bodyW) as string[])
        : [];

      const entryH =
        Math.max(5, titleLines.length * 4.5 + descLines.length * 4.2 + (item.meta ? 4.2 : 0)) + 3.5;
      this.ensureSpace(entryH);

      // Date column
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(8.2);
      this.doc.setTextColor(...COLORS.muted);
      this.doc.text(item.date, MARGIN_X, this.y);

      // Timeline dot
      this.doc.setFillColor(...COLORS.brand);
      this.doc.circle(MARGIN_X + dateColW, this.y - 1.1, 1.05, "F");

      // Title + description
      let innerY = this.y;
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(9.5);
      this.doc.setTextColor(...COLORS.ink);
      this.doc.text(titleLines, bodyX, innerY);
      innerY += titleLines.length * 4.4;

      if (descLines.length > 0) {
        this.doc.setFont("helvetica", "normal");
        this.doc.setFontSize(8.8);
        this.doc.setTextColor(...COLORS.body);
        this.doc.text(descLines, bodyX, innerY);
        innerY += descLines.length * 4.1;
      }

      if (item.meta) {
        this.doc.setFont("helvetica", "normal");
        this.doc.setFontSize(7.8);
        this.doc.setTextColor(...COLORS.muted);
        this.doc.text(item.meta, bodyX, innerY);
        innerY += 3.8;
      }

      this.y = innerY + 3.5;
    }
  }

  applyFooters(generatedDate: string) {
    const pageCount = this.doc.getNumberOfPages();
    for (let page = 1; page <= pageCount; page++) {
      this.doc.setPage(page);
      this.doc.setDrawColor(...COLORS.border);
      this.doc.setLineWidth(0.25);
      this.doc.line(MARGIN_X, PAGE_H - 13, PAGE_W - MARGIN_X, PAGE_H - 13);

      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(8);
      this.doc.setTextColor(...COLORS.muted);
      this.doc.text(
        `YALI Rwanda Chapter · Member Profile Summary · Generated ${generatedDate}`,
        MARGIN_X,
        PAGE_H - 8.5
      );
      this.doc.text(
        `Page ${page} of ${pageCount}`,
        PAGE_W - MARGIN_X,
        PAGE_H - 8.5,
        { align: "right" }
      );
    }
  }
}

export async function generateProfileCvPdf(cv: ProfileCvData): Promise<string> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  doc.setProperties({
    title: `${cv.fullName} — YALI Rwanda Chapter CV`,
    subject: "Member Profile & Activity Summary",
    creator: "YALI Rwanda Chapter AMS",
  });

  const writer = new CvPdfWriter(doc);
  await writer.renderHeader(cv);
  writer.renderSummary(cv.summary);
  writer.renderPersonalDetails(cv.personalDetails);
  writer.renderSocialLinks(cv.socialLinks);
  writer.renderOrganizations("Initiatives & Ventures (Founded)", cv.foundedOrganizations);
  writer.renderOrganizations("Employment History", cv.employedOrganizations);
  writer.renderActivityTimeline(cv.activityTimeline);
  writer.applyFooters(cv.generatedDate);

  const filename = buildProfileCvFilename(cv.fullName);
  const blob = doc.output("blob");
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

  return filename;
}
