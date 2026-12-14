import "@fontsource-variable/manrope";
import "./globals.css";
import { Toaster } from "sonner";
export const metadata = {
  title: process.env.NEXT_PUBLIC_APP_NAME || "Lead Form",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Toaster richColors position="top-center" />
      </body>
    </html>
  );
}
