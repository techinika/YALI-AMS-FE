import type { Metadata, Viewport } from "next";
import "./globals.css";
import AccessibilityLoader from "@/components/Other/AccessibilityLoader";
import { QueryProvider } from "@/lib/data/query-provider";

const appTitle = "YALI Alumni Management System";
const appDescription = "One place to manage all alumni data and interactions.";

export const metadata: Metadata = {
  title: appTitle,
  description: appDescription,
  openGraph: {
    title: appTitle,
    description: appDescription,
    type: "website",
  },
  twitter: {
    card: "summary",
    title: appTitle,
    description: appDescription,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#186d89",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Skip to main content
        </a>
        <QueryProvider>
          <AccessibilityLoader />
          {children}
        </QueryProvider>
      </body>
    </html>
  );
}
