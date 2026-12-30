import "./globals.css";
import { headers } from "next/headers";
import { SessionProvider } from "@/components/Session";

export const metadata = {
  title: "COMMAND-X",
  description: "Immersive Multi-Domain Decision-Making Trainer"
};

export default async function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  const encoded = (await headers()).get("x-cx-profile");
  const profile = encoded ? JSON.parse(decodeURIComponent(encoded)) : null;
  return (
    <html lang="en">
      <body><SessionProvider profile={profile}>{children}</SessionProvider></body>
    </html>
  );
}
