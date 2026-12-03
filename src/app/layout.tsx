import type { Metadata, Viewport } from "next";
import "./globals.css";
import { FinanceProvider } from "@/context/FinanceContext";
import { PwaRegister } from "@/components/pwa/PwaRegister";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "FinanzasPro — Finanzas Personales, Automatización & IA",
  description:
    "Control total de finanzas personales sin límites de cuentas: presupuestos, inversiones, importación CSV/Excel, motor de reglas y API lista para IA.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "FinanzasPro",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-180.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#10b981",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="dark" suppressHydrationWarning>
      <body className="min-h-screen antialiased selection:bg-emerald-500/30">
        <FinanceProvider>
          <PwaRegister />
          <AppShell>{children}</AppShell>
        </FinanceProvider>
      </body>
    </html>
  );
}