import type { Metadata } from "next";
import { ReactNode } from "react";
import "./styles.css";

export const metadata: Metadata = {
  title: "SwiftRoute Dispatch",
  description: "Find delivery issues while dispatch can still act.",
  icons: { icon: "/mark.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
