import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { APP_TEXT } from "@/constants/text";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: APP_TEXT.appName,
  description: APP_TEXT.appDescription,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
