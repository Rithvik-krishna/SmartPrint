import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SmartPrint — QR Printing & Shop Queue Platform',
  description:
    'Scan a shop QR code, upload documents, configure print settings, and pay at the counter.',
  icons: {
    icon: '/smartprint-icon.jpg',
    apple: '/smartprint-icon.jpg',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
