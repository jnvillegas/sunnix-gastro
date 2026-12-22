import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Sunnix Gastro',
  description: 'Plataforma integral de gestión y atención gastronómica en tiempo real',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  themeColor: '#D8B36A',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
