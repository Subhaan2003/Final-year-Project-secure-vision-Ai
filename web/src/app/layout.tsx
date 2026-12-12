import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { themeScript } from "@/lib/theme/theme";
import { Providers } from "./providers";
import "./globals.css";

// Fonts (DESIGN.md section 3): Geist Sans for text, Geist Mono for numbers and times.
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Secure Vision AI",
  description: "Residential security surveillance and incident management.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme is added by the head script before paint (light is the CSS
    // default), so React must not complain that <html> differs from the server.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
